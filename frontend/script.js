/* MINE GUARD dashboard. Every sensor value comes from the backend (Socket.IO + REST). Nothing is simulated. */
"use strict";
const { API_BASE_URL, SOCKET_URL } = window.MINEGUARD_CONFIG;
const token = sessionStorage.getItem("mg_token");
if (!token) location.replace("login.html");

/* ---------- Sensor catalogue & thresholds (editable in Settings, kept in localStorage) ---------- */
const SENSORS = [
  { key: "mq2", label: "MQ-2 gas", unit: "raw", color: "#ffb020", live: "mq2" },
  { key: "mq7", label: "MQ-7 carbon monoxide", unit: "raw", color: "#ff3b4e", live: "mq7" },
  { key: "temperature", label: "Ambient temperature", unit: "°C", color: "#22d3ee", live: "temperature" },
  { key: "humidity", label: "Humidity", unit: "%", color: "#6aa8ff", live: "humidity" },
  { key: "heartRate", label: "Heart rate", unit: "BPM", color: "#39ff88", live: "heartRate" },
  { key: "bodyTemp", label: "Body temperature", unit: "°C", color: "#c084fc", live: "bodyTemp" }
];
const DEFAULT_LIMITS = { // [warnLow, warnHigh, dangerLow, dangerHigh]; null = unused
  mq2: [null, 300, null, 600], mq7: [null, 35, null, 100], temperature: [null, 35, null, 45],
  humidity: [null, 85, null, 95], heartRate: [50, 110, 40, 140], bodyTemp: [null, 37.5, null, 39]
};
let limits = JSON.parse(localStorage.getItem("mg_limits") || "null") || DEFAULT_LIMITS;
const STALE_MS = 60000; // a worker/device with no data for 60 s counts as offline

function level(key, v) {
  if (v == null || Number.isNaN(+v)) return "wait";
  const [wl, wh, dl, dh] = limits[key];
  if ((dl != null && v <= dl) || (dh != null && v >= dh)) return "danger";
  if ((wl != null && v <= wl) || (wh != null && v >= wh)) return "warning";
  return "safe";
}

/* ---------- State ---------- */
const S = { workers: [], devices: [], alerts: [], log: [], latest: {}, series: {}, charts: {}, gateway: "connecting", muted: false };

/* ---------- Helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtTime = (t) => (t ? new Date(t).toLocaleString() : "—");
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const fmt = (v, d = 1) => (v == null ? "—" : (+v).toFixed(d));

async function api(path, opts = {}) {
  const res = await fetch(API_BASE_URL + path, { ...opts, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(opts.headers || {}) } });
  if (res.status === 401) { sessionStorage.removeItem("mg_token"); location.replace("login.html"); throw new Error("Session expired"); }
  if (!res.ok) throw new Error("Server returned " + res.status);
  return res.json();
}
function logEvent(msg) { S.log.unshift({ t: Date.now(), msg }); S.log.length = Math.min(S.log.length, 100); }
function toast(msg) { const d = document.createElement("div"); d.className = "toast"; d.textContent = msg; $("#toasts").append(d); setTimeout(() => d.remove(), 8000); }
function beep() { // short alarm via WebAudio, no audio file needed
  if (S.muted) return;
  try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain();
    o.type = "square"; o.frequency.value = 880; g.gain.value = .08; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + .35); } catch {}
}
function icons() { window.lucide && lucide.createIcons(); }

/* ---------- Data loading (REST) ---------- */
async function loadCore() {
  const [w, d, a] = await Promise.allSettled([api("/workers"), api("/devices"), api("/alerts")]);
  if (w.status === "fulfilled") S.workers = w.value; if (d.status === "fulfilled") S.devices = d.value; if (a.status === "fulfilled") S.alerts = a.value;
  if ([w, d, a].some((r) => r.status === "rejected")) showBanner("Some data could not be loaded from the backend. Check API_BASE_URL and that the server is running.");
  else showBanner("");
}
function showBanner(t) { const b = $("#banner"); b.textContent = t; b.hidden = !t; }

