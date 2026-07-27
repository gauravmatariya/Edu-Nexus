/**
 * tests/unit/utils/circuitBreaker.test.js
 *
 * Validates the circuit breaker CLOSED → OPEN → HALF_OPEN → CLOSED lifecycle.
 */

const { CircuitBreaker, STATE } = require("../../../utils/circuitBreaker");

function makeBreaker(opts = {}) {
  return new CircuitBreaker("test-service", {
    failureThreshold: 3,
    successThreshold: 2,
    timeout: 100, // 100ms for fast tests
    ...opts,
  });
}

describe("CircuitBreaker — State Machine", () => {
  test("starts in CLOSED state", () => {
    const cb = makeBreaker();
    expect(cb.state).toBe(STATE.CLOSED);
  });

  test("executes function and returns result in CLOSED state", async () => {
    const cb = makeBreaker();
    const result = await cb.execute(async () => "ok");
    expect(result).toBe("ok");
  });

  test("transitions to OPEN after failureThreshold consecutive failures", async () => {
    const cb = makeBreaker({ failureThreshold: 3 });
    const fail = async () => { throw new Error("service down"); };

    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(fail)).rejects.toThrow("service down");
    }
    expect(cb.state).toBe(STATE.OPEN);
  });

  test("OPEN state rejects immediately without calling fn", async () => {
    const cb = makeBreaker({ failureThreshold: 1 });
    await expect(cb.execute(async () => { throw new Error("fail"); })).rejects.toThrow();
    expect(cb.state).toBe(STATE.OPEN);

    const spy = jest.fn(async () => "should not run");
    await expect(cb.execute(spy)).rejects.toMatchObject({ code: "CIRCUIT_OPEN" });
    expect(spy).not.toHaveBeenCalled();
  });

  test("transitions to HALF_OPEN after timeout", async () => {
    const cb = makeBreaker({ failureThreshold: 1, timeout: 50 });
    await expect(cb.execute(async () => { throw new Error("fail"); })).rejects.toThrow();
    expect(cb.state).toBe(STATE.OPEN);

    // Wait for timeout
    await new Promise(r => setTimeout(r, 60));

    // Next call should probe (HALF_OPEN)
    await cb.execute(async () => "probe ok").catch(() => {});
    // After successful probe, move toward CLOSED
    expect([STATE.HALF_OPEN, STATE.CLOSED]).toContain(cb.state);
  });

  test("HALF_OPEN → CLOSED after successThreshold successes", async () => {
    const cb = makeBreaker({ failureThreshold: 1, successThreshold: 2, timeout: 50 });
    await expect(cb.execute(async () => { throw new Error("fail"); })).rejects.toThrow();

    await new Promise(r => setTimeout(r, 60));
    await cb.execute(async () => "probe 1");
    await cb.execute(async () => "probe 2");

    expect(cb.state).toBe(STATE.CLOSED);
  });

  test("HALF_OPEN → OPEN if probe fails", async () => {
    const cb = makeBreaker({ failureThreshold: 1, timeout: 50 });
    await expect(cb.execute(async () => { throw new Error("fail1"); })).rejects.toThrow();

    await new Promise(r => setTimeout(r, 60));
    await expect(cb.execute(async () => { throw new Error("fail2"); })).rejects.toThrow("fail2");

    expect(cb.state).toBe(STATE.OPEN);
  });

  test("4xx client errors do not count as failures", async () => {
    const cb = makeBreaker({ failureThreshold: 2 });
    const clientErr = new Error("not found");
    clientErr.response = { status: 404 };

    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(async () => { throw clientErr; })).rejects.toThrow();
    }
    expect(cb.state).toBe(STATE.CLOSED); // Should not have opened
  });

  test("getStats returns all required fields", () => {
    const cb = makeBreaker();
    const stats = cb.getStats();
    expect(stats).toHaveProperty("name");
    expect(stats).toHaveProperty("state");
    expect(stats).toHaveProperty("failures");
    expect(stats).toHaveProperty("totalCalls");
    expect(stats).toHaveProperty("thresholds");
  });
});
