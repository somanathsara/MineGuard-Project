'use strict';
// NO DEFAULT SAFETY LIMITS ARE SHIPPED, ON PURPOSE.
// Gas and medical limits must come from calibration of YOUR sensors and the
// safety standard that applies to your mine. A blank variable = not evaluated.

const METRICS = [
  { key: 'mq2', type: 'MQ2_GAS', label: 'MQ-2 gas', env: 'MQ2', low: false },
  { key: 'mq7', type: 'MQ7_CO', label: 'MQ-7 carbon monoxide', env: 'MQ7', low: false },
  { key: 'temperature', type: 'TEMPERATURE', label: 'Environmental temperature', env: 'TEMPERATURE', low: true },
  { key: 'heartRate', type: 'HEART_RATE', label: 'Heart rate', env: 'HEART_RATE', low: true },
  { key: 'humanTemperature', type: 'HUMAN_TEMPERATURE', label: 'Human temperature', env: 'HUMAN_TEMPERATURE', low: true },
];

function read(name) {
  const raw = (process.env[name] || '').trim();
  if (raw === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number`);
  return value;
}

const metrics = METRICS.map((m) => {
  const limits = {
    warningHigh: read(`${m.env}_WARNING`),
    dangerHigh: read(`${m.env}_DANGER`),
    warningLow: m.low ? read(`${m.env}_WARNING_LOW`) : null,
    dangerLow: m.low ? read(`${m.env}_DANGER_LOW`) : null,
  };
  const { warningHigh, dangerHigh, warningLow, dangerLow } = limits;
  if (warningHigh !== null && dangerHigh !== null && warningHigh > dangerHigh) {
    throw new Error(`${m.env}_WARNING must not exceed ${m.env}_DANGER`);
  }
  if (warningLow !== null && dangerLow !== null && warningLow < dangerLow) {
    throw new Error(`${m.env}_WARNING_LOW must not be below ${m.env}_DANGER_LOW`);
  }
  return { ...m, ...limits, configured: Object.values(limits).some((v) => v !== null) };
});

if (metrics.some((m) => m.configured) && process.env.THRESHOLDS_VALIDATED !== 'true') {
  throw new Error(
    'Safety thresholds are set but THRESHOLDS_VALIDATED is not "true". ' +
    'Confirm they come from sensor calibration and the applicable safety standard.'
  );
}

module.exports = { metrics };