/* ---------- Socket.IO ---------- */
function setGateway(state) {
  S.gateway = state; const p = $("#gwPill");
  p.className = "pill " + (state === "online" ? "ok" : state === "connecting" ? "" : "bad");
  p.lastElementChild.textContent = "Gateway: " + state;
}
function connectSocket() {
  const socket = io(SOCKET_URL, { auth: { token }, transports: ["websocket", "polling"] });
  socket.on("connect", () => { logEvent("Connected to backend"); });
  socket.on("disconnect", () => { setGateway("offline"); raiseAlert({ type: "gateway", message: "Backend connection lost", timestamp: Date.now(), local: true }); });
  socket.on("connect_error", () => setGateway("offline"));
  socket.on("sensor:update", (d) => { // { workerId, deviceId, mq2, mq7, temperature, humidity, heartRate, bodyTemp, sos, timestamp }
    const id = d.workerId || d.deviceId; if (!id) return;
    S.latest[id] = { ...d, receivedAt: Date.now() };
    SENSORS.forEach((s) => { if (d[s.live] != null) { const a = (S.series[s.key] ||= []); a.push({ t: d.timestamp || Date.now(), v: +d[s.live] }); if (a.length > 60) a.shift(); } });
    liveRefresh();
  });
  socket.on("alert:new", (a) => raiseAlert(a));
  socket.on("device:status", (d) => {
    const i = S.devices.findIndex((x) => (x._id || x.id) === (d._id || d.id)); i >= 0 ? Object.assign(S.devices[i], d) : S.devices.push(d);
    if (d.type === "gateway" || d.isGateway) { setGateway(d.status === "online" ? "online" : "offline"); if (d.status !== "online") raiseAlert({ type: "gateway", message: "Gateway communication lost", timestamp: Date.now(), local: true }); }
    logEvent(`Device ${d.name || d.id}: ${d.status}`); if (["#/devices", "#/overview"].includes(location.hash)) render();
  });
}
function raiseAlert(a) {
  S.alerts.unshift(a); logEvent("Alert: " + (a.message || a.type)); toast((a.type || "alert").toUpperCase() + ": " + (a.message || "")); beep();
  if (["#/alerts", "#/overview"].includes(location.hash)) render();
}

/* ---------- Charts ---------- */
function mkChart(canvas, color, label, type = "line") {
  return new Chart(canvas, { type, data: { labels: [], datasets: [{ label, data: [], borderColor: color, backgroundColor: color + "33", fill: true, tension: .35, pointRadius: 0, borderWidth: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 400 }, plugins: { legend: { display: false } },
      scales: { x: { ticks: { maxTicksLimit: 6, color: "#8da2c4" }, grid: { display: false } }, y: { ticks: { color: "#8da2c4" }, grid: { color: "rgba(120,170,255,.1)" } } } } });
}
function destroyCharts() { Object.values(S.charts).forEach((c) => c.destroy()); S.charts = {}; }
function setChartData(c, points) { c.data.labels = points.map((p) => new Date(p.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })); c.data.datasets[0].data = points.map((p) => p.v); c.update("none"); }
function liveRefresh() { // update in place, no page refresh
  if (location.hash === "#/live") { renderSensorCards(); SENSORS.forEach((s) => S.charts[s.key] && setChartData(S.charts[s.key], S.series[s.key] || [])); }
  else if (location.hash === "#/overview") { renderOverviewStats(); S.charts.overview && setChartData(S.charts.overview, S.series.heartRate || []); }
}

/* ---------- Pages ---------- */
const PAGES = {
  overview: { title: "Overview", icon: "layout-dashboard", render: pOverview },
  live: { title: "Live sensors", icon: "activity", render: pLive },
  workers: { title: "Workers", icon: "hard-hat", render: pWorkers },
  alerts: { title: "Emergency alerts", icon: "siren", render: pAlerts },
  history: { title: "Historical data", icon: "history", render: pHistory },
  analytics: { title: "Analytics", icon: "bar-chart-3", render: pAnalytics },
  reports: { title: "Reports and export", icon: "file-down", render: pReports },
  devices: { title: "Devices and gateway", icon: "router", render: pDevices },
  settings: { title: "Settings", icon: "settings", render: pSettings }
};
const activeEntries = () => Object.values(S.latest).filter((d) => Date.now() - d.receivedAt < STALE_MS);
const isEmergency = (a) => !a.resolved && !a.acknowledged;

