'use strict';
const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin');

async function createAdmin(username, password, role = 'admin') {
  if (!username || password.length < 12 || Buffer.byteLength(password) > 72) {
    throw new Error('A username and a password of 12-72 characters are required');
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await Admin.updateOne({ username }, { passwordHash, role }, { upsert: true });
}

// First start only: create the admin from env. Never overwrites an existing one.
async function seedAdmin(username, password) {
  if (await Admin.exists({})) return;
  if (!username || !password) {
    console.warn('No admin account yet. Set ADMIN_USERNAME and ADMIN_PASSWORD.');
    return;
  }
  await createAdmin(username, password);
  console.log(`Admin "${username}" created. You can now remove ADMIN_PASSWORD.`);
}

module.exports = { createAdmin, seedAdmin };
