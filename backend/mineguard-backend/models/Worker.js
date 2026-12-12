'use strict';
const { Schema, model } = require('mongoose');

const workerSchema = new Schema({
  workerId: { type: String, required: true, unique: true },
  workerName: { type: String, required: true, maxlength: 100 },
  deviceId: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false });

module.exports = model('Worker', workerSchema);
