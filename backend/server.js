'use strict';
const env = require('./config/env');
const http = require('http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { initSockets } = require('./sockets');
const { startMonitor } = require('./services/deviceService');
const { seedAdmin } = require('./services/adminService');
const { metrics } = require('./config/thresholds');

const app = express();
app.set('trust proxy', env.trustProxy); // Render sits behind a proxy
app.use(helmet());
app.use(cors({ origin: env.corsOrigins }));
app.use(express.json({ limit: '2kb' }));
app.use('/api', routes);
app.use(notFound);
app.use(errorHandler);

async function start() {
  await connectDB();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init())); // build indexes
  await seedAdmin(env.adminUsername, env.adminPassword);

  const off = metrics.filter((m) => !m.configured).map((m) => m.key);
  if (off.length) console.warn(`WARNING: no safety thresholds for ${off.join(', ')} - no alerts for these (SOS still works).`);

  const server = http.createServer(app);
  const io = initSockets(server);
  const monitor = startMonitor();
  server.listen(env.port, () => console.log(`MINE GUARD backend listening on port ${env.port}`));

  const shutdown = () => {
    clearInterval(monitor);
    io.close(async () => { await mongoose.disconnect(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  console.error('Startup failed:', err.message);
  process.exit(1);
});
