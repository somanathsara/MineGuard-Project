'use strict';
const Device = require('../models/Device');
const { present } = require('../services/deviceService');

exports.list = async (req, res) => {
  const devices = await Device.find().sort({ deviceId: 1 }).lean();
  res.json({ success: true, data: devices.map(present) });
};
