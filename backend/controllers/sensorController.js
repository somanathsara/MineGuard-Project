'use strict';
const SensorReading = require('../models/SensorReading');
const Worker = require('../models/Worker');
const env = require('../config/env');
const { filter, paginate } = require('../utils/query');

// Newest reading of each worker. `stale` = too old to be treated as live.
exports.latest = async (req, res) => {
  const where = req.query.workerId ? { workerId: filter(req.query, 'receivedAt').workerId } : {};
  const workers = await Worker.find(where).lean();
  const rows = await Promise.all(workers.map(async (w) => {
    const r = await SensorReading.findOne({ workerId: w.workerId }).sort({ receivedAt: -1 }).lean();
    return r && { ...r, workerName: w.workerName, stale: Date.now() - r.receivedAt.getTime() >= env.offlineTimeoutMs };
  }));
  res.json({ success: true, data: rows.filter(Boolean) });
};

exports.history = async (req, res) => {
  res.json(await paginate(SensorReading, filter(req.query, 'receivedAt'), { receivedAt: -1 }, req.query));
};

exports.byWorker = async (req, res) => {
  const where = { ...filter(req.query, 'receivedAt'), workerId: req.params.workerId };
  res.json(await paginate(SensorReading, where, { receivedAt: -1 }, req.query));
};
