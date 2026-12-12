'use strict';
const Alert = require('../models/Alert');
const env = require('../config/env');
const { metrics } = require('../config/thresholds');
const { emit } = require('../sockets');

/** Pure threshold check for one value: 'DANGER', 'WARNING' or null. */
function levelFor(value, m) {
  if ((m.dangerHigh !== null && value >= m.dangerHigh) || (m.dangerLow !== null && value <= m.dangerLow)) return 'DANGER';
  if ((m.warningHigh !== null && value >= m.warningHigh) || (m.warningLow !== null && value <= m.warningLow)) return 'WARNING';
  return null;
}

function evaluate(data) {
  const results = metrics
    .filter((m) => m.configured)
    .map((m) => ({ metric: m, value: data[m.key], level: levelFor(data[m.key], m) }));
  const unconfigured = metrics.filter((m) => !m.configured).map((m) => m.key);

  let status;
  if (data.sos || results.some((r) => r.level === 'DANGER')) status = 'DANGER';
  else if (results.some((r) => r.level === 'WARNING')) status = 'WARNING';
  // Never claim SAFE while some metric has no limit to be compared with.
  else status = unconfigured.length ? 'UNCONFIGURED' : 'SAFE';

  return { status, results, unconfigured };
}

async function createAlert(fields) {
  try {
    const alert = await Alert.create(fields);
    emit('alert:new', alert.toObject());
    return alert;
  } catch (err) {
    if (err.code === 11000) return null; // already active
    throw err;
  }
}

const close = (id) => Alert.updateOne({ _id: id }, { active: false, resolvedAt: new Date() });

/** Applies one condition. level = null means the reading is back within limits. */
async function apply({ workerId, deviceId, alertType, level, value, message, clearAfter }) {
  const current = await Alert.findOne({ workerId, alertType, active: true });
  const fields = { workerId, deviceId, alertType, severity: level, sensorValue: value, message };

  if (level) {
    if (!current) return createAlert(fields);
    if (current.severity === 'WARNING' && level === 'DANGER') {
      await close(current._id); // escalation: keep the warning in history
      return createAlert(fields);
    }
    if (current.clearCount) await Alert.updateOne({ _id: current._id }, { clearCount: 0 });
    return null;
  }

  if (current) {
    // Several clean packets are required, so a value hovering at a limit does not spam alerts.
    if (current.clearCount + 1 >= clearAfter) await close(current._id);
    else await Alert.updateOne({ _id: current._id }, { $inc: { clearCount: 1 } });
  }
  return null;
}

const raiseSos = (workerId, deviceId, note = '') => apply({
  workerId, deviceId, alertType: 'SOS', level: 'DANGER', value: 1,
  message: `EMERGENCY: SOS activated by ${workerId}${note}`, clearAfter: 1,
});

async function processAlerts(workerId, deviceId, data, evaluation) {
  const created = [];
  // SOS goes first: nothing else should delay it.
  if (data.sos) created.push(await raiseSos(workerId, deviceId));
  else await apply({ workerId, deviceId, alertType: 'SOS', level: null, clearAfter: 1 });

  for (const { metric, value, level } of evaluation.results) {
    created.push(await apply({
      workerId, deviceId, alertType: metric.type, level, value,
      message: level ? `${level}: ${metric.label} reading ${value} for ${workerId}` : '',
      clearAfter: env.alertClearCount,
    }));
  }
  return created.filter(Boolean);
}

module.exports = { evaluate, levelFor, processAlerts, raiseSos };
