/**
 * jest.config.js — Backend test configuration for EduNexus.
 *
 * Test environments:
 *  unit/         — pure Node.js (no network/DB)
 *  integration/  — MongoDB Memory Server (real Mongoose)
 *  security/     — Express app + Supertest
 */

module.exports = {
  testEnvironment: "node",
  rootDir: ".",
  testMatch: [
    "<rootDir>/tests/**/*.test.js",
  ],
  setupFiles: ["<rootDir>/tests/setup.js"],
  globalSetup:    "<rootDir>/tests/globalSetup.js",
  globalTeardown: "<rootDir>/tests/globalTeardown.js",
  testTimeout: 30000,
  verbose: true,
  forceExit: true,
  detectOpenHandles: true,
  coverageDirectory: "coverage",
  collectCoverageFrom: [
    "routes/**/*.js",
    "services/**/*.js",
    "middleware/**/*.js",
    "models/**/*.js",
    "utils/**/*.js",
    "config/env.js",
    "config/metrics.js",
    "!**/node_modules/**",
    "!**/tests/**",
    "!**/scripts/**",
  ],
  coverageThreshold: {
    global: {
      statements: 50,
      branches:   40,
      functions:  50,
      lines:      50,
    },
  },
  coverageReporters: ["text", "lcov", "html"],
  moduleNameMapper: {
    "^(\\.+)/config/env$": "<rootDir>/tests/__mocks__/env.mock.js",
  },
};
