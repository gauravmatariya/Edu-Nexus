/**
 * services/notificationService.js — Workflow notification helper.
 *
 * Creates notifications at key workflow checkpoints:
 *   - Auto-fill complete
 *   - Missing data detected
 *   - Export ready
 *   - Template updated
 *   - Knowledge updated
 *   - Module generated
 *
 * All writes are fire-and-forget to avoid blocking the main workflow.
 */

const Notification = require("../models/Notification");
const cache = require("../config/cache");

/**
 * Send a notification to a specific user.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {string} params.instituteId
 * @param {string} params.type          — Notification type enum value
 * @param {string} params.title
 * @param {string} params.message
 * @param {string} [params.moduleId]
 * @param {string} [params.assignmentId]
 * @returns {Promise<void>}
 */
async function notify({ userId, instituteId, type, title, message, moduleId, assignmentId }) {
  try {
    await Notification.create({
      userId,
      instituteName: instituteId || "",
      type,
      title:        title || "",
      message,
      moduleId:     moduleId || "",
      assignmentId: assignmentId || "",
      read:         false,
    });
    // Invalidate notification cache for this user
    cache.invalidatePrefix(`notifs_${userId}`);
  } catch (err) {
    console.error("[NotificationService] Failed to send notification:", err.message);
  }
}

/**
 * Fire-and-forget variant.
 */
function notifyAsync(params) {
  notify(params).catch(() => {});
}

// ── Convenience functions for common workflow events ─────────────────────

function notifyAutoFillComplete(userId, instituteId, moduleName, filled, total) {
  notifyAsync({
    userId,
    instituteId,
    type: "auto_fill_complete",
    title: "Auto Fill Complete",
    message: `AI auto-filled ${filled}/${total} fields for "${moduleName}".`,
  });
}

function notifyMissingData(userId, instituteId, moduleName, missingCount) {
  notifyAsync({
    userId,
    instituteId,
    type: "missing_data",
    title: "Missing Data Detected",
    message: `${missingCount} field${missingCount !== 1 ? "s" : ""} could not be auto-filled for "${moduleName}". Please review.`,
  });
}

function notifyExportReady(userId, instituteId, moduleName) {
  notifyAsync({
    userId,
    instituteId,
    type: "export_ready",
    title: "Export Ready",
    message: `Your export for "${moduleName}" is ready for download.`,
  });
}

function notifyTemplateUpdated(userId, instituteId, moduleName) {
  notifyAsync({
    userId,
    instituteId,
    type: "template_updated",
    title: "Template Updated",
    message: `Template for "${moduleName}" has been updated.`,
  });
}

function notifyKnowledgeUpdated(userId, instituteId, learnedCount) {
  notifyAsync({
    userId,
    instituteId,
    type: "knowledge_updated",
    title: "Knowledge Base Updated",
    message: `${learnedCount} new value${learnedCount !== 1 ? "s" : ""} added to your Knowledge Base.`,
  });
}

function notifyModuleGenerated(userId, instituteId, moduleName) {
  notifyAsync({
    userId,
    instituteId,
    type: "module_generated",
    title: "Module Generated",
    message: `New module "${moduleName}" has been generated from your template.`,
  });
}

// ── Step 11: Agent Task notification helpers ─────────────────────────────────────────────────

/**
 * Notify user that a background task completed.
 * @param {string} userId
 * @param {string} instituteId
 * @param {string} goal       — task goal description
 * @param {string} summary    — result summary (server-generated, not LLM raw output)
 */
async function notifyTaskCompleted(userId, instituteId, goal, summary) {
  return notify({
    userId,
    instituteId,
    type:    "agent_task_completed",
    title:   "Background Task Complete",
    message: summary || `Your background task "${goal.slice(0, 80)}" completed successfully.`,
  });
}

/**
 * Notify user that a background task failed.
 */
async function notifyTaskFailed(userId, instituteId, goal, successCount, failureReason) {
  const prefix = successCount > 0 ? `Partially completed (${successCount} succeeded). ` : "";
  return notify({
    userId,
    instituteId,
    type:    "agent_task_failed",
    title:   "Background Task Failed",
    message: `${prefix}Task "${goal.slice(0, 80)}" failed: ${(failureReason || "Unknown error").slice(0, 200)}`,
  });
}

/**
 * Notify user that a task is waiting for their input.
 */
async function notifyTaskWaitingInput(userId, instituteId, taskId, question) {
  return notify({
    userId,
    instituteId,
    type:    "agent_task_waiting_input",
    title:   "Task Needs Your Input",
    message: `Your background task needs input: "${(question || "").slice(0, 150)}" — task ID: ${taskId}`,
  });
}

/**
 * Notify user that a task is waiting for their confirmation.
 */
async function notifyTaskWaitingConfirmation(userId, instituteId, taskId) {
  return notify({
    userId,
    instituteId,
    type:    "agent_task_waiting_confirmation",
    title:   "Task Needs Confirmation",
    message: `A background task is waiting for your confirmation before it can continue — task ID: ${taskId}`,
  });
}

module.exports = {
  notify,
  notifyAsync,
  notifyAutoFillComplete,
  notifyMissingData,
  notifyExportReady,
  notifyTemplateUpdated,
  notifyKnowledgeUpdated,
  notifyModuleGenerated,
  // Step 11
  notifyTaskCompleted,
  notifyTaskFailed,
  notifyTaskWaitingInput,
  notifyTaskWaitingConfirmation,
};
