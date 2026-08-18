/**
 * agent/tasks/LeaseManager.js — Task lease acquire/renew/expire for worker exclusion.
 *
 * Step 11: Task Lease System.
 *
 * A worker must hold a valid lease to execute a task.
 * This prevents two workers from processing the same task simultaneously.
 *
 * Lease lifecycle:
 *   1. acquireLease()  — atomic findOneAndUpdate; returns false if already leased
 *   2. renewLease()    — extend lease + update heartbeat
 *   3. releaseLease()  — clear worker fields when done
 *   4. detectStale()   — find tasks with expired leases (+ grace period)
 *   5. recoverStale()  — mark WORKER_LOST; recovery logic decides next step
 */

"use strict";

const os       = require("os");
const AgentTask = require("../../models/AgentTask");
const { AgentTaskStateMachine, TASK_STATES } = require("./AgentTaskStateMachine");
const { TASK_EVENT_TYPES } = require("../../models/AgentTaskEvent");
const { env }  = require("../../config/env");
const logger   = require("../../utils/logger");

const WORKER_ID      = `${os.hostname()}-${process.pid}`;
const LEASE_MS       = () => env.AGENT_TASK_LEASE_MS       || 300000;  // 5 min
const HEARTBEAT_MS   = () => env.AGENT_TASK_HEARTBEAT_MS   || 30000;   // 30s
const GRACE_PERIOD_MS= () => env.AGENT_TASK_GRACE_PERIOD_MS || 120000; // 2 min

class LeaseManager {
  /**
   * Attempt to acquire a lease for a task.
   *
   * @param {string} taskId
   * @param {string} [workerId]       — defaults to this process's WORKER_ID
   * @param {number} [leaseDurationMs]
   * @returns {Document|null}  updated task if lease acquired, null if already taken
   */
  static async acquireLease(taskId, workerId = WORKER_ID, leaseDurationMs = LEASE_MS()) {
    const leaseUntil = new Date(Date.now() + leaseDurationMs);
    const now        = new Date();

    // Atomic: only claim if no worker currently holds a valid lease
    const updated = await AgentTask.findOneAndUpdate(
      {
        _id: taskId,
        $or: [
          { worker_lease_until: { $lt: now } },  // Lease expired
          { worker_lease_until: null },           // No lease
          { worker_id:          workerId },       // We already hold it (renewal case)
        ],
      },
      {
        $set: {
          worker_id:          workerId,
          worker_lease_until: leaseUntil,
          heartbeat_at:       now,
        },
      },
      { new: true }
    );

    if (updated) {
      logger.info("[LeaseManager] Lease acquired", { taskId, workerId, leaseUntil });
    }
    return updated;
  }

  /**
   * Renew an existing lease (worker still active).
   * Also updates heartbeat_at.
   */
  static async renewLease(taskId, workerId = WORKER_ID) {
    const leaseUntil = new Date(Date.now() + LEASE_MS());
    const now        = new Date();

    const updated = await AgentTask.findOneAndUpdate(
      { _id: taskId, worker_id: workerId }, // Only the lease holder can renew
      { $set: { worker_lease_until: leaseUntil, heartbeat_at: now } },
      { new: true }
    );

    if (!updated) {
      logger.warn("[LeaseManager] Lease renewal failed — lease lost?", { taskId, workerId });
      return false;
    }
    return true;
  }

  /**
   * Release a lease when worker is done or stopping.
   */
  static async releaseLease(taskId, workerId = WORKER_ID) {
    await AgentTask.updateOne(
      { _id: taskId, worker_id: workerId },
      { $set: { worker_id: null, worker_lease_until: null } }
    );
    logger.info("[LeaseManager] Lease released", { taskId, workerId });
  }

  /**
   * Find tasks with stale leases (expired + grace period elapsed).
   * These are candidates for WORKER_LOST recovery.
   */
  static async detectStale() {
    const cutoff = new Date(Date.now() - GRACE_PERIOD_MS());

    return AgentTask.find({
      status: {
        $in: ["RUNNING", "INITIALIZING", "PLANNING", "VERIFYING", "REPAIRING", "RESUMING"],
      },
      worker_lease_until: { $lt: cutoff },
      worker_id:          { $ne: null },
    }).lean();
  }

  /**
   * Recover stale tasks: mark as WORKER_LOST so recovery logic can handle them.
   * Uses grace period to avoid false positives on slow operations.
   */
  static async recoverStaleTasks() {
    const staleTasks = await LeaseManager.detectStale();
    if (staleTasks.length === 0) return 0;

    let recovered = 0;
    for (const task of staleTasks) {
      logger.warn("[LeaseManager] Stale task detected — marking WORKER_LOST", {
        taskId:    task._id.toString(),
        workerId:  task.worker_id,
        leaseUntil:task.worker_lease_until,
      });

      const ok = await AgentTaskStateMachine.transitionIfValid(
        task._id.toString(),
        task.status,
        TASK_STATES.WORKER_LOST,
        {
          worker_id:          null,
          worker_lease_until: null,
          failure_reason:     `Worker ${task.worker_id} stopped responding (lease expired)`,
        },
        { userId: task.user_id, reason: "lease_stale" }
      );

      if (ok) recovered++;
    }

    if (recovered > 0) {
      logger.warn("[LeaseManager] Recovered stale tasks as WORKER_LOST", { count: recovered });
    }
    return recovered;
  }

  static getWorkerId() { return WORKER_ID; }
}

module.exports = { LeaseManager, WORKER_ID };
