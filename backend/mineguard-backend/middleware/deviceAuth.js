'use strict';
const crypto = require('crypto');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const hash = (s) => crypto.createHash('sha256').update(s).digest();

// Headers: x-device-id and x-device-token
function deviceAuth(req, res, next) {
  const deviceId = req.get('x-device-id') || '';
  const token = req.get('x-device-token') || '';
  const expected = env.deviceTokens.get(deviceId);
  const match = crypto.timingSafeEqual(hash(token), hash(expected || ''));
  if (!expected || !match) throw new ApiError(401, 'Gateway authentication failed');
  req.deviceId = deviceId;
  next();
}

module.exports = deviceAuth;
