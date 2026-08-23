/**
 * api.js — unified data layer for the Academic Data Portal.
 *
 * ALL operations go through the Node.js backend.
 */

import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_API_URL;

const backendApi = axios.create({ baseURL: BACKEND_URL });

// Attach JWT token from localStorage and prevent response caching
backendApi.interceptors.request.use((config) => {
  const token = localStorage.getItem("auth_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // Allow standard browser caching for better performance
  return config;
});

// ── User Data API (New Isolated Storage) ──────────────────────────────────
// NOTE: userId is NOT sent in the body — the backend reads it from the JWT token.
export const saveUserData = (userId, moduleId, moduleName, data, recordId = null, autosave = false) =>
  backendApi.post("/save-data", { userId, moduleId, moduleName, data, recordId, autosave }).then((r) => r.data);

export const submitRecord = (recordId) =>
  backendApi.post("/submit", { recordId }).then((r) => r.data);

export const approveRecord = (recordId) =>
  backendApi.post("/approve", { recordId }).then((r) => r.data);

export const rejectRecord = (recordId, comments) =>
  backendApi.post("/reject", { recordId, comments }).then((r) => r.data);

export const getAuditTrail = (recordId) =>
  backendApi.get(`/audit/${recordId}`).then((r) => r.data);

export const fetchUserData = (userId) =>
  backendApi.get(`/data/${userId}`).then((r) => r.data);

export const clearUserData = (userId, moduleName) =>
  backendApi.delete(`/data/${encodeURIComponent(moduleName)}`).then((r) => r.data);

// ── Legacy interceptor logic ─────────────────────────────────────────────
backendApi.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      console.warn("Session expired or invalid token. Automatically logging out.");
      localStorage.removeItem("auth_token");
      localStorage.removeItem("auth_userId");
      localStorage.removeItem("auth_name");
      localStorage.removeItem("auth_email");
      window.dispatchEvent(new Event('auth_changed'));
    }
    return Promise.reject(error);
  }
);

export const submitBulkActivity = (fileName, parsedData) =>
  backendApi.post("/activity/bulk", { fileName, parsedData }).then((r) => r.data);

export const updateActivity = (fileName, section, index, values) =>
  backendApi.put(`/activity/${encodeURIComponent(fileName)}/${encodeURIComponent(section)}/${index}`, { values }).then((r) => r.data);

export const deleteActivity = (fileName, section, index) =>
  backendApi.delete(`/activity/${encodeURIComponent(fileName)}/${encodeURIComponent(section)}/${index}`).then((r) => r.data);

// ── Central DB Records (New System) — Phase 4 ─────────────────────────────
// Paginated records with filters and status facets
export const fetchRecords = (params = {}) => {
  const query = new URLSearchParams();
  if (params.moduleId)  query.set("moduleId",  params.moduleId);
  if (params.status)    query.set("status",    params.status);
  if (params.search)    query.set("search",    params.search);
  if (params.dateFrom)  query.set("dateFrom",  params.dateFrom);
  if (params.dateTo)    query.set("dateTo",    params.dateTo);
  if (params.page)      query.set("page",      params.page);
  if (params.limit)     query.set("limit",     params.limit);
  if (params.sortBy)    query.set("sortBy",    params.sortBy);
  if (params.sortDir)   query.set("sortDir",   params.sortDir);
  if (params.fresh)     query.set("fresh",     "1");
  const qs = query.toString();
  return backendApi.get(`/api/records${qs ? `?${qs}` : ""}`).then((r) => r.data);
};
export const fetchRecordsPaginated = fetchRecords;

// Real-time validation (no state change)
export const validateRecord = (recordId, formValues = null) => {
  const body = formValues ? { formValues } : {};
  return backendApi.put(`/api/records/${recordId}/validate`, body).then((r) => r.data);
};

// Resubmit a rejected record
export const resubmitRecord = (recordId, comments = "") =>
  backendApi.post(`/api/records/${recordId}/resubmit`, { comments }).then((r) => r.data);

