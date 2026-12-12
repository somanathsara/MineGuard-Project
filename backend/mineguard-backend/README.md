# MINE GUARD backend

ESP32 TX -> RA-02 LoRa -> ESP32 RX -> Wi-Fi -> this backend -> MongoDB Atlas -> dashboard (REST + Socket.IO)

> **Safety notice.** This is prototype software, not a certified safety system. It must not be
> the only protection for people underground. Keep certified gas detectors, local audible and
> visual alarms and your mine's emergency procedures. Internet, Wi-Fi, LoRa or the host can fail.

## 1. Install and run

Needs Node.js 20.19 or newer.

```bash
npm install
cp .env.example .env     # fill it in
npm start                # npm run dev for auto-reload
npm test
```

To build the same dependency set from scratch:

```bash
npm install express mongoose socket.io jsonwebtoken dotenv helmet cors express-rate-limit bcryptjs
```

## 2. MongoDB Atlas

1. Create an account at mongodb.com/atlas and a free cluster.
2. **Database Access**: add a user with a strong password and read/write on `mineguard` only.
3. **Network Access**: add your IP. For Render, add the service's outbound IPs (shown in the
   Render dashboard). `0.0.0.0/0` also works but opens the database to any address.
4. **Connect > Drivers**: copy the connection string, add `/mineguard` before the `?`, and set it
   as `MONGODB_URI`. URL-encode special characters in the password.

Collections (`workers`, `sensorreadings`, `alerts`, `devices`, `admins`) and indexes are created
automatically. Readings are kept forever: at one packet every few seconds a free cluster can fill
within weeks, so plan exports or deletion of old readings.

## 3. Environment variables

See `.env.example`. Required: `MONGODB_URI`, `JWT_SECRET`, `DEVICE_TOKENS`.
Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` for the first start. To reset a password or add an
account: `npm run create-admin` (add `-- viewer` for a read-only account).

### Safety thresholds

None are shipped. A blank limit means that metric raises **no alert**, and readings show
`UNCONFIGURED` instead of `SAFE`. SOS always works.

Take values from calibration of your own sensors and the standard that applies to your mine
(and, for heart rate and body temperature, qualified medical advice), then set
`THRESHOLDS_VALIDATED=true`. The server will not start with limits set and this flag missing.

- MQ-2 and MQ-7 values are raw ADC counts (0-4095), **not ppm**. They drift with temperature,
  humidity and age, and need warm-up. The MQ-7 also needs its heater cycle for CO readings.
- `*_WARNING` / `*_DANGER` trigger at or above the value; `*_LOW` variants at or below it.
- A heart rate of 0 is stored and evaluated as a real value (it may also mean no skin contact).

### Alert behaviour

- One active alert per worker and condition. Repeated packets create no duplicates.
- WARNING to DANGER closes the warning and creates a new DANGER alert.
- An alert closes after `ALERT_CLEAR_COUNT` consecutive normal packets. History is kept.
- SOS: a new alert each time SOS goes from 0 to 1. Make the TX repeat `1` for several packets
  so that one lost LoRa packet cannot lose the SOS.
- A packet with a failed sensor (for example `nan`) is rejected and not stored, but a readable
  SOS in it still raises the emergency alert.
- Acknowledging records who saw an alert. It does not close the condition.

## 4. CSV format

`workerId,mq2,mq7,temperature,humidity,heartRate,humanTemperature,sos`

| Packet | Result |
|---|---|
| `WORKER_01,1250,980,31.5,65,82,36.7,0` | accepted |
| `WORKER_02,800,640,29.0,71,90,36.9,1` | accepted, SOS alert |
| `WORKER_01,1250,980,31.5,65,82,36.7` | rejected: 7 fields |
| `WORKER_01,,980,31.5,65,82,36.7,0` | rejected: empty value (never read as 0) |
| `WORKER_01,1250,980,nan,65,82,36.7,0` | rejected: sensor failure |

Change `CSV_FIELDS` / `CSV_DELIMITER` if the order changes (`ignore` skips a column). All eight
fields must stay present. A brand-new measurement also needs a change to the model and parser.
If you reorder fields, update `isSos()` in the sketch. `RANGE_<NAME>_MIN/MAX` override the
plausibility limits, for example `RANGE_HEART_RATE_MAX=240`.

## 5. API

Dashboard routes need `Authorization: Bearer <token>`.

| Method and path | Notes |
|---|---|
| `POST /api/iot/data` | headers `x-device-id`, `x-device-token`; body `text/csv`, or JSON `{"csv":"...","firmwareVersion":"..."}` |
| `POST /api/auth/login` | `{"username":"","password":""}` |
| `GET /api/health` | public |
| `GET /api/sensors/latest` | `workerId`; each row has `stale` |
| `GET /api/sensors/history` | `workerId`, `deviceId`, `from`, `to`, `page`, `limit` (max 500) |
| `GET /api/sensors/worker/:workerId` | same filters |
| `GET /api/alerts` | plus `acknowledged`, `active`, `severity`, `alertType` |
| `POST /api/alerts/:id/acknowledge` | admin |
| `GET /api/devices` | online/offline status |
| `GET /api/workers` | `page`, `limit` |
| `PATCH /api/workers/:workerId` | admin; `{"workerName":""}` |
| `GET /api/analytics/summary` | `from`, `to`, `workerId`; defaults to 24 hours |

Gateway success response (HTTP 201):

```json
{"success":true,"message":"Sensor data received","workerId":"WORKER_01","safetyStatus":"UNCONFIGURED","alertsCreated":0}
```

Errors: 401 bad gateway or user credentials, 422 invalid packet, 429 rate limit.

### Testing with Postman

Anything you post is stored as a real reading, so test against a separate database
(for example `/mineguard_test`), never the live one.

1. `GET {{url}}/api/health` should return `"database":"connected"`.
2. `POST {{url}}/api/iot/data`, headers `x-device-id: ESP32_RX_01`, `x-device-token: <token>`,
   `Content-Type: text/csv`, raw body `WORKER_01,1250,980,31.5,65,82,36.7,0`.
3. `POST {{url}}/api/auth/login` with JSON credentials; copy `token`.
4. Use Authorization type **Bearer Token** for the `GET` routes.

## 6. ESP32 RX

Open `esp32_rx/esp32_rx.ino`, install the **LoRa** library (Sandeep Mistry), copy
`secrets.example.h` to `secrets.h` and fill it in. Frequency, sync word, spreading factor,
bandwidth and CRC must match the TX (the sketch enables CRC). The TX payload is exactly the CSV line.

For `ROOT_CA`, open your Render URL in a desktop browser, view the certificate, select the
**top (root)** certificate and export it as Base64/PEM. Or run
`openssl s_client -showcerts -connect YOUR-SERVICE.onrender.com:443` and check which root signs
the last certificate shown, then download that root from the authority.

For a LAN test against your PC, use `http://<PC-IP>:5000/api/iot/data` and a plain `WiFiClient`
instead of `WiFiClientSecure` (remove `setCACert`). Never do this over the internet.

