'use strict';
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

function requireAuth(req, res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new ApiError(401, 'Authentication required');
  try {
    req.user = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new ApiError(401, 'Invalid or expired token');
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') throw new ApiError(403, 'Admin role required');
  next();
}

module.exports = { requireAuth, requireAdmin };