// Publish an approved record to institutional repository
export const publishRecord = (recordId, comments = "") =>
  backendApi.post(`/api/records/${recordId}/publish`, { comments }).then((r) => r.data);

// Archive a record
export const archiveRecord = (recordId, comments = "") =>
  backendApi.post(`/api/records/${recordId}/archive`, { comments }).then((r) => r.data);

// Fetch revision history for a single record
export const fetchRecordHistory = (recordId) =>
  backendApi.get(`/api/records/${recordId}/history`).then((r) => r.data);

// Save form data via the clean formData route (POST /save-data)
export const saveFormData = (userId, moduleId, moduleName, data, recordId = null) =>
  backendApi.post("/save-data", { userId, moduleId, moduleName, data, recordId }).then((r) => r.data);

// Delete a specific activityrecord by its MongoDB _id
export const deleteActivityRecord = (id) =>
  backendApi.delete(`/data/${id}`).then((r) => r.data);

export const fetchDataByModule = (moduleName) =>
  backendApi.get(`/data?moduleName=${encodeURIComponent(moduleName)}`).then((r) => r.data);

export const createRecord = (data) =>
  backendApi.post("/api/records", data).then((r) => r.data);

export const updateRecord = (id, data) =>
  backendApi.put(`/api/records/${id}`, data).then((r) => r.data);

export const deleteRecord = (id) =>
  backendApi.delete(`/api/records/${id}`).then((r) => r.data);

// ── Module Lifecycle (Phase 4) ────────────────────────────────────────────
export const updateModuleLifecycle = (moduleMongoId, status, reason = "") =>
  backendApi.put(`/api/modules/${moduleMongoId}/lifecycle`, { status, reason }).then((r) => r.data);

export const fetchModuleLifecycleHistory = (moduleMongoId) =>
  backendApi.get(`/api/modules/${moduleMongoId}/lifecycle-history`).then((r) => r.data);

// ── Excel Import / Export ─────────────────────────────────────────────────

export const importExcel = (file) => {
  const fd = new FormData();
  fd.append("excelFile", file);
  return backendApi
    .post("/import/excel", fd, { headers: { "Content-Type": "multipart/form-data" } })
    .then((r) => r.data);
};

export const exportActivities = (fileName) => {
  const token = localStorage.getItem("auth_token") || "";
  const url = `${BACKEND_URL}/export/activities?fileName=${encodeURIComponent(fileName)}&token=${token}`;
  window.open(url, "_blank");
};

// ── Google Drive ──────────────────────────────────────────────────────────

export const checkDriveStatus = () =>
  backendApi.get("/auth/google/status").then((r) => r.data);

export const checkGoogleStatus = (userId) =>
  backendApi.get(`/google-status/${userId}`).then((r) => r.data);

export const getDriveUserProfile = () =>
  backendApi.get("/auth/user").then((r) => r.data);

export const disconnectGoogleDrive = () =>
  backendApi.delete("/auth/google/disconnect").then((r) => r.data);

// ── User Management ─────────────────────────────────────────────────────

export const changeModuleTemplate = (moduleId, fileData) => backendApi.post(`/api/ai/change-template/${moduleId}`, fileData, { headers: { "Content-Type": "multipart/form-data" } }).then(res => res.data);

export const exportModuleTemplate = (moduleId, formData, format = "original") =>
  backendApi.post(`/api/modules/${moduleId}/export-template`, { formData, format }, { responseType: "blob" });

/**
 * exportSavedTemplate — Strict 1:1 template export for AI-imported modules.
 *
 * Calls POST /api/modules/:moduleId/export-saved-template which:
 *   1. Loads the stored ModuleTemplate binary from the database
 *   2. Fetches all ActivityRecords for this module
 *   3. Injects values via xlsx-populate (zero style mutation)
 *   4. Returns the filled .xlsx as a blob
 *
 * Use this when module.hasTemplate === true (bypasses the upload modal).
 *
 * @param {string} moduleId  — The module's moduleId string (NOT MongoDB _id)
 * @returns {Promise}        — Axios response with data as Blob
 */
