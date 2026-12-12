'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseCsv } = require('../utils/csvParser');
const cfg = require('../config/csv');

test('parses a valid packet', () => {
  const r = parseCsv('WORKER_01,1250,980,31.5,65,82,36.7,0\r\n');
  assert.ok(r.ok);
  assert.strictEqual(r.data.temperature, 31.5);
  assert.strictEqual(r.data.sos, false);
  assert.strictEqual(r.originalCsv, 'WORKER_01,1250,980,31.5,65,82,36.7,0');
});

test('rejects malformed packets and never defaults to zero', () => {
  for (const bad of [
    '', 'WORKER_01,1,2', 'WORKER_01,,980,31.5,65,82,36.7,0', 'WORKER_01,1250,980,nan,65,82,36.7,0',
    'WORKER_01,1250,980,31.5,165,82,36.7,0', 'WORKER_01,1250,980,31.5,65,82,36.7,2',
  ]) assert.strictEqual(parseCsv(bad).ok, false, bad);
});

test('keeps an SOS readable when a sensor fails, but not when columns shift', () => {
  assert.deepStrictEqual(parseCsv('W1,1,1,nan,65,82,36.7,1').sos, { workerId: 'W1' });
  assert.strictEqual(parseCsv('W1,1,1,65,82,36.7,1').sos, null);
});

test('supports a changed column order and ignored columns', () => {
  const custom = { ...cfg, delimiter: ';', fields: ['sos', 'workerId', 'mq2', 'mq7', 'temperature', 'humidity', 'heartRate', 'humanTemperature', 'ignore'] };
  const r = parseCsv('1;W1;10;20;30;40;50;36;xyz', custom);
  assert.ok(r.ok);
  assert.strictEqual(r.data.sos, true);
  assert.strictEqual(r.data.mq7, 20);
});
