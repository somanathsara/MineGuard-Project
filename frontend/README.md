# MINE GUARD – Smart Mining Safety Dashboard

Static front end (HTML, CSS, vanilla JS, Chart.js, Socket.IO client, Lucide). It shows only data your Node.js backend sends. There are no random or demo values anywhere; empty sensors show **WAITING FOR DEVICE DATA**.

## Run
1. Edit `config.js`: set `API_BASE_URL` (REST, e.g. `https://api.example.com/api`) and `SOCKET_URL` (Socket.IO origin).
2. Serve the folder: `npx serve .` locally, or deploy to Vercel (`vercel` in this folder; no build step).
3. Enable CORS on the backend for your dashboard origin.

## Backend contract
**Auth:** `POST /auth/login {email,password}` → `{token}`. Every other call sends `Authorization: Bearer <token>`; the Socket.IO handshake gets `auth: {token}`. The token is kept in `sessionStorage` (cleared when the tab closes). For stronger protection, switch to an httpOnly cookie issued by your backend.

**REST:** `GET /workers`, `POST /workers {name,workerId}`, `DELETE /workers/:id`, `GET /devices`, `GET /alerts`,
`GET /sensors/history?metric=<mq2|mq7|temperature|humidity|heartRate|bodyTemp>&range=<1h|24h|7d|30d|custom>[&from=ISO&to=ISO][&workerId=]` → `[{timestamp,value}]` (from MongoDB).

**Socket events**
- `sensor:update` `{workerId, deviceId, mq2, mq7, temperature, humidity, heartRate, bodyTemp, sos, timestamp}`
- `alert:new` `{type, message, workerId, timestamp}` (types: `mq2`, `mq7`, `temperature`, `heartRate`, `sos`, `gateway`)
- `device:status` `{id, name, type, status: "online"|"offline", lastSeen}` (use `type: "gateway"` for the ESP32 gateway)

## Notes
- Thresholds (Settings page) are stored in the browser and only colour readings; authoritative alerts should come from the backend via `alert:new`.
- A worker counts as active if data arrived in the last 60 s (`STALE_MS` in `script.js`).
- The dashboard also raises a local alert when the Socket.IO connection drops or the gateway reports offline.