export const exportSavedTemplate = (moduleId) =>
  backendApi.post(
    `/api/modules/${moduleId}/export-saved-template`,
    {},
    { responseType: "blob" }
  );
export const fetchUsers = (page = 1, limit = 50) =>
  backendApi.get("/api/users", { params: { page, limit } }).then((r) => r.data);

export const fetchFaculty = () =>
  backendApi.get("/api/users/faculty").then((r) => r.data);

export const fetchFacultyDepartments = () =>
  backendApi.get("/api/users/faculty/departments").then((r) => r.data);

export const fetchFacultyByDepartment = (department) =>
  backendApi.get("/api/users/faculty", { params: { department } }).then((r) => r.data);

export const fetchStudents = (status) =>
  backendApi.get("/api/users/students", { params: { status } }).then((r) => r.data);

export const createUser = (userData) =>
  backendApi.post("/api/users", userData).then((r) => r.data);

export const deleteUser = (id) =>
  backendApi.delete(`/api/users/${id}`).then((r) => r.data);

export const updateUserRole = (id, role) =>
  backendApi.patch(`/api/users/${id}/role`, { role }).then((r) => r.data);

// ── Profile (Self-Service) ──────────────────────────────────────────────

export const fetchMyProfile = () =>
  backendApi.get("/api/users/me").then((r) => r.data);

export const updateMyProfile = (data) =>
  backendApi.put("/api/users/me", data).then((r) => r.data);

export const changeMyPassword = (oldPassword, newPassword) =>
  backendApi.put("/api/users/me/password", { oldPassword, newPassword }).then((r) => r.data);

export const deactivateMyAccount = () =>
  backendApi.put("/api/users/me/deactivate").then((r) => r.data);

// ── Modules ─────────────────────────────────────────────────────────────

export const fetchModules = () =>
  backendApi.get("/api/modules").then((r) => r.data);

export const createModule = (data) =>
  backendApi.post("/api/modules", data).then((r) => r.data);

export const updateModule = (id, data) => backendApi.put(`/api/modules/${id}`, data).then((r) => r.data);
export const deleteModule = (id) => backendApi.delete(`/api/modules/${id}`).then((r) => r.data);
export const updateModuleRoleAccess = (id, role_access) => backendApi.put(`/api/modules/${id}/role-access`, { role_access }).then((r) => r.data);
export const duplicateModule = (id) => backendApi.post(`/api/modules/${id}/duplicate`).then((r) => r.data);

export const sendAllModules = () =>
  backendApi.post(`/api/modules/send-all`).then((r) => r.data);

export const resetAllModules = () =>
  backendApi.post(`/api/modules/reset-all`).then((r) => r.data);

// ── Excel Report Export ─────────────────────────────────────────────────

export const exportFacultyReport = async () => {
  const response = await backendApi.get("/api/export/report", {
    responseType: "blob",
  });
  // Trigger browser download
  const blob = new Blob([response.data], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  a.href = url;
  a.download = `Faculty_Report_${dateStr}.xlsx`;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  a.remove();
};

// ── AI Manager & Document Lifecycle ─────────────────────────────────────────

export const uploadDocument = (file) => {
  const fd = new FormData();
  fd.append("document", file);
  return backendApi
    .post("/api/documents/upload", fd, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 60000,
    })
    .then((r) => r.data);
};

export const analyzeDocumentById = (documentId) => {
  return backendApi
    .post(`/api/documents/${documentId}/analyze`, {}, {
      timeout: 180000, // 3 min timeout for multi-pass AI analysis
    })
    .then((r) => r.data);
};

