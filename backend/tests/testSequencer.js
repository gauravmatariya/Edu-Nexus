/**
 * tests/testSequencer.js — Ensures unit tests run before integration tests.
 * Integration tests are slower (DB ops) and benefit from fast unit failures first.
 */

const Sequencer = require("@jest/test-sequencer").default;

class TestSequencer extends Sequencer {
  sort(tests) {
    return tests.sort((a, b) => {
      const priority = (path) => {
        if (path.includes("/unit/"))      return 0;
        if (path.includes("/security/")) return 1;
        if (path.includes("/integration/")) return 2;
        return 3;
      };
      return priority(a.path) - priority(b.path);
    });
  }
}

module.exports = TestSequencer;
