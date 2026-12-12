'use strict';
const mongoose = require('mongoose');
const env = require('./env');

async function connectDB() {
  mongoose.connection.on('disconnected', () => console.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => console.log('MongoDB reconnected'));
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  console.log('MongoDB connected'); // never log the URI: it contains the password
}

module.exports = connectDB;