export const generateModulesBatch = (documentId, modules, bundleName, crossModuleRelationships = [], duplicateActions = {}) => {
  return backendApi
    .post(`/api/documents/${documentId}/generate-modules`, {
      modules,
      bundleName,
      crossModuleRelationships,
      duplicateActions,
    })
    .then((r) => r.data);
};

/**
 * Fetch document history for the current institution.
 * Used by AI Manager idle view to show previously analyzed documents.
 * @param {number} [limit=20] - Maximum number of documents to return.
 * @param {string} [status] - Optional status filter (e.g. "MODULES_GENERATED").
 */
export const fetchDocuments = (limit = 20, status) => {
  const params = { limit };
  if (status) params.status = status;
  return backendApi.get("/api/documents", { params }).then((r) => r.data);
};

/**
 * Poll the lifecycle status of a specific document.
 * Useful for showing processing state without reloading the whole list.
 * @param {string} documentId - The document's unique ID (e.g. "DOC-ABC123").
 */
export const fetchDocumentStatus = (documentId) =>
  backendApi.get(`/api/documents/${documentId}/status`).then((r) => r.data);

/**
 * @deprecated Use uploadDocument() + analyzeDocumentById() instead.
 * This chained helper bypasses the 3-step lifecycle and should not be used
 * for new code. It is kept only for backward compatibility.
 */
export const analyzeDocumentAI = (file) => {
  return uploadDocument(file).then((doc) => analyzeDocumentById(doc.documentId));
};

// ── Bundles API ─────────────────────────────────────────────────────────────

export const fetchBundles = () =>
  backendApi.get("/api/bundles").then((r) => r.data);

export const createBundle = (bundleData) =>
  backendApi.post("/api/bundles", bundleData).then((r) => r.data);

export const updateBundle = (bundleId, bundleData) =>
  backendApi.put(`/api/bundles/${bundleId}`, bundleData).then((r) => r.data);

export const deleteBundle = (bundleId) =>
  backendApi.delete(`/api/bundles/${bundleId}`).then((r) => r.data);

// ── Recycle Bin API ──────────────────────────────────────────────────────────

/** List all soft-deleted collections in the Recycle Bin for the institute. */
export const fetchBin = () =>
  backendApi.get("/api/bundles/bin").then((r) => r.data);

/** Restore a soft-deleted collection from the Recycle Bin. */
export const restoreFromBin = (binId) =>
  backendApi.post(`/api/bundles/bin/${binId}/restore`).then((r) => r.data);

/**
 * Permanently purge a collection from the Recycle Bin.
 * @param {string} binId
 * @param {boolean} [deleteRecords=false] - also delete associated ActivityRecords
 */
export const permanentlyDeleteFromBin = (binId, deleteRecords = false) =>
  backendApi
    .delete(`/api/bundles/bin/${binId}?deleteRecords=${deleteRecords}`)
    .then((r) => r.data);

/** Fetch individual forms (modules) inside a soft-deleted bin entry. */
export const fetchBinModules = (binId) =>
  backendApi.get(`/api/bundles/bin/${binId}/modules`).then((r) => r.data);

/**
 * Restore a single form from a bin entry back into the active collection.
 * @param {string} binId - The bin entry ID
 * @param {string} moduleId - The moduleId of the form to restore
 */
export const restoreSingleModuleFromBin = (binId, moduleId) =>
  backendApi.post(`/api/bundles/bin/${binId}/modules/${moduleId}/restore`).then((r) => r.data);


export const checkAIStatus = () =>
  backendApi.get("/api/ai/status").then((r) => r.data);

export const testAIConnection = () =>
  backendApi.get("/api/ai/test").then((r) => r.data);

// ── AI Excel Manager — Imported Files ──────────────────────────────────────

export const uploadImportedFile = (file) => {
  const fd = new FormData();
  fd.append("file", file);
  return backendApi
    .post("/api/imported-files/upload", fd, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 120000, // 2 min timeout for large files
    })
    .then((r) => r.data);
};

export const fetchImportedFiles = (page = 1, limit = 20) =>
  backendApi.get("/api/imported-files", { params: { page, limit } }).then((r) => r.data);

