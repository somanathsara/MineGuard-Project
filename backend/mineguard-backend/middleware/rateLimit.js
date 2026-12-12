'use strict';
const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');

const make = (windowMs, limit, extra = {}) => rateLimit({
  windowMs,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests' },
  ...extra,
});

module.exports = {
  iotLimiter: make(60 * 1000, env.iotRateLimit),
  apiLimiter: make(60 * 1000, env.apiRateLimit),
  loginLimiter: make(15 * 60 * 1000, 10, { skipSuccessfulRequests: true }),
};
