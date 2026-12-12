'use strict';
const SensorReading = require('../models/SensorReading');
const Alert = require('../models/Alert');
const Device = require('../models/Device');
const Worker = require('../models/Worker');
const { present } = require('../services/deviceService');
const { filter } = require('../utils/query');

const METRICS = ['mq2', 'mq7', 'temperature', 'humidity', 'heartRate', 'humanTemperature'];

// Defaults to the last 24 hours.
exports.summary = async (req, res) => {
  const to = req.query.to ? undefined : new Date();
  const from = req.query.from ? undefined : new Date(Date.now() - 24 * 3600 * 1000);
  const query = { ...req.query, ...(from && { from: from.toISOString() }), ...(to && { to: to.toISOString() }) };
  const readingWhere = filter(query, 'receivedAt');
  const alertWhere = filter(query, 'createdAt');

  const group = { _id: '$workerId', readings: { $sum: 1 } };
  for (const m of METRICS) {
    group[`${m}_avg`] = { $avg: `$${m}` };
    group[`${m}_min`] = { $min: `$${m}` };
    group[`${m}_max`] = { $max: `$${m}` };
  }

  const [rows, alertRows, unacknowledged, devices, totalWorkers] = await Promise.all([
    SensorReading.aggregate([{ $match: readingWhere }, { $group: group }]),
    Alert.aggregate([
      { $match: alertWhere },
      { $group: { _id: { type: '$alertType', severity: '$severity' }, count: { $sum: 1 } } },
    ]),
    Alert.countDocuments({ acknowledged: false }),
    Device.find().lean(),
    Worker.countDocuments(),
  ]);

  const online = devices.map(present).filter((d) => d.connectionStatus === 'online').length;

  res.json({
    success: true,
    range: { from: readingWhere.receivedAt.$gte, to: readingWhere.receivedAt.$lte },
    totalWorkers,
    devices: { total: devices.length, online, offline: devices.length - online },
    totalReadings: rows.reduce((n, r) => n + r.readings, 0),
    unacknowledgedAlerts: unacknowledged,
    alerts: alertRows.map((a) => ({ alertType: a._id.type, severity: a._id.severity, count: a.count })),
    workers: rows.map((r) => ({
      workerId: r._id,
      readings: r.readings,
      metrics: Object.fromEntries(METRICS.map((m) => [m, { avg: r[`${m}_avg`], min: r[`${m}_min`], max: r[`${m}_max`] }])),
    })),
  });
};
