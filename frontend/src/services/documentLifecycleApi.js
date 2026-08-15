/**
 * services/documentLifecycleApi.js — Enterprise Document Lifecycle API Client.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Provides typed API calls for all lifecycle endpoints:
 *   - Document metadata CRUD and lifecycle operations
 *   - Version history, diff, and restore
 *   - Export engine (all strategies)
 *   - Archival management
 *   - Integrity verification
 *   - Governance policies
 *   - Audit trail
 */
import api from "./api";

// ── Document Lifecycle ────────────────────────────────────────────────────────

export const documentLifecycleApi = {
  // List all documents for the institute
  list: (params = {}) =>
    api.get("/api/documents", { params }),

  // Upload a new document
  upload: (formData) =>
    api.post("/api/documents/upload", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    }),

  // Get full institutional metadata
  getMetadata: (documentId) =>
    api.get(`/api/documents/${documentId}/metadata`),

  // Update institutional metadata
  updateMetadata: (documentId, data) =>
    api.patch(`/api/documents/${documentId}/metadata`, data),

  // Get paginated revision history
  getHistory: (documentId, params = {}) =>
    api.get(`/api/documents/${documentId}/history`, { params }),

  // Field-level diff between two versions
  getDiff: (documentId, versionA, versionB) =>
    api.get(`/api/documents/${documentId}/diff`, {
      params: { versionA, versionB },
    }),

  // Restore to a previous version
  restoreVersion: (documentId, version) =>
    api.post(`/api/documents/${documentId}/restore/${version}`),

  // Archive a document
  archive: (documentId, reason) =>
    api.post(`/api/documents/${documentId}/archive`, { reason }),

  // On-demand integrity verification
  verifyIntegrity: (documentId) =>
    api.post(`/api/documents/${documentId}/verify-integrity`),

  // Get export history for a document
  getExportHistory: (documentId) =>
    api.get(`/api/documents/${documentId}/export-history`),

  // Validate document name against governance policy
  validateName: (name, category) =>
    api.get(`/api/documents/governance/validate-name`, { params: { name, category } }),
};

// ── Export Engine ─────────────────────────────────────────────────────────────

export const exportApi = {
  // Request an export (streams file — use window.fetch for blob download)
  request: async (data) => {
    const token = localStorage.getItem("auth_token");
    const resp = await fetch(`${process.env.REACT_APP_API_URL || ""}/api/exports/request`, {
      method:  "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization:  `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ error: "Export failed" }));
      throw new Error(err.error || "Export failed");
    }

    const blob = await resp.blob();
    const contentDisposition = resp.headers.get("Content-Disposition") || "";
    const exportId    = resp.headers.get("X-Export-Id") || "";
    const strategy    = resp.headers.get("X-Export-Strategy") || "";
    const checksum    = resp.headers.get("X-Checksum-SHA256") || "";

    // Extract filename from Content-Disposition
    const match = contentDisposition.match(/filename="?([^"]+)"?/);
    const fileName = match ? decodeURIComponent(match[1]) : `EduNexus_Export.xlsx`;

    return { blob, fileName, exportId, strategy, checksum };
  },

  // Trigger file download in browser
  download: async (data) => {
    const { blob, fileName } = await exportApi.request(data);
    const url = URL.createObjectURL(blob);
    const a   = document.createElement("a");
    a.href     = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return { fileName };
  },

  // List exports
  list: (params = {}) =>
    api.get("/api/exports", { params }),

  // Get single export record
  get: (exportId) =>
    api.get(`/api/exports/${exportId}`),

  // Get validation report for an export
  getValidationReport: (exportId) =>
    api.get(`/api/exports/${exportId}/validation-report`),

  // Cancel a pending export
  cancel: (exportId) =>
    api.delete(`/api/exports/${exportId}`),
};

// ── Archival ──────────────────────────────────────────────────────────────────

export const archivalApi = {
  // List archived documents
  listArchived: (params = {}) =>
    api.get("/api/archival", { params }),

  // List archival packages
  listPackages: (params = {}) =>
    api.get("/api/archival/packages", { params }),

  // Get package manifest
  getPackage: (packageId) =>
    api.get(`/api/archival/packages/${packageId}`),

  // Get retention report
  getRetentionReport: () =>
    api.get("/api/archival/retention-report"),

  // Manually initiate archival
  initiate: (documentId, data = {}) =>
    api.post(`/api/archival/${documentId}/initiate`, data),

  // Restore from archive
  restore: (packageId) =>
    api.post(`/api/archival/packages/${packageId}/restore`),

  // Schedule future archival
  schedule: (documentId, archivalDate) =>
    api.post(`/api/archival/${documentId}/schedule`, { archivalDate }),

  // Manually trigger retention evaluation (super_admin only)
  evaluateRetention: (instituteId) =>
    api.post("/api/archival/evaluate-retention", { instituteId }),
};

// ── Integrity ─────────────────────────────────────────────────────────────────

export const integrityApi = {
  // On-demand document verification
  verifyDocument: (documentId) =>
    api.post(`/api/integrity/verify-document/${documentId}`),

  // List integrity reports
  listReports: (params = {}) =>
    api.get("/api/integrity/reports", { params }),

  // Get single report
  getReport: (reportId) =>
    api.get(`/api/integrity/reports/${reportId}`),

  // Trigger background batch verification
  batchVerify: () =>
    api.post("/api/integrity/batch-verify"),

  // Verify audit log chain
  verifyAuditChain: (params = {}) =>
    api.get("/api/integrity/audit-chain/verify", { params }),

  // Export audit trail as JSON
  exportAuditTrail: (params = {}) =>
    api.get("/api/integrity/audit-trail/export", { params }),
};

// ── Convenience exports ───────────────────────────────────────────────────────

export default {
  document:  documentLifecycleApi,
  export:    exportApi,
  archival:  archivalApi,
  integrity: integrityApi,
};
