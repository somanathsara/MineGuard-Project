'use strict';
const Device = require('../models/Device');
const env = require('../config/env');
const { emit } = require('../sockets');

/** A device is online only if it has been heard from within the timeout. */
function present(device) {
  const fresh = Date.now() - new Date(device.lastSeen).getTime() < env.offlineTimeoutMs;
  return { ...device, connectionStatus: fresh ? device.connectionStatus : 'offline' };
}

async function markSeen(deviceId, { workerId, firmwareVersion } = {}) {
  const update = {
    lastSeen: new Date(),
    connectionStatus: 'online',
    ...(workerId && { workerId }),
    ...(firmwareVersion && { firmwareVersion }),
  };
  const before = await Device.findOneAndUpdate(
    { deviceId }, { $set: update }, { upsert: true, returnDocument: 'before' }
  ).lean();

  if (!before || before.connectionStatus !== 'online') {
    emit('device:status', { deviceId, connectionStatus: 'online', lastSeen: update.lastSeen });
  }
}

async function sweepOffline() {
  const cutoff = new Date(Date.now() - env.offlineTimeoutMs);
  const stale = await Device.find({ connectionStatus: 'online', lastSeen: { $lt: cutoff } }).lean();
  for (const d of stale) {
    // Conditional update: skip if a packet arrived in the meantime.
    const res = await Device.updateOne(
      { _id: d._id, connectionStatus: 'online', lastSeen: { $lt: cutoff } },
      { connectionStatus: 'offline' }
    );
    if (res.modifiedCount) {
      emit('device:status', { deviceId: d.deviceId, connectionStatus: 'offline', lastSeen: d.lastSeen });
    }
  }
}

function startMonitor() {
  const run = () => sweepOffline().catch((e) => console.error('Device monitor:', e.message));
  run();
  return setInterval(run, env.offlineCheckMs);
}

module.exports = { present, markSeen, sweepOffline, startMonitor };