export const fetchImportedFileById = (id, dataPage = 1, dataLimit = 50) =>
  backendApi.get(`/api/imported-files/${id}`, { params: { dataPage, dataLimit } }).then((r) => r.data);

export const deleteImportedFile = (id) =>
  backendApi.delete(`/api/imported-files/${id}`).then((r) => r.data);

export const updateImportedFileRow = (id, rowIndex, rowData) =>
  backendApi.put(`/api/imported-files/${id}/row/${rowIndex}`, { row: rowData }).then((r) => r.data);

export const updateImportedFileSchema = (id, actions) =>
  backendApi.put(`/api/imported-files/${id}/schema`, { actions }).then((r) => r.data);

export const addImportedFileRow = (id, rowData) =>
  backendApi.post(`/api/imported-files/${id}/row`, { row: rowData }).then((r) => r.data);

export const deleteImportedFileRow = (id, rowIndex) =>
  backendApi.delete(`/api/imported-files/${id}/row/${rowIndex}`).then((r) => r.data);

export const exportImportedFile = (id, format = "xlsx") => {
  const token = localStorage.getItem("auth_token") || "";
  const url = `${BACKEND_URL}/api/imported-files/${id}/export?format=${format}&token=${token}`;
  window.open(url, "_blank");
};

// ── Notifications ────────────────────────────────────────────────────────
export const fetchNotifications = () =>
  backendApi.get("/api/notifications").then((r) => r.data);

export const markNotificationRead = (id) =>
  backendApi.patch(`/api/notifications/${id}/read`).then((r) => r.data);

export const deleteNotification = (id) =>
  backendApi.delete(`/api/notifications/${id}`).then((r) => r.data);

export const postAnnouncement = (title, message, targetRoles) =>
  backendApi.post("/api/notifications/announce", { title, message, targetRoles }).then((r) => r.data);

// ── Module Assignment (Send Module per-card) ─────────────────────────────
export const sendModule = (moduleId, targetRoles) =>
  backendApi.post(`/api/modules/${moduleId}/send`, { targetRoles }).then((r) => r.data);

// ── Send Module Batch (multiple forms grouped under one module name) ───────
// batchName: admin-chosen name e.g. "Annual Academic Data 2026"
// moduleIds: array of moduleId strings
// targetRoles: ["faculty"] / ["student"] / ["faculty","student"]
// facultyTarget: "all" | "custom"
// targetDepartments: string[] (optional, for custom faculty sends by dept)
// targetUserIds: string[] (optional, specific userIds for custom sends)
export const sendModuleBatch = (batchName, moduleIds, targetRoles, facultyTarget = "all", targetDepartments = [], targetUserIds = []) =>
  backendApi.post("/api/modules/send-batch", { batchName, moduleIds, targetRoles, facultyTarget, targetDepartments, targetUserIds }).then((r) => r.data);

// ── Assigned Modules (Faculty/Student view) ──────────────────────────────
export const fetchAssignedModules = () =>
  backendApi.get("/api/assigned-modules").then((r) => r.data);

export const fetchAssignedModuleById = (id) =>
  backendApi.get(`/api/assigned-modules/${id}`).then((r) => r.data);

export const saveAssignedModuleProgress = (id, formData) =>
  backendApi.put(`/api/assigned-modules/${id}/progress`, { formData }).then((r) => r.data);

export const submitAssignedModule = (id, formData) =>
  backendApi.put(`/api/assigned-modules/${id}/submit`, { formData }).then((r) => r.data);

// ── Chat, Anomalies, Predictions ──
export const fetchAnomalies = async (instituteId) => {
  const res = await backendApi.get(`/anomaly/active/${instituteId}`);
  return res.data;
};

export const fetchPredictions = async (instituteId) => {
  // Assuming predictive routes are added similar to anomaly
  const res = await backendApi.get(`/predictive/risks/${instituteId}`);
  return res.data;
};

