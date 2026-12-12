'use strict';
const ApiError = require('./ApiError');

function text(value, name) {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 64) throw new ApiError(400, `Invalid ${name}`);
  return value;
}

function date(value, name) {
  const s = text(value, name);
  if (s === undefined) return undefined;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new ApiError(400, `${name} must be an ISO 8601 date`);
  return d;
}

function pagination(query) {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 50);
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw new ApiError(400, 'Invalid page');
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new ApiError(400, 'limit must be 1-500');
  return { page, limit, skip: (page - 1) * limit };
}

function filter(query, dateField) {
  const out = {};
  const workerId = text(query.workerId, 'workerId');
  const deviceId = text(query.deviceId, 'deviceId');
  if (workerId) out.workerId = workerId;
  if (deviceId) out.deviceId = deviceId;
  const from = date(query.from, 'from');
  const to = date(query.to, 'to');
  if (from || to) out[dateField] = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  return out;
}

async function paginate(Model, where, sort, query) {
  const { page, limit, skip } = pagination(query);
  const [data, total] = await Promise.all([
    Model.find(where).sort(sort).skip(skip).limit(limit).lean(),
    Model.countDocuments(where),
  ]);
  return { success: true, data, page, limit, total, totalPages: Math.ceil(total / limit) };
}

module.exports = { text, filter, paginate };
