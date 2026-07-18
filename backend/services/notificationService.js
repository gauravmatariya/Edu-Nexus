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

module.exports = {
  notify,
  notifyAsync,
  notifyAutoFillComplete,
  notifyMissingData,
  notifyExportReady,
  notifyTemplateUpdated,
  notifyKnowledgeUpdated,
  notifyModuleGenerated,
};
