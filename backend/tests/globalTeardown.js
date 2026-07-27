/**
 * tests/globalTeardown.js — Stops MongoDB Memory Server after all tests.
 */

module.exports = async () => {
  if (global.__MONGOD__) {
    await global.__MONGOD__.stop();
  }
};
