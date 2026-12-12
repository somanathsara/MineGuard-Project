'use strict';
require('dotenv').config({ quiet: true });

const errors = [];
const str = (name, fallback = '') => (process.env[name] ?? '').trim() || fallback;

function num(name, fallback) {
  const raw = str(name);
  if (raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) errors.push(`${name} must be a number`);
  return value;
}

const list = (name, fallback = '') =>
  str(name, fallback).split(',').map((s) => s.trim()).filter(Boolean);

// "ESP32_RX_01:token,ESP32_RX_02:token"
const deviceTokens = new Map();
for (const pair of list('DEVICE_TOKENS')) {
  const i = pair.indexOf(':');
  const id = pair.slice(0, i).trim();
  const token = pair.slice(i + 1).trim();
  if (i < 1 || token.length < 16) errors.push('DEVICE_TOKENS entries must be deviceId:token (token of 16+ characters)');
  else deviceTokens.set(id, token);
}

const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  port: num('PORT', 5000),
  mongoUri: str('MONGODB_URI'),
  jwtSecret: str('JWT_SECRET'),
  jwtExpiresIn: str('JWT_EXPIRES_IN', '8h'),
  adminUsername: str('ADMIN_USERNAME'),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  deviceTokens,
  // A trailing slash would never match the browser's Origin header.
  corsOrigins: list('CORS_ORIGINS').map((o) => o.replace(/\/+$/, '')),
  trustProxy: num('TRUST_PROXY', 1),
  offlineTimeoutMs: num('DEVICE_OFFLINE_TIMEOUT_SECONDS', 30) * 1000,
  offlineCheckMs: num('DEVICE_CHECK_INTERVAL_SECONDS', 5) * 1000,
  alertClearCount: num('ALERT_CLEAR_COUNT', 3),
  iotRateLimit: num('IOT_RATE_LIMIT_PER_MINUTE', 600),
  apiRateLimit: num('API_RATE_LIMIT_PER_MINUTE', 300),
};

if (!env.mongoUri) errors.push('MONGODB_URI is required');
if (env.jwtSecret.length < 32) errors.push('JWT_SECRET is required (32+ characters)');
if (deviceTokens.size === 0) errors.push('DEVICE_TOKENS is required');
if (!(env.offlineTimeoutMs > 0 && env.offlineCheckMs > 0)) errors.push('Device timeout and check interval must be above 0');
if (!(env.alertClearCount >= 1)) errors.push('ALERT_CLEAR_COUNT must be at least 1');

if (errors.length) {
  console.error('Configuration error:\n - ' + errors.join('\n - '));
  process.exit(1);
}

module.exports = env;
