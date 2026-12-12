'use strict';
const { ingest } = require('../services/ingestService');

// Accepts JSON {"csv": "...", "firmwareVersion": "..."} or a raw text/csv body.
exports.receive = async (req, res) => {
  const raw = typeof req.body === 'string';
  const csv = raw ? req.body : req.body?.csv;
  const fw = raw ? req.get('x-firmware-version') : req.body?.firmwareVersion;
  const firmwareVersion = typeof fw === 'string' ? fw.slice(0, 32) : undefined;

  const result = await ingest({ deviceId: req.deviceId, csv, firmwareVersion });
  res.status(201).json({ success: true, message: 'Sensor data received', ...result });
};
