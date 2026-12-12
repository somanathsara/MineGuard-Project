'use strict';
// Change CSV_FIELDS / CSV_DELIMITER if the ESP32 packet format changes.
// Use the name "ignore" for a column the backend should skip.
//
// The limits below are PLAUSIBILITY limits (what the hardware can physically
// report), used to reject corrupted packets. They are NOT safety limits.

const DEFAULT_FIELDS = 'workerId,mq2,mq7,temperature,humidity,heartRate,humanTemperature,sos';
const REQUIRED = DEFAULT_FIELDS.split(',');

function range(name, min, max) {
  return {
    min: Number(process.env[`RANGE_${name}_MIN`] || min),
    max: Number(process.env[`RANGE_${name}_MAX`] || max),
  };
}

const fields = (process.env.CSV_FIELDS || DEFAULT_FIELDS).split(',').map((s) => s.trim());
const delimiter = process.env.CSV_DELIMITER || ',';

const missing = REQUIRED.filter((f) => !fields.includes(f));
if (missing.length) throw new Error(`CSV_FIELDS is missing: ${missing.join(', ')}`);
for (const f of fields) {
  if (f !== 'ignore' && !REQUIRED.includes(f)) throw new Error(`CSV_FIELDS has an unknown field: ${f}`);
  if (f !== 'ignore' && fields.indexOf(f) !== fields.lastIndexOf(f)) throw new Error(`CSV_FIELDS repeats: ${f}`);
}

module.exports = {
  fields,
  delimiter,
  maxLength: 256,
  ranges: {
    mq2: range('MQ2', 0, 4095), // ESP32 12-bit ADC
    mq7: range('MQ7', 0, 4095),
    temperature: range('TEMPERATURE', -40, 80), // DHT22 datasheet
    humidity: range('HUMIDITY', 0, 100),
    heartRate: range('HEART_RATE', 0, 250),
    humanTemperature: range('HUMAN_TEMPERATURE', -70, 380), // MLX90614 object range
  },
};
