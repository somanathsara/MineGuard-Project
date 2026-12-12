'use strict';
const { isValidObjectId } = require('mongoose');
const Alert = require('../models/Alert');
const ApiError = require('../utils/ApiError');
const { filter, paginate, text } = require('../utils/query');
const { emit } = require('../sockets');

exports.list = async (req, res) => {
  const where = filter(req.query, 'createdAt');
  for (const key of ['acknowledged', 'active']) {
    const v = text(req.query[key], key);
    if (v !== undefined) where[key] = v === 'true';
  }
  const severity = text(req.query.severity, 'severity');
  const alertType = text(req.query.alertType, 'alertType');
  if (severity) where.severity = severity;
  if (alertType) where.alertType = alertType;
  res.json(await paginate(Alert, where, { createdAt: -1 }, req.query));
};

exports.acknowledge = async (req, res) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) throw new ApiError(400, 'Invalid alert id');
  const updated = await Alert.findOneAndUpdate(
    { _id: id, acknowledged: false },
    { acknowledged: true, acknowledgedAt: new Date(), acknowledgedBy: req.user.username },
    { returnDocument: 'after' }
  ).lean();
  const alert = updated || await Alert.findById(id).lean();
  if (!alert) throw new ApiError(404, 'Alert not found');
  if (updated) emit('alert:updated', alert);
  res.json({ success: true, data: alert });
};
