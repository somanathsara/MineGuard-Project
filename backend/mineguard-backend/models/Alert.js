'use strict';
const { Schema, model } = require('mongoose');

const alertSchema = new Schema({
  workerId: { type: String, required: true },
  deviceId: { type: String, required: true },
  alertType: {
    type: String,
    required: true,
    enum: ['MQ2_GAS', 'MQ7_CO', 'TEMPERATURE', 'HEART_RATE', 'HUMAN_TEMPERATURE', 'SOS'],
  },
  severity: { type: String, required: true, enum: ['WARNING', 'DANGER'] },
  sensorValue: { type: Number, required: true },
  message: { type: String, required: true },
  acknowledged: { type: Boolean, default: false },
  acknowledgedAt: { type: Date, default: null },
  acknowledgedBy: { type: String, default: null },
  active: { type: Boolean, default: true }, // condition still present
  clearCount: { type: Number, default: 0 },
  resolvedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false });

// At most one active alert per worker per condition.
alertSchema.index(
  { workerId: 1, alertType: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);
alertSchema.index({ workerId: 1, createdAt: -1 });
alertSchema.index({ createdAt: -1 });
alertSchema.index({ acknowledged: 1, createdAt: -1 });

module.exports = model('Alert', alertSchema);
