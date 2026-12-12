'use strict';
const config = require('../config/csv');

const NUMERIC = ['mq2', 'mq7', 'temperature', 'humidity', 'heartRate', 'humanTemperature'];
const WORKER_ID = /^[A-Za-z0-9_-]{1,32}$/;
const DECIMAL = /^-?\d+(\.\d+)?$/; // rejects "", "nan", "inf", "0x1F", "1e3"

/**
 * Returns { ok: true, data, originalCsv } or { ok: false, errors, sos, originalCsv }.
 * `sos` on a failure holds { workerId } when an SOS can still be read from a
 * bad packet, so that a failed sensor can never silence an emergency.
 */
function parseCsv(input, cfg = config) {
  if (typeof input !== 'string' || input.trim() === '') {
    return { ok: false, errors: ['CSV data is missing'], sos: null, originalCsv: '' };
  }
  const originalCsv = input.replace(/[\r\n\0]+$/, '');
  if (originalCsv.length > cfg.maxLength) {
    return { ok: false, errors: ['CSV packet is too long'], sos: null, originalCsv: originalCsv.slice(0, cfg.maxLength) };
  }

  const parts = originalCsv.trim().split(cfg.delimiter).map((p) => p.trim());
  const raw = {};
  cfg.fields.forEach((name, i) => { if (name !== 'ignore') raw[name] = parts[i]; });

  const errors = [];
  if (parts.length !== cfg.fields.length) {
    errors.push(`Expected ${cfg.fields.length} fields, received ${parts.length}`);
  }

  const data = {};
  if (WORKER_ID.test(raw.workerId || '')) data.workerId = raw.workerId;
  else errors.push('workerId must be 1-32 letters, digits, "_" or "-"');

  for (const name of NUMERIC) {
    const text = raw[name];
    const { min, max } = cfg.ranges[name];
    if (text === undefined || !DECIMAL.test(text)) errors.push(`${name} is missing or not a number`);
    else if (Number(text) < min || Number(text) > max) errors.push(`${name} is outside ${min}..${max}`);
    else data[name] = Number(text);
  }

  if (raw.sos === '0' || raw.sos === '1') data.sos = raw.sos === '1';
  else errors.push('sos must be 0 or 1');

  if (errors.length) {
    // SOS is only trusted when the column count is right, so columns cannot have shifted.
    const readable = parts.length === cfg.fields.length && data.workerId && data.sos === true;
    return { ok: false, errors, sos: readable ? { workerId: data.workerId } : null, originalCsv };
  }
  return { ok: true, data, originalCsv };
}

module.exports = { parseCsv };
