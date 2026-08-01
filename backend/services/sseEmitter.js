/**
 * services/sseEmitter.js — In-process EventEmitter for Server-Sent Events.
 *
 * All backend services emit events here.
 * The SSE route subscribes and forwards to connected clients.
 *
 * This is a singleton — imported by both recordLifecycle and the SSE route.
 */

const EventEmitter = require("events");

const sseEmitter = new EventEmitter();
sseEmitter.setMaxListeners(500); // Support up to 500 concurrent SSE connections

module.exports = sseEmitter;