LoRa itself is not authenticated: the token protects the RX-to-server link only.

## 7. Deploy on Render

1. Push this folder to GitHub (`.env` and `secrets.h` are git-ignored).
2. Render > **New > Web Service** (or **Blueprint**, which reads `render.yaml`).
3. Build command `npm ci --omit=dev`, start command `npm start`, health check `/api/health`.
4. Add the environment variables: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`,
   `DEVICE_TOKENS`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `CORS_ORIGINS`, thresholds.
   Do not set `PORT`; Render provides it.
5. `CORS_ORIGINS=https://your-app.vercel.app` (exact origin; add preview URLs separately).
6. Your API URL is `https://YOUR-SERVICE.onrender.com`: use it in the sketch and frontend.

Run **one instance**: packet ordering and Socket.IO events are kept in that process.
Free Render services sleep when idle and can take about a minute to wake, losing readings in
that time. Use an always-on paid instance for real monitoring.

## 8. Frontend integration (Vercel)

Set `VITE_API_URL` (Vite) or `NEXT_PUBLIC_API_URL` (Next.js) to the Render URL.
`npm install socket.io-client`

```js
import { io } from 'socket.io-client';

const API = import.meta.env.VITE_API_URL;

export async function login(username, password) {
  const res = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error('Login failed');
  return (await res.json()).token;
}

export const get = (path, token) =>
  fetch(`${API}/api${path}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  });

export function connect(token, { onSensor, onAlert, onAlertUpdate, onDevice, onLink, onResync }) {
  const socket = io(API, { auth: { token } });
  socket.on('connect', () => { onLink(true); onResync(); }); // refetch what was missed
  socket.on('disconnect', () => onLink(false));
  socket.on('connect_error', () => onLink(false));
  socket.on('sensor:update', onSensor);
  socket.on('alert:new', onAlert);
  socket.on('alert:updated', onAlertUpdate); // acknowledged
  socket.on('device:status', onDevice);
  return socket;
}
```

In the dashboard:
- While the socket is disconnected, show "connection lost" and do not show devices as online.
- Show a worker's values as stale when `stale` is true or no update arrived within the timeout.
  An online gateway does not mean every worker's transmitter is still sending.
- Never put `DEVICE_TOKENS`, `MONGODB_URI` or `JWT_SECRET` in frontend code.
- Events: `sensor:update` (a reading), `alert:new` and `alert:updated` (an alert),
  `device:status` (`{deviceId, connectionStatus, lastSeen}`).
