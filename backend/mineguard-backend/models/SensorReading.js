'use strict';
const { Schema, model } = require('mongoose');

const readingSchema = new Schema({
  workerId: { type: String, required: true },
  deviceId: { type: String, required: true },
  mq2: { type: Number, required: true },
  mq7: { type: Number, required: true },
  temperature: { type: Number, required: true },
  humidity: { type: Number, required: true },
  heartRate: { type: Number, required: true },
  humanTemperature: { type: Number, required: true },
  sos: { type: Boolean, required: true },
  safetyStatus: { type: String, enum: ['SAFE', 'WARNING', 'DANGER', 'UNCONFIGURED'], required: true },
  originalCsv: { type: String, required: true },
  receivedAt: { type: Date, default: Date.now }, // always server time
}, { versionKey: false });

readingSchema.index({ workerId: 1, receivedAt: -1 });
readingSchema.index({ deviceId: 1, receivedAt: -1 });
readingSchema.index({ receivedAt: -1 });

module.exports = model('SensorReading', readingSchema);
