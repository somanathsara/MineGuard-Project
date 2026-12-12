'use strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

// Compared against when the user does not exist, so response time does not reveal usernames.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

exports.login = async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password || password.length > 72) {
    throw new ApiError(400, 'username and password are required');
  }
  const admin = await Admin.findOne({ username }).lean();
  const ok = await bcrypt.compare(password, admin?.passwordHash || DUMMY_HASH);
  if (!admin || !ok) throw new ApiError(401, 'Invalid credentials');

  const user = { username: admin.username, role: admin.role };
  const token = jwt.sign(user, env.jwtSecret, { algorithm: 'HS256', expiresIn: env.jwtExpiresIn });
  res.json({ success: true, token, user });
};
