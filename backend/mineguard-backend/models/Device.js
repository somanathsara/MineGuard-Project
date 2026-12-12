'use strict';
const { Schema, model } = require('mongoose');

const deviceSchema = new Schema({
  deviceId: { type: String, required: true, unique: true },
  workerId: { type: String, default: null }, // last worker relayed by this gateway
  lastSeen: { type: Date, required: true },
  connectionStatus: { type: String, enum: ['online', 'offline'], default: 'offline' },
  firmwareVersion: { type: String, default: null },
}, { versionKey: false });

module.exports = model('Device', deviceSchema);