function statCards() {
  const act = activeEntries(), hr = act.map((d) => d.heartRate).filter((v) => v != null), tp = act.map((d) => d.temperature).filter((v) => v != null);
  const offline = S.devices.filter((d) => d.status !== "online").length, emer = S.alerts.filter(isEmergency).length;
  const gas = S.alerts.filter((a) => ["mq2", "mq7", "gas"].includes(a.type)).length;
  const c = [["Registered workers", S.workers.length], ["Active workers", act.length], ["Offline devices", offline], ["Active emergencies", emer, emer > 0],
    ["Gas alerts", gas], ["Average heart rate", fmt(avg(hr), 0) + (hr.length ? " BPM" : "")], ["Average temperature", fmt(avg(tp)) + (tp.length ? " °C" : "")]];
  return c.map(([l, v, bad]) => `<div class="card glass stat ${bad ? "bad" : ""}"><span class="muted">${l}</span><b>${v}</b></div>`).join("");
}
function renderOverviewStats() { const e = $("#stats"); if (e) e.innerHTML = statCards(); }

function pOverview(v) {
  v.innerHTML = `<div class="grid g-cards" id="stats">${statCards()}</div>
  <div class="grid g-2" style="margin-top:14px">
    <section class="card glass"><h3>Heart rate, live</h3><div class="chart-box"><canvas id="cOv"></canvas></div></section>
    <section class="card glass"><h3>Worker safety</h3>${workerSafety()}</section>
    <section class="card glass"><h3>Recent emergency alerts</h3>${alertList(S.alerts.slice(0, 6))}</section>
    <section class="card glass"><h3>System activity</h3><ul class="log">${S.log.slice(0, 20).map((l) => `<li><span class="muted">${new Date(l.t).toLocaleTimeString()}</span> ${esc(l.msg)}</li>`).join("") || '<li class="empty">No activity yet.</li>'}</ul></section>
  </div>`;
  S.charts.overview = mkChart($("#cOv"), "#39ff88", "BPM"); setChartData(S.charts.overview, S.series.heartRate || []);
}
function workerSafety() {
  if (!S.workers.length) return '<p class="empty">No workers registered yet.</p>';
  return `<div class="table-wrap"><table><tr><th>Worker</th><th>Status</th></tr>${S.workers.map((w) => {
    const d = S.latest[w.workerId || w._id], on = d && Date.now() - d.receivedAt < STALE_MS;
    const lv = !on ? "wait" : d.sos ? "danger" : ["mq2", "mq7", "heartRate", "bodyTemp"].map((k) => level(k, d[k])).includes("danger") ? "danger" : "safe";
    return `<tr><td>${esc(w.name)} <span class="muted">${esc(w.workerId)}</span></td><td><span class="badge ${lv}">${lv === "wait" ? "no data" : lv}</span></td></tr>`; }).join("")}</table></div>`;
}
function alertList(list) {
  if (!list.length) return '<p class="empty">No alerts recorded.</p>';
  return `<div class="table-wrap"><table><tr><th>Time</th><th>Type</th><th>Worker</th><th>Details</th></tr>${list.map((a) =>
    `<tr><td>${fmtTime(a.timestamp)}</td><td><span class="badge danger">${esc(a.type)}</span></td><td>${esc(a.workerId || "—")}</td><td>${esc(a.message)}</td></tr>`).join("")}</table></div>`;
}

/* Live monitoring: one card per sensor for the selected worker */
let liveWorker = "";
function pLive(v) {
  const ids = [...new Set([...S.workers.map((w) => w.workerId), ...Object.keys(S.latest)])];
  if (!liveWorker || !ids.includes(liveWorker)) liveWorker = ids[0] || "";
  v.innerHTML = `<div class="toolbar"><label for="wSel" style="margin:0">Worker</label><select id="wSel">${ids.map((i) => `<option ${i === liveWorker ? "selected" : ""}>${esc(i)}</option>`).join("") || "<option>none</option>"}</select></div>
  <div class="grid g-2" id="sensorGrid"></div>`;
  $("#wSel").onchange = (e) => { liveWorker = e.target.value; S.series = {}; render(); };
  $("#sensorGrid").innerHTML = SENSORS.map((s) => `<section class="card glass sensor" id="sc-${s.key}"></section>`).join("") + `<section class="card glass sensor" id="sc-sos"></section>`;
  SENSORS.forEach((s) => { const c = document.createElement("div"); c.className = "chart-box"; c.innerHTML = `<canvas></canvas>`; $("#sc-" + s.key).append(c); S.charts[s.key] = mkChart(c.firstChild, s.color, s.label); setChartData(S.charts[s.key], S.series[s.key] || []); });
  renderSensorCards();
}
function renderSensorCards() {
  const d = S.latest[liveWorker], online = d && Date.now() - d.receivedAt < STALE_MS;
  SENSORS.forEach((s) => {
    const el = $("#sc-" + s.key); if (!el) return; const val = d ? d[s.live] : null, lv = level(s.key, val);
    el.className = "card glass sensor " + (lv === "wait" ? "" : lv);
    let head = el.querySelector(".head"); if (!head) { head = document.createElement("div"); head.className = "head"; el.prepend(head); }
    head.innerHTML = `<div style="display:flex;justify-content:space-between"><h3>${s.label}</h3><span class="badge ${lv}">${lv === "wait" ? "no data" : lv}</span></div>
      ${val == null ? '<p class="wait-text">WAITING FOR DEVICE DATA</p>' : `<div class="val">${fmt(val, s.key === "heartRate" ? 0 : 1)} <span class="unit">${s.unit}</span></div>`}
      <div class="muted" style="font-size:12px">Worker ${esc(liveWorker || "—")} · Device ${online ? "connected" : "offline"} · Last received ${d ? fmtTime(d.receivedAt) : "—"}</div>`;
  });
  const sos = $("#sc-sos"); if (sos) { sos.className = "card glass sensor " + (d?.sos ? "danger" : d ? "safe" : "");
    sos.innerHTML = `<h3>SOS button</h3>${d ? `<div class="val">${d.sos ? "ACTIVATED" : "Not pressed"}</div>` : '<p class="wait-text">WAITING FOR DEVICE DATA</p>'}`; }
}

