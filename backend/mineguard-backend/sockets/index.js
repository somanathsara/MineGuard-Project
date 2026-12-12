'use strict';
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

let io = null;

function initSockets(server) {
  io = new Server(server, { cors: { origin: env.corsOrigins, methods: ['GET', 'POST'] } });

  io.use((socket, next) => {
    try {
      socket.data.user = jwt.verify(socket.handshake.auth?.token || '', env.jwtSecret, { algorithms: ['HS256'] });
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    // Drop the socket when its token expires.
    const ms = socket.data.user.exp * 1000 - Date.now();
    const timer = setTimeout(() => socket.disconnect(true), Math.min(ms, 2 ** 31 - 1));
    socket.on('disconnect', () => clearTimeout(timer));
  });

  return io;
}

const emit = (event, payload) => { if (io) io.emit(event, payload); };

module.exports = { initSockets, emit };
