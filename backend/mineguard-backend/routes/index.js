'use strict';
const express = require('express');
const mongoose = require('mongoose');
const deviceAuth = require('../middleware/deviceAuth');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { iotLimiter, apiLimiter, loginLimiter } = require('../middleware/rateLimit');
const iot = require('../controllers/iotController');
const auth = require('../controllers/authController');
const sensors = require('../controllers/sensorController');
const alerts = require('../controllers/alertController');
const devices = require('../controllers/deviceController');
const workers = require('../controllers/workerController');
const analytics = require('../controllers/analyticsController');

const router = express.Router();

router.get('/health', (req, res) => {
  const up = mongoose.connection.readyState === 1;
  res.status(up ? 200 : 503).json({
    success: up,
    status: up ? 'ok' : 'degraded',
    database: up ? 'connected' : 'disconnected',
    uptimeSeconds: Math.round(process.uptime()),
    time: new Date().toISOString(),
  });
});

// Gateway (device token, not JWT)
router.post('/iot/data', iotLimiter, deviceAuth,
  express.text({ type: ['text/csv', 'text/plain'], limit: '1kb' }), iot.receive);

router.post('/auth/login', loginLimiter, auth.login);

// Dashboard (JWT)
router.use(apiLimiter, requireAuth);
router.get('/sensors/latest', sensors.latest);
router.get('/sensors/history', sensors.history);
router.get('/sensors/worker/:workerId', sensors.byWorker);
router.get('/alerts', alerts.list);
router.post('/alerts/:id/acknowledge', requireAdmin, alerts.acknowledge);
router.get('/devices', devices.list);
router.get('/workers', workers.list);
router.patch('/workers/:workerId', requireAdmin, workers.rename);
router.get('/analytics/summary', analytics.summary);

module.exports = router;