function pWorkers(v) {
  v.innerHTML = `<section class="card glass"><div class="toolbar"><input id="wName" placeholder="Worker name"><input id="wId" placeholder="Worker ID (as sent by ESP32)"><button class="btn primary" id="wAdd">Add worker</button></div>
  <div class="table-wrap"><table><tr><th>Name</th><th>Worker ID</th><th>Last data</th><th></th></tr>${S.workers.map((w) => `<tr><td>${esc(w.name)}</td><td>${esc(w.workerId)}</td>
  <td>${fmtTime(S.latest[w.workerId]?.receivedAt)}</td><td><button class="btn danger" data-del="${esc(w._id || w.id)}">Remove</button></td></tr>`).join("") || '<tr><td colspan="4" class="empty">No workers registered yet. Add the first one above.</td></tr>'}</table></div></section>`;
  $("#wAdd").onclick = async () => { const name = $("#wName").value.trim(), workerId = $("#wId").value.trim(); if (!name || !workerId) return toast("Enter a name and a worker ID.");
    try { await api("/workers", { method: "POST", body: JSON.stringify({ name, workerId }) }); await loadCore(); render(); } catch (e) { toast("Could not add worker: " + e.message); } };
  v.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => { if (!confirm("Remove this worker?")) return;
    try { await api("/workers/" + b.dataset.del, { method: "DELETE" }); await loadCore(); render(); } catch (e) { toast("Could not remove worker: " + e.message); } }));
}

function pAlerts(v) {
  v.innerHTML = `<section class="card glass"><div class="toolbar"><button class="btn" id="mute"><i data-lucide="volume-2"></i>Alert sound: ${S.muted ? "off" : "on"}</button><button class="btn" id="testBeep">Test sound</button></div>${alertList(S.alerts)}</section>`;
  $("#mute").onclick = () => { S.muted = !S.muted; render(); }; $("#testBeep").onclick = beep;
}

