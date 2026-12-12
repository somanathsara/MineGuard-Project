'use strict';
const SensorReading = require('../models/SensorReading');
const Worker = require('../models/Worker');
const ApiError = require('../utils/ApiError');
const { parseCsv } = require('../utils/csvParser');
const { evaluate, processAlerts, raiseSos } = require('./alertService');
const { markSeen } = require('./deviceService');
const { emit } = require('../sockets');

// Packets of one worker are handled one at a time (keeps alert state consistent).
// This assumes a single server instance.
const queues = new Map();
function inOrder(key, task) {
  const run = (queues.get(key) || Promise.resolve()).then(task);
  const tail = run.catch(() => {}).finally(() => { if (queues.get(key) === tail) queues.delete(key); });
  queues.set(key, tail);
  return run;
}

async function ensureWorker(workerId, deviceId) {
  await Worker.updateOne(
    { workerId },
    { $set: { deviceId }, $setOnInsert: { workerName: workerId, createdAt: new Date() } },
    { upsert: true }
  );
}

async function ingest({ deviceId, csv, firmwareVersion }) {
  const parsed = parseCsv(csv);

  if (!parsed.ok) {
    // The gateway is alive even though the packet is bad.
    await markSeen(deviceId, { firmwareVersion });
    console.warn(`Rejected packet from ${deviceId}: ${JSON.stringify(parsed.originalCsv)} (${parsed.errors.join('; ')})`);
    if (parsed.sos) {
      const { workerId } = parsed.sos;
      await inOrder(workerId, async () => {
        await ensureWorker(workerId, deviceId);
        await raiseSos(workerId, deviceId, ' (packet had invalid sensor values)');
      });
    }
    throw new ApiError(422, parsed.sos ? 'Invalid packet; SOS alert was still raised' : 'Invalid CSV packet', parsed.errors);
  }

  const { data, originalCsv } = parsed;
  const { workerId } = data;

  return inOrder(workerId, async () => {
    const evaluation = evaluate(data);
    await ensureWorker(workerId, deviceId);
    const reading = await SensorReading.create({
      ...data, deviceId, originalCsv, safetyStatus: evaluation.status, receivedAt: new Date(),
    });
    emit('sensor:update', { ...reading.toObject(), unconfiguredMetrics: evaluation.unconfigured });
    await markSeen(deviceId, { workerId, firmwareVersion });
    const alerts = await processAlerts(workerId, deviceId, data, evaluation);
    return { workerId, safetyStatus: evaluation.status, alertsCreated: alerts.length };
  });
}

module.exports = { ingest };
