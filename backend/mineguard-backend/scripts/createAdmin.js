'use strict';
// Creates an account or resets its password, from ADMIN_USERNAME / ADMIN_PASSWORD.
// Usage: npm run create-admin [-- viewer]
const mongoose = require('mongoose');
const env = require('../config/env');
const connectDB = require('../config/db');
const { createAdmin } = require('../services/adminService');

(async () => {
  await connectDB();
  await createAdmin(env.adminUsername, env.adminPassword, process.argv[2] === 'viewer' ? 'viewer' : 'admin');
  console.log(`Account "${env.adminUsername}" saved.`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
