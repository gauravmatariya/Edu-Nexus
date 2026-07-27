/**
 * tests/setup.js — Global test setup run before every test file.
 *
 * - Mocks environment to prevent real env.js from requiring actual variables
 * - Silences expected console noise during tests
 */

// Silence logger in tests to keep output clean
jest.mock("../utils/logger", () => ({
  info:    jest.fn(),
  warn:    jest.fn(),
  error:   jest.fn(),
  debug:   jest.fn(),
  logSlowRequest: jest.fn(),
  logSlowQuery:   jest.fn(),
}));

// Prevent real cron jobs from starting
jest.mock("node-cron", () => ({
  schedule: jest.fn(() => ({ destroy: jest.fn() })),
  validate: jest.fn(() => true),
}));

// Prevent real metrics intervals from staying open
jest.mock("../config/metrics", () => ({
  inc:            jest.fn(),
  gauge:          jest.fn(),
  recordDuration: jest.fn(),
  snapshot:       jest.fn(() => ({ counters: {}, gauges: {}, latency_ms: {} })),
  reset:          jest.fn(),
}));