/* Historical queries: GET /sensors/history?metric=&range=&from=&to= -> [{ timestamp, value }] */
const RANGES = [["1h", "Last hour"], ["24h", "Last 24 hours"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["custom", "Custom range"]];
function rangeBar(id) {
  return `<div class="toolbar"><select id="${id}Range">${RANGES.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
  <input type="datetime-local" id="${id}From" hidden><input type="datetime-local" id="${id}To" hidden><button class="btn primary" id="${id}Go">Load</button><span class="muted" id="${id}Msg"></span></div>`;
}
function wireRange(id, onLoad) {
  const r = $("#" + id + "Range"); r.onchange = () => { $("#" + id + "From").hidden = $("#" + id + "To").hidden = r.value !== "custom"; };
  $("#" + id + "Go").onclick = () => onLoad(); }
async function fetchHistory(metric, id) {
  const range = $("#" + id + "Range").value; let q = `?metric=${metric}&range=${range}`;
  if (range === "custom") { const f = $("#" + id + "From").value, t = $("#" + id + "To").value; if (!f || !t) throw new Error("Choose both dates."); q += `&from=${new Date(f).toISOString()}&to=${new Date(t).toISOString()}`; }
  return api("/sensors/history" + q);
}
function pHistory(v) {
  v.innerHTML = rangeBar("h") + `<div class="grid g-2">${SENSORS.map((s) => `<section class="card glass"><h3>${s.label}</h3><div class="chart-box"><canvas id="h-${s.key}"></canvas></div></section>`).join("")}</div>`;
  SENSORS.forEach((s) => (S.charts["h" + s.key] = mkChart($("#h-" + s.key), s.color, s.label)));
  const load = async () => { $("#hMsg").textContent = "Loading…";
    const res = await Promise.allSettled(SENSORS.map((s) => fetchHistory(s.key, "h")));
    res.forEach((r, i) => { if (r.status === "fulfilled") setChartData(S.charts["h" + SENSORS[i].key], r.value.map((p) => ({ t: p.timestamp, v: p.value }))); });
    const fail = res.filter((r) => r.status === "rejected"); $("#hMsg").textContent = fail.length ? "Failed to load: " + fail[0].reason.message : res.every((r) => !r.value?.length) ? "No records in this range." : ""; };
  wireRange("h", load); load();
}
function pAnalytics(v) {
  v.innerHTML = rangeBar("a") + `<section class="card glass"><div class="table-wrap"><table id="aTable"><tr><th>Sensor</th><th>Min</th><th>Average</th><th>Max</th><th>Readings</th><th>Time in danger</th></tr></table></div></section>`;
  const load = async () => { $("#aMsg").textContent = "Loading…"; const t = $("#aTable"); t.innerHTML = t.rows[0].outerHTML;
    for (const s of SENSORS) { try { const d = (await fetchHistory(s.key, "a")).map((p) => +p.value).filter((x) => !Number.isNaN(x));
      const dang = d.length ? Math.round((d.filter((x) => level(s.key, x) === "danger").length / d.length) * 100) : null;
      t.insertAdjacentHTML("beforeend", `<tr><td>${s.label}</td><td>${fmt(d.length ? Math.min(...d) : null)}</td><td>${fmt(avg(d))}</td><td>${fmt(d.length ? Math.max(...d) : null)}</td><td>${d.length}</td><td>${dang == null ? "—" : dang + "%"}</td></tr>`);
    } catch (e) { t.insertAdjacentHTML("beforeend", `<tr><td>${s.label}</td><td colspan="5" class="error">${esc(e.message)}</td></tr>`); } }
    $("#aMsg").textContent = ""; };
  wireRange("a", load); load();
}

/* Reports: CSV built from backend data in the browser */
function downloadCSV(name, rows) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
function pReports(v) {
  v.innerHTML = rangeBar("r") + `<div class="grid g-2">
   <section class="card glass"><h3>Sensor history</h3><p class="muted">One CSV per sensor for the selected range.</p><button class="btn primary" id="xS">Export sensor CSV</button></section>
   <section class="card glass"><h3>Alert history</h3><p class="muted">All alerts loaded from the backend.</p><button class="btn primary" id="xA">Export alert CSV</button></section>
   <section class="card glass"><h3>Daily and weekly reports</h3><p class="muted">Summary of every sensor over the last 24 hours or 7 days.</p><button class="btn" id="xD">Daily report</button> <button class="btn" id="xW">Weekly report</button></section>
   <section class="card glass"><h3>Worker report</h3><label for="rw">Worker</label><select id="rw">${S.workers.map((w) => `<option value="${esc(w.workerId)}">${esc(w.name)}</option>`).join("")}</select><br><br><button class="btn" id="xR">Export worker CSV</button></section></div>`;
  const msg = (t) => ($("#rMsg").textContent = t);
  $("#xS").onclick = async () => { try { msg("Preparing…"); const rows = [["sensor", "timestamp", "value"]];
    for (const s of SENSORS) (await fetchHistory(s.key, "r")).forEach((p) => rows.push([s.key, p.timestamp, p.value])); downloadCSV("sensor-history.csv", rows); msg(rows.length < 2 ? "No records in this range." : ""); } catch (e) { msg(e.message); } };
  $("#xA").onclick = async () => { try { const a = await api("/alerts"); downloadCSV("alert-history.csv", [["timestamp", "type", "worker", "message"], ...a.map((x) => [x.timestamp, x.type, x.workerId, x.message])]); } catch (e) { msg(e.message); } };
  const summary = (range, name) => async () => { try { msg("Preparing…"); const rows = [["sensor", "min", "avg", "max", "readings"]];
    for (const s of SENSORS) { const d = (await api(`/sensors/history?metric=${s.key}&range=${range}`)).map((p) => +p.value); rows.push([s.label, d.length ? Math.min(...d) : "", fmt(avg(d), 2), d.length ? Math.max(...d) : "", d.length]); } downloadCSV(name, rows); msg(""); } catch (e) { msg(e.message); } };
  $("#xD").onclick = summary("24h", "daily-report.csv"); $("#xW").onclick = summary("7d", "weekly-report.csv");
  $("#xR").onclick = async () => { const id = $("#rw").value; if (!id) return msg("Register a worker first."); try { const rows = [["sensor", "timestamp", "value"]];
    for (const s of SENSORS) (await api(`/sensors/history?metric=${s.key}&range=7d&workerId=${encodeURIComponent(id)}`)).forEach((p) => rows.push([s.key, p.timestamp, p.value])); downloadCSV(`worker-${id}.csv`, rows); } catch (e) { msg(e.message); } };
}

function pDevices(v) {
  v.innerHTML = `<section class="card glass"><div class="table-wrap"><table><tr><th>Device</th><th>Type</th><th>Status</th><th>Last seen</th></tr>${S.devices.map((d) =>
    `<tr><td>${esc(d.name || d.id)}</td><td>${esc(d.type || "device")}</td><td><span class="dot ${d.status === "online" ? "ok" : "bad"}"></span> ${esc(d.status || "unknown")}</td><td>${fmtTime(d.lastSeen)}</td></tr>`).join("") || '<tr><td colspan="4" class="empty">No devices reported by the backend yet.</td></tr>'}</table></div></section>`;
}
function pSettings(v) {
  v.innerHTML = `<section class="card glass"><h3>Alert thresholds</h3><p class="muted">Warning and danger limits used to colour readings. Leave blank for no limit.</p><div class="table-wrap"><table id="limTable">
  <tr><th>Sensor</th><th>Warn below</th><th>Warn above</th><th>Danger below</th><th>Danger above</th></tr>${SENSORS.map((s) => `<tr><td>${s.label}</td>${limits[s.key].map((x, i) => `<td><input type="number" step="any" data-k="${s.key}" data-i="${i}" value="${x ?? ""}"></td>`).join("")}</tr>`).join("")}</table></div>
  <div class="toolbar" style="margin-top:12px"><button class="btn primary" id="saveLim">Save thresholds</button><button class="btn" id="resetLim">Restore defaults</button></div></section>`;
  $("#saveLim").onclick = () => { const n = JSON.parse(JSON.stringify(limits)); v.querySelectorAll("[data-k]").forEach((i) => (n[i.dataset.k][i.dataset.i] = i.value === "" ? null : +i.value));
    limits = n; localStorage.setItem("mg_limits", JSON.stringify(n)); toast("Thresholds saved."); };
  $("#resetLim").onclick = () => { limits = DEFAULT_LIMITS; localStorage.removeItem("mg_limits"); render(); };
}

/* ---------- Router & boot ---------- */
function render() {
  destroyCharts(); const key = location.hash.slice(2) || "overview", page = PAGES[key] || PAGES.overview;
  $("#pageTitle").textContent = page.title; document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.k === key));
  page.render($("#view")); icons(); $("#sidebar").classList.remove("open");
}
$("#nav").innerHTML = Object.entries(PAGES).map(([k, p]) => `<a href="#/${k}" data-k="${k}"><i data-lucide="${p.icon}"></i><span>${p.title}</span></a>`).join("");
$("#logout").onclick = () => { sessionStorage.removeItem("mg_token"); location.replace("login.html"); };
$("#menuBtn").onclick = () => $("#sidebar").classList.toggle("open");
$("#muteBtn").onclick = () => { S.muted = !S.muted; $("#muteBtn").style.opacity = S.muted ? .5 : 1; };
$("#themeBtn").onclick = () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; localStorage.setItem("mg_theme", t); };
document.documentElement.dataset.theme = localStorage.getItem("mg_theme") || "dark";
window.addEventListener("hashchange", render);
setInterval(() => { if (location.hash === "#/live") renderSensorCards(); renderOverviewStats(); }, 5000); // refresh "stale" status
loadCore().then(() => { if (!location.hash) location.hash = "#/overview"; render(); connectSocket(); });