// ── Search & Suggestions ────────────────────────────────────────────────────
// ── Admin Submissions ────────────────────────────────────────────────────
export const fetchAdminSubmissions = (moduleId = "") =>
  backendApi.get("/api/assigned-modules/admin/submissions", { params: moduleId ? { moduleId } : {} }).then((r) => r.data);

export const exportAssignedModuleReport = (moduleId = "") => {
  // Use fetch with auth header for blob download
  const params = moduleId ? `?moduleId=${moduleId}` : "";
  const fullUrl = `${BACKEND_URL}/api/assigned-modules/admin/export${params}`;
  backendApi.get(fullUrl.replace(BACKEND_URL, ""), { responseType: "blob" }).then(response => {
    const blob = new Blob([response.data], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const dlUrl = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
    a.href = dlUrl;
    a.download = `Module_Submissions_${dateStr}.xlsx`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(dlUrl);
    a.remove();
  });
};

// ── Export Bundle (1:1 Template Injection) ────────────────────────────────
export const exportBundleFull = (bundleId, file) => {
  const formData = new FormData();
  formData.append("document", file);
  
  return backendApi.post(`/api/bundles/${bundleId}/export-full`, formData, {
    responseType: "blob",
    headers: { "Content-Type": "multipart/form-data" }
  });
};

export const exportTemplateReport = (moduleId) => {
  const fullUrl = `/api/assigned-modules/admin/export/template?moduleId=${moduleId}`;
  backendApi.get(fullUrl, { responseType: "blob" }).then(response => {
    // Try to get original filename from headers if possible, otherwise use default
    const contentDisposition = response.headers['content-disposition'];
    let filename = `Template_Export_${moduleId}.xlsx`;
    if (contentDisposition) {
      const match = contentDisposition.match(/filename="(.+)"/);
      if (match) filename = match[1];
    }
    const blob = new Blob([response.data]);
    const dlUrl = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(dlUrl);
    a.remove();
  }).catch(err => {
    throw new Error("Template memory not found or export failed.");
  });
};

// ── My Module Export (faculty / student — their own data) ─────────────────
export const exportMyModules = () => {
  backendApi.get("/api/assigned-modules/my/export", { responseType: "blob" }).then(response => {
    const blob = new Blob([response.data], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const dlUrl = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
    a.href = dlUrl;
    a.download = `My_Modules_${dateStr}.xlsx`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(dlUrl);
    a.remove();
  });
};

// ── Knowledge Base API ────────────────────────────────────────────────────
export const searchKnowledge = (params) =>
  backendApi.get("/api/knowledge/search", { params }).then((r) => r.data);

export const fetchKnowledgeProfile = (userId, instituteId) =>
  backendApi.get(`/api/knowledge/profile/${userId}`, { params: { instituteId } }).then((r) => r.data);

export const fetchFieldHistory = (moduleId, fieldName, userId) =>
  backendApi.get(`/api/knowledge/history/${encodeURIComponent(moduleId)}/${encodeURIComponent(fieldName)}`, { params: { userId } }).then((r) => r.data);

export const fetchKnowledgePeople = (params) =>
  backendApi.get("/api/knowledge/people", { params }).then((r) => r.data);

export const fetchRecordKnowledge = (recordId) =>
  backendApi.get(`/api/knowledge/record-knowledge/${recordId}`).then((r) => r.data);

export const fetchKnowledgeStats = () =>
  backendApi.get("/api/knowledge/stats").then((r) => r.data);

export const purgeKnowledge = (knowledgeId) =>
  backendApi.delete(`/api/knowledge/purge/${knowledgeId}`).then((r) => r.data);

// ── AI Smart Auto Fill Engine ─────────────────────────────────────────────
export const analyzeAutoFill = (moduleId, fields) =>
  backendApi.post("/api/autofill/analyze", { moduleId, fields }).then((r) => r.data);

export const learnAutoFill = (entries, moduleId) =>
  backendApi.post("/api/autofill/learn", { entries, moduleId }).then((r) => r.data);

// ── Enterprise AI Analytics (Phase 5) ─────────────────────────────────────
export const fetchEnterpriseStats = () =>
  backendApi.get("/api/enterprise/stats").then((r) => r.data);

// ── Processing Queue (Phase 5) ───────────────────────────────────────────
export const fetchQueue = (status) =>
  backendApi.get("/api/queue", { params: status ? { status } : {} }).then((r) => r.data);

export const fetchQueueStats = () =>
  backendApi.get("/api/queue/stats").then((r) => r.data);

export const fetchQueueJob = (id) =>
  backendApi.get(`/api/queue/${id}`).then((r) => r.data);

export const retryQueueJob = (id) =>
  backendApi.post(`/api/queue/${id}/retry`).then((r) => r.data);

export const cancelQueueJob = (id) =>
  backendApi.delete(`/api/queue/${id}`).then((r) => r.data);

// ── Enterprise AI (Final Phase) ───────────────────────────────────────────
export const fetchSuggestions = () =>
  backendApi.get("/api/suggestions").then((r) => r.data);

export const fetchRecommendations = () =>
  backendApi.get("/api/recommendations").then((r) => r.data);

export const searchEnterprise = (query) =>
  backendApi.post("/api/search", { query }).then((r) => r.data);

export const fetchInsights = (status = "open") =>
  backendApi.get(`/api/insights?status=${status}`).then((r) => r.data);

export const updateInsightStatus = (id, status) =>
  backendApi.put(`/api/insights/${id}/status`, { status }).then((r) => r.data);

export const generateReport = (reportType, department = null, filters = {}) =>
  backendApi.post("/api/reports/generate", { reportType, department, filters }).then((r) => r.data);

export const fetchReportTypes = () =>
  backendApi.get("/api/reports/types").then((r) => r.data);

// ── Backup & Recovery (Final Phase) ───────────────────────────────────────
export const createBackup = () =>
  backendApi.post("/api/backup/create").then((r) => r.data);

export const listBackups = () =>
  backendApi.get("/api/backup/list").then((r) => r.data);

export const restoreBackup = (filename) =>
  backendApi.post("/api/backup/restore", { filename }).then((r) => r.data);

// ── Institutional Intelligence Analytics ─────────────────────────────────
export const fetchInstitutionAnalytics = (refresh = false) =>
  backendApi.get(`/api/analytics/institution${refresh ? "?refresh=true" : ""}`).then((r) => r.data);

export const fetchAnalyticsTrends = (months = 12) =>
  backendApi.get(`/api/analytics/trends?months=${months}`).then((r) => r.data);

export const fetchDepartmentAnalytics = (dept) =>
  backendApi.get(`/api/analytics/department/${encodeURIComponent(dept)}`).then((r) => r.data);

export const fetchAllDepartments = () =>
  backendApi.get("/api/analytics/departments").then((r) => r.data);

export const fetchAccreditationReadiness = (framework) =>
  framework
    ? backendApi.get(`/api/analytics/accreditation/${framework}`).then((r) => r.data)
    : backendApi.get("/api/analytics/accreditation").then((r) => r.data);

export const fetchDataQuality = () =>
  backendApi.get("/api/analytics/data-quality").then((r) => r.data);

export const fetchFacultyAnalytics = (userId) =>
  backendApi.get(`/api/analytics/faculty/${userId}`).then((r) => r.data);

export const refreshAnalytics = () =>
  backendApi.post("/api/analytics/refresh").then((r) => r.data);

// AI-powered analytics (proxied through Node.js to AI backend)
export const generateAIInsights = (payload) =>
  backendApi.post("/api/ai/analytics/insights", payload).then((r) => r.data);

export const generateAIForecast = (payload) =>
  backendApi.post("/api/ai/analytics/forecast", payload).then((r) => r.data);

export default backendApi;

