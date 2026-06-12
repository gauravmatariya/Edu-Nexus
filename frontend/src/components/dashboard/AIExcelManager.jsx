import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  uploadImportedFile,
  fetchImportedFiles,
  fetchImportedFileById,
  deleteImportedFile,
  exportImportedFile,
  updateImportedFileRow,
  updateImportedFileSchema,
  addImportedFileRow,
  deleteImportedFileRow,
} from "../../services/api";

// ── SVG Icons ──────────────────────────────────────────────────────────────
function UploadIcon() {
  return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>);
}
function DownloadIcon() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>);
}
function TrashIcon() {
  return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>);
}
function EyeIcon() {
  return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>);
}
function EditIcon() {
  return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>);
}
function FileIcon() {
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>);
}
function DatabaseIcon() {
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>);
}
function CloseIcon() {
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>);
}
function ChevronLeft() {
  return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>);
}
function ChevronRight() {
  return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>);
}

// ── Helpers ────────────────────────────────────────────────────────────────
function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function getFileTypeColor(type) {
  switch (type) {
    case "xlsx": case "xls": return "#10b981";
    case "csv": return "#f59e0b";
    case "json": return "#6366f1";
    default: return "#94a3b8";
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// AIExcelManager Component
// ═══════════════════════════════════════════════════════════════════════════

function AIExcelManager({ showToast }) {
  // ── Internal tab navigation ──
  const [activeTab, setActiveTab] = useState("import"); // import | export | stored

  // ── Upload state ──
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadResult, setUploadResult] = useState(null);
  const fileInputRef = useRef(null);

  // ── Stored files ──
  const [storedFiles, setStoredFiles] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 0 });
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  // ── View file modal ──
  const [viewingFile, setViewingFile] = useState(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [viewDataPage, setViewDataPage] = useState(1);
  const [viewDataPagination, setViewDataPagination] = useState(null);
  const [editingRow, setEditingRow] = useState(null); // { globalIndex, rowData }
  
  // ── Schema editing ──
  const [isEditingSchema, setIsEditingSchema] = useState(false);
  const [schemaHeaders, setSchemaHeaders] = useState([]);
  const [schemaActions, setSchemaActions] = useState([]);
  const [editingColumnIdx, setEditingColumnIdx] = useState(null);

  // ── Delete confirmation ──
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // ── Add new row ──
  const [isAddingRow, setIsAddingRow] = useState(false);
  const [newRowData, setNewRowData] = useState({});
  const [isSavingNewRow, setIsSavingNewRow] = useState(false);

  // ── Delete row confirmation ──
  const [deletingRowIndex, setDeletingRowIndex] = useState(null);
  const [isDeletingRow, setIsDeletingRow] = useState(false);

  // ── Search/filter ──
  const [searchQuery, setSearchQuery] = useState("");

  // ── Load stored files ──
  const loadFiles = useCallback(async (page = 1) => {
    setIsLoadingFiles(true);
    try {
      const result = await fetchImportedFiles(page, 20);
      setStoredFiles(result.files || []);
      setPagination(result.pagination || { page: 1, total: 0, totalPages: 0 });
    } catch (err) {
      console.error("Failed to load files:", err);
      showToast("Failed to load stored files", "error");
    } finally {
      setIsLoadingFiles(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadFiles(1);
  }, [loadFiles]);

  // ── File Upload ──────────────────────────────────────────────────────────

  const handleFile = async (file) => {
    if (!file) return;

    const validExtensions = [".xlsx", ".xls", ".csv", ".json", ".tsv"];
    const ext = "." + file.name.split(".").pop().toLowerCase();
    if (!validExtensions.includes(ext)) {
      showToast(`Invalid file type: ${ext}. Accepted: .xlsx, .csv, .json, .tsv`, "error");
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      showToast("File too large. Maximum size is 50MB.", "error");
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setUploadResult(null);

    // Simulate progress animation
    const progressInterval = setInterval(() => {
      setUploadProgress(prev => {
        if (prev >= 90) { clearInterval(progressInterval); return 90; }
        return prev + Math.random() * 15;
      });
    }, 300);

    try {
      const result = await uploadImportedFile(file);
      clearInterval(progressInterval);
      setUploadProgress(100);
      setUploadResult(result.file);
      showToast(`✅ "${result.file.fileName}" analyzed — ${result.file.detectedModules.length} modules detected`);
      loadFiles(1); // Refresh file list
    } catch (err) {
      clearInterval(progressInterval);
      setUploadProgress(0);
      const msg = err.response?.data?.error || err.message;
      showToast(`Upload failed: ${msg}`, "error");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    handleFile(file);
  };

  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = () => setIsDragging(false);
  const handleFileSelect = (e) => handleFile(e.target.files[0]);

  // ── View File ────────────────────────────────────────────────────────────

  const openViewFile = async (fileId, dataPage = 1) => {
    setViewLoading(true);
    setViewDataPage(dataPage);
    try {
      const data = await fetchImportedFileById(fileId, dataPage, 50);
      setViewingFile(data);
      setViewDataPagination(data.dataPagination);
      setSchemaHeaders([...(data.columnHeaders || [])]);
      setSchemaActions([]);
      setIsEditingSchema(false);
    } catch (err) {
      showToast("Failed to load file data", "error");
    } finally {
      setViewLoading(false);
    }
  };

  const closeViewFile = () => {
    setViewingFile(null);
    setViewDataPagination(null);
    setViewDataPage(1);
    setIsEditingSchema(false);
    setSearchQuery("");
    setIsAddingRow(false);
    setNewRowData({});
    setDeletingRowIndex(null);
  };

  // ── Delete File ──────────────────────────────────────────────────────────

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteImportedFile(deleteTarget._id);
      showToast(`"${deleteTarget.fileName}" deleted`);
      setDeleteTarget(null);
      loadFiles(pagination.page);
    } catch (err) {
      showToast("Delete failed", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  // ── Export ───────────────────────────────────────────────────────────────

  const handleExport = (fileId, format = "xlsx") => {
    exportImportedFile(fileId, format);
    showToast(`Exporting as .${format}…`);
  };

  // ── Add New Row ──────────────────────────────────────────────────────────

  const openAddRow = () => {
    if (!viewingFile) return;
    const emptyRow = {};
    (viewingFile.columnHeaders || []).forEach(h => { emptyRow[h] = ""; });
    setNewRowData(emptyRow);
    setIsAddingRow(true);
  };

  const saveNewRow = async () => {
    if (!viewingFile) return;
    setIsSavingNewRow(true);
    try {
      const result = await addImportedFileRow(viewingFile._id, newRowData);
      showToast("Record added successfully!");
      setIsAddingRow(false);
      setNewRowData({});
      // Reload data and update total
      await openViewFile(viewingFile._id, viewDataPage);
      setViewingFile(prev => prev ? { ...prev, totalRecords: result.totalRecords || (prev.totalRecords + 1) } : prev);
      loadFiles(pagination.page);
    } catch (err) {
      showToast("Failed to add record: " + (err.response?.data?.error || err.message), "error");
    } finally {
      setIsSavingNewRow(false);
    }
  };

  // ── Delete Row ───────────────────────────────────────────────────────────

  const confirmDeleteRow = async () => {
    if (deletingRowIndex === null || !viewingFile) return;
    setIsDeletingRow(true);
    try {
      const result = await deleteImportedFileRow(viewingFile._id, deletingRowIndex);
      showToast("Record deleted successfully!");
      setDeletingRowIndex(null);
      await openViewFile(viewingFile._id, viewDataPage);
      setViewingFile(prev => prev ? { ...prev, totalRecords: result.totalRecords || Math.max(0, prev.totalRecords - 1) } : prev);
      loadFiles(pagination.page);
    } catch (err) {
      showToast("Failed to delete record: " + (err.response?.data?.error || err.message), "error");
    } finally {
      setIsDeletingRow(false);
    }
  };

  // ═══════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════

  return (
    <div className="ai-excel-manager animate-fade-in">
      {/* ── Internal Sidebar ── */}
      <div className="ai-em-sidebar">
        <div className="ai-em-sidebar-brand">
          <span className="ai-em-brand-icon">🤖</span>
          <span className="ai-em-brand-text">AI Data Manager</span>
        </div>
        <nav className="ai-em-sidebar-nav">
          <button
            className={`ai-em-nav-btn ${activeTab === "import" ? "active" : ""}`}
            onClick={() => setActiveTab("import")}
          >
            <UploadIcon /> <span>Import Excel</span>
          </button>
          <button
            className={`ai-em-nav-btn ${activeTab === "export" ? "active" : ""}`}
            onClick={() => setActiveTab("export")}
          >
            <DownloadIcon /> <span>Export Data</span>
          </button>
          <button
            className={`ai-em-nav-btn ${activeTab === "stored" ? "active" : ""}`}
            onClick={() => setActiveTab("stored")}
          >
            <DatabaseIcon /> <span>Stored Data</span>
            {storedFiles.length > 0 && (
              <span className="ai-em-nav-badge">{pagination.total}</span>
            )}
          </button>
        </nav>
      </div>

      {/* ── Main Content Area ── */}
      <div className="ai-em-main">

        {/* ═══════════════════════════════════════════
            TAB: IMPORT
        ═══════════════════════════════════════════ */}
        {activeTab === "import" && (
          <div className="ai-em-tab-content animate-fade-in">
            <div className="ai-em-page-header">
              <h2>📥 Import Excel</h2>
              <p>Upload any tabular file — AI will automatically analyze and detect modules</p>
            </div>

            {/* Drop Zone */}
            <div
              className={`ai-em-dropzone ${isDragging ? "dragging" : ""} ${isUploading ? "uploading" : ""}`}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onClick={() => !isUploading && fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.json,.tsv"
                onChange={handleFileSelect}
                style={{ display: "none" }}
              />
              {isUploading ? (
                <div className="ai-em-upload-progress">
                  <div className="ai-em-progress-spinner" />
                  <p className="ai-em-progress-text">AI Processing… {Math.round(uploadProgress)}%</p>
                  <div className="ai-em-progress-bar">
                    <div className="ai-em-progress-fill" style={{ width: `${uploadProgress}%` }} />
                  </div>
                </div>
              ) : (
                <>
                  <div className="ai-em-dropzone-icon">
                    <UploadIcon />
                  </div>
                  <p className="ai-em-dropzone-title">Drag & drop your file here</p>
                  <p className="ai-em-dropzone-sub">or click to browse</p>
                  <div className="ai-em-dropzone-formats">
                    <span className="ai-em-format-chip xlsx">.xlsx</span>
                    <span className="ai-em-format-chip csv">.csv</span>
                    <span className="ai-em-format-chip json">.json</span>
                    <span className="ai-em-format-chip tsv">.tsv</span>
                  </div>
                  <p className="ai-em-dropzone-limit">Max file size: 50MB</p>
                </>
              )}
            </div>

            {/* Upload Result — AI Analysis */}
            {uploadResult && (
              <div className="ai-em-result animate-fade-in">
                <div className="ai-em-result-header">
                  <div className="ai-em-result-icon">✨</div>
                  <div>
                    <h3>AI Analysis Complete</h3>
                    <p>{uploadResult.fileName} — {uploadResult.totalRecords} records, {uploadResult.totalColumns} columns</p>
                  </div>
                  <button className="ai-em-close-btn" onClick={() => setUploadResult(null)}>
                    <CloseIcon />
                  </button>
                </div>

                {/* Detected Modules */}
                <div className="ai-em-modules-section">
                  <h4>🧠 Detected Modules ({uploadResult.detectedModules.length})</h4>
                  <div className="ai-em-module-grid">
                    {uploadResult.detectedModules.map((mod, idx) => (
                      <div key={idx} className="ai-em-module-card" style={{ animationDelay: `${idx * 0.08}s` }}>
                        <div className="ai-em-module-icon">{mod.icon}</div>
                        <div className="ai-em-module-info">
                          <span className="ai-em-module-name">{mod.name}</span>
                          <span className="ai-em-module-cols">{mod.columns.length} fields</span>
                        </div>
                        <div className="ai-em-module-columns">
                          {mod.columns.slice(0, 4).map((col, ci) => (
                            <span key={ci} className="ai-em-col-tag">{col}</span>
                          ))}
                          {mod.columns.length > 4 && (
                            <span className="ai-em-col-tag more">+{mod.columns.length - 4} more</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Data Preview */}
                {uploadResult.preview && uploadResult.preview.length > 0 && (
                  <div className="ai-em-preview-section">
                    <h4>📋 Data Preview (first {Math.min(uploadResult.preview.length, 10)} rows)</h4>
                    <div className="ai-em-table-wrap">
                      <table className="ai-em-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            {uploadResult.columnHeaders.map((h, i) => (
                              <th key={i}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {uploadResult.preview.slice(0, 10).map((row, ri) => (
                            <tr key={ri}>
                              <td className="ai-em-row-num">{ri + 1}</td>
                              {uploadResult.columnHeaders.map((h, ci) => (
                                <td key={ci}>{row[h] !== undefined ? String(row[h]) : ""}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="ai-em-result-actions">
                  <button className="btn primary-btn small-btn" onClick={() => { setActiveTab("stored"); setUploadResult(null); }}>
                    📊 View in Stored Data
                  </button>
                  <button className="btn small-btn" style={{ background: "var(--bg-secondary)", color: "var(--text-secondary)", border: "1px solid var(--surface-border)" }} onClick={() => setUploadResult(null)}>
                    Upload Another
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════════════════════════════
            TAB: EXPORT
        ═══════════════════════════════════════════ */}
        {activeTab === "export" && (
          <div className="ai-em-tab-content animate-fade-in">
            <div className="ai-em-page-header">
              <h2>📤 Export Data</h2>
              <p>Export complete file data — all columns, all rows, no data loss</p>
            </div>

            {storedFiles.length === 0 ? (
              <div className="ai-em-empty">
                <span className="ai-em-empty-icon">📭</span>
                <p>No files to export</p>
                <p className="ai-em-empty-sub">Upload files first from the Import tab</p>
              </div>
            ) : (
              <div className="ai-em-export-list">
                {storedFiles.map(file => (
                  <div key={file._id} className="ai-em-export-card">
                    <div className="ai-em-export-info">
                      <FileIcon />
                      <div>
                        <span className="ai-em-export-name">{file.fileName}</span>
                        <span className="ai-em-export-meta">
                          {file.totalRecords} records · {file.totalColumns} columns ·{" "}
                          <span style={{ color: getFileTypeColor(file.fileType) }}>{file.fileType.toUpperCase()}</span>
                        </span>
                      </div>
                    </div>
                    <div className="ai-em-export-actions">
                      <button
                        className="ai-em-action-btn export-xlsx"
                        onClick={() => handleExport(file._id, "xlsx")}
                        title="Export as Excel (.xlsx)"
                      >
                        <DownloadIcon /> .xlsx
                      </button>
                      <button
                        className="ai-em-action-btn export-csv"
                        onClick={() => handleExport(file._id, "csv")}
                        title="Export as CSV"
                      >
                        <DownloadIcon /> .csv
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════════════════════════════
            TAB: STORED DATA
        ═══════════════════════════════════════════ */}
        {activeTab === "stored" && (
          <div className="ai-em-tab-content animate-fade-in">
            <div className="ai-em-page-header">
              <h2>🗄️ Stored Data</h2>
              <p>{pagination.total} file{pagination.total !== 1 ? "s" : ""} stored</p>
            </div>

            {isLoadingFiles ? (
              <div className="ai-em-loading">
                <span className="spinner" style={{ width: 32, height: 32 }} />
                <p>Loading files…</p>
              </div>
            ) : storedFiles.length === 0 ? (
              <div className="ai-em-empty">
                <span className="ai-em-empty-icon">📂</span>
                <p>No files stored yet</p>
                <p className="ai-em-empty-sub">Upload files from the Import tab to get started</p>
                <button className="btn primary-btn small-btn" style={{ marginTop: 16 }} onClick={() => setActiveTab("import")}>
                  📥 Import File
                </button>
              </div>
            ) : (
              <>
                <div className="ai-em-table-wrap">
                  <table className="ai-em-table stored-table">
                    <thead>
                      <tr>
                        <th>File Name</th>
                        <th>Type</th>
                        <th>Records</th>
                        <th>Columns</th>
                        <th>Modules</th>
                        <th>Size</th>
                        <th>Uploaded</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {storedFiles.map(file => (
                        <tr key={file._id} className="data-row">
                          <td>
                            <div className="ai-em-file-name-cell">
                              <FileIcon />
                              <span>{file.fileName}</span>
                            </div>
                          </td>
                          <td>
                            <span className="ai-em-type-badge" style={{ color: getFileTypeColor(file.fileType), borderColor: getFileTypeColor(file.fileType) }}>
                              {file.fileType.toUpperCase()}
                            </span>
                          </td>
                          <td>{file.totalRecords}</td>
                          <td>{file.totalColumns}</td>
                          <td>
                            <div className="ai-em-module-badges">
                              {(file.detectedModules || []).slice(0, 2).map((m, i) => (
                                <span key={i} className="ai-em-mini-badge">{m.icon} {m.name}</span>
                              ))}
                              {(file.detectedModules || []).length > 2 && (
                                <span className="ai-em-mini-badge more">+{file.detectedModules.length - 2}</span>
                              )}
                            </div>
                          </td>
                          <td>{formatBytes(file.fileSize)}</td>
                          <td>{formatDate(file.uploadedAt)}</td>
                          <td>
                            <div className="ai-em-table-actions">
                              <button className="ai-em-icon-action view" onClick={() => openViewFile(file._id)} title="View Data">
                                <EyeIcon />
                              </button>
                              <button className="ai-em-icon-action edit" onClick={() => openViewFile(file._id)} title="Edit Data">
                                <EditIcon />
                              </button>
                              <button className="ai-em-icon-action export" onClick={() => handleExport(file._id, "xlsx")} title="Export xlsx">
                                <DownloadIcon />
                              </button>
                              <button className="ai-em-icon-action delete" onClick={() => setDeleteTarget(file)} title="Delete">
                                <TrashIcon />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {pagination.totalPages > 1 && (
                  <div className="ai-em-pagination">
                    <button
                      className="ai-em-page-btn"
                      disabled={pagination.page <= 1}
                      onClick={() => loadFiles(pagination.page - 1)}
                    >
                      <ChevronLeft /> Prev
                    </button>
                    <span className="ai-em-page-info">
                      Page {pagination.page} of {pagination.totalPages}
                    </span>
                    <button
                      className="ai-em-page-btn"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => loadFiles(pagination.page + 1)}
                    >
                      Next <ChevronRight />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════
          VIEW FILE MODAL
      ═══════════════════════════════════════════ */}
      {viewingFile && (
        <div className="modal-overlay" onClick={closeViewFile}>
          <div className="ai-em-view-modal" onClick={e => e.stopPropagation()}>
            <div className="ai-em-view-header">
              <div className="ai-em-view-title">
                <FileIcon />
                <div>
                  <h3>{viewingFile.fileName}</h3>
                  <p>{viewingFile.totalRecords} records · {viewingFile.totalColumns} columns</p>
                </div>
              </div>
              <div className="ai-em-view-header-actions">
                <button className="ai-em-action-btn" onClick={() => setIsEditingSchema(!isEditingSchema)}>
                  {isEditingSchema ? "🔙 Back to Data" : "⚙️ Edit Module Form"}
                </button>
                {!isEditingSchema && (
                  <>
                    <button className="ai-em-action-btn export-xlsx" onClick={() => handleExport(viewingFile._id, "xlsx")}>
                      <DownloadIcon /> Export .xlsx
                    </button>
                    <button className="ai-em-action-btn export-csv" onClick={() => handleExport(viewingFile._id, "csv")}>
                      <DownloadIcon /> Export .csv
                    </button>
                  </>
                )}
                <button className="ai-em-close-btn" onClick={closeViewFile}>
                  <CloseIcon />
                </button>
              </div>
            </div>

            {/* Module summary */}
            <div className="ai-em-view-modules">
              {(viewingFile.detectedModules || []).map((mod, idx) => (
                <span key={idx} className="ai-em-view-module-chip">
                  {mod.icon} {mod.name} ({mod.columns.length} fields)
                </span>
              ))}
            </div>

            {/* Data table toolbar: search + add record */}
            {!isEditingSchema && (
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '0.75rem 1rem', borderBottom: '1px solid var(--surface-border)', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="🔍 Search records..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  style={{ flex: 1, minWidth: 180, padding: '8px 12px', background: 'var(--input-bg)', border: '1px solid var(--surface-border)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.875rem' }}
                />
                <button
                  className="btn primary-btn small-btn"
                  onClick={openAddRow}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  + Add Record
                </button>
              </div>
            )}

            {/* Data table */}
            {viewLoading ? (
              <div className="ai-em-loading" style={{ padding: "3rem" }}>
                <span className="spinner" style={{ width: 28, height: 28 }} />
              </div>
            ) : isEditingSchema ? (
              <div className="ai-em-schema-builder" style={{ padding: '1rem', overflowY: 'auto', maxHeight: '60vh' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                  <h4>Customize Module Form</h4>
                  <button className="btn primary-btn small-btn" onClick={() => {
                    const name = prompt("Enter new field name:");
                    if (name && !schemaHeaders.includes(name)) {
                      setSchemaHeaders([...schemaHeaders, name]);
                      setSchemaActions([...schemaActions, { type: "add", header: name }]);
                    }
                  }}>
                    + Add Field
                  </button>
                </div>
                
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "20px" }}>
                  {schemaHeaders.map((h, i) => (
                    <div key={i} className="input-field" style={{ background: "var(--input-bg)", padding: "12px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}>
                      {editingColumnIdx === i ? (
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input 
                            autoFocus
                            defaultValue={h}
                            onBlur={(e) => {
                              const newName = e.target.value.trim();
                              if (newName && newName !== h && !schemaHeaders.includes(newName)) {
                                const newHeaders = [...schemaHeaders];
                                newHeaders[i] = newName;
                                setSchemaHeaders(newHeaders);
                                setSchemaActions([...schemaActions, { type: "rename", oldHeader: h, newHeader: newName }]);
                              }
                              setEditingColumnIdx(null);
                            }}
                            onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); }}
                            style={{ flex: 1, padding: '4px 8px', background: 'var(--bg-primary)', border: '1px solid var(--primary-color)', color: 'var(--text-primary)' }}
                          />
                        </div>
                      ) : (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                            <label style={{ margin: 0 }}>{h}</label>
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button className="icon-btn edit-btn" style={{ background: "transparent", border: "none" }} onClick={() => setEditingColumnIdx(i)}>✏️</button>
                              <button className="icon-btn delete-btn" style={{ background: "transparent", border: "none" }} onClick={() => {
                                if (window.confirm(`Remove field "${h}" from all records?`)) {
                                  setSchemaHeaders(schemaHeaders.filter((_, idx) => idx !== i));
                                  setSchemaActions([...schemaActions, { type: "delete", header: h }]);
                                }
                              }}>❌</button>
                            </div>
                          </div>
                          <input disabled className="modal-input" placeholder="Field Data Example..." style={{ opacity: 0.5 }} />
                        </>
                      )}
                    </div>
                  ))}
                </div>
                
                {schemaActions.length > 0 && (
                  <div style={{ marginTop: '2rem', padding: '1rem', background: 'rgba(56, 189, 248, 0.1)', borderRadius: '8px', border: '1px solid var(--primary-color)' }}>
                    <p style={{ color: 'var(--primary-color)', marginBottom: '1rem', fontWeight: 600 }}>Unsaved Module Changes ({schemaActions.length})</p>
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button className="btn primary-btn small-btn" onClick={async () => {
                        try {
                          setViewLoading(true);
                          await updateImportedFileSchema(viewingFile._id, schemaActions);
                          showToast("Module form updated successfully!");
                          openViewFile(viewingFile._id, viewDataPage); // reload current page
                        } catch (err) {
                          showToast("Failed to update module", "error");
                          setViewLoading(false);
                        }
                      }}>
                        Save Form Structure
                      </button>
                      <button className="btn small-btn cancel-btn" onClick={() => {
                        setSchemaHeaders([...(viewingFile.columnHeaders || [])]);
                        setSchemaActions([]);
                      }}>Discard</button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="ai-em-table-wrap" style={{ maxHeight: "55vh" }}>
                <table className="ai-em-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      {(viewingFile.columnHeaders || []).map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                      <th style={{ width: '100px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(viewingFile.rawData || [])
                      .filter(row => {
                        if (!searchQuery.trim()) return true;
                        const q = searchQuery.toLowerCase();
                        return (viewingFile.columnHeaders || []).some(h =>
                          String(row[h] !== undefined ? row[h] : "").toLowerCase().includes(q)
                        );
                      })
                      .map((row, ri) => {
                        const globalIndex = (viewDataPage - 1) * 50 + ri;
                        return (
                          <tr key={ri}>
                            <td className="ai-em-row-num">{globalIndex + 1}</td>
                            {(viewingFile.columnHeaders || []).map((h, ci) => (
                              <td key={ci}>{row[h] !== undefined ? String(row[h]) : ""}</td>
                            ))}
                            <td style={{ textAlign: 'center' }}>
                              <button
                                className="btn icon-btn"
                                onClick={() => setEditingRow({ globalIndex, rowData: { ...row } })}
                                title="Edit Row"
                                style={{ background: "transparent", border: "none", marginRight: 4 }}
                              >✏️</button>
                              <button
                                className="btn icon-btn"
                                onClick={() => setDeletingRowIndex(globalIndex)}
                                title="Delete Row"
                                style={{ background: "transparent", border: "none", color: '#ef4444' }}
                              >🗑️</button>
                            </td>
                          </tr>
                        );
                      })
                    }
                  </tbody>
                </table>
              </div>
            )}

            {/* Data pagination */}
            {viewDataPagination && viewDataPagination.totalPages > 1 && !isEditingSchema && (
              <div className="ai-em-pagination" style={{ borderTop: "1px solid var(--surface-border)", paddingTop: 12, marginTop: 12 }}>
                <button
                  className="ai-em-page-btn"
                  disabled={viewDataPage <= 1}
                  onClick={() => openViewFile(viewingFile._id, viewDataPage - 1)}
                >
                  <ChevronLeft /> Prev
                </button>
                <span className="ai-em-page-info">
                  Rows {(viewDataPage - 1) * 50 + 1}–{Math.min(viewDataPage * 50, viewDataPagination.total)} of {viewDataPagination.total}
                </span>
                <button
                  className="ai-em-page-btn"
                  disabled={viewDataPage >= viewDataPagination.totalPages}
                  onClick={() => openViewFile(viewingFile._id, viewDataPage + 1)}
                >
                  Next <ChevronRight />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════
          DELETE CONFIRMATION MODAL
      ═══════════════════════════════════════════ */}
      {deleteTarget && (
        <div className="modal-overlay" onClick={() => !isDeleting && setDeleteTarget(null)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h3>🗑️ Delete File?</h3>
            <p>
              Are you sure you want to delete <strong>"{deleteTarget.fileName}"</strong>?
              <br />This will remove all {deleteTarget.totalRecords} records permanently.
            </p>
            <div className="modal-actions">
              <button className="btn small-btn cancel-btn" onClick={() => setDeleteTarget(null)} disabled={isDeleting}>Cancel</button>
              <button className="btn small-btn" style={{ background: "#ef4444", color: "#fff", border: "none" }} onClick={confirmDelete} disabled={isDeleting}>
                {isDeleting ? <span className="spinner" /> : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════
          EDIT ROW MODAL (Proper Expanded Layout)
      ═══════════════════════════════════════════ */}
      {editingRow && (
        <div className="modal-overlay" onClick={() => setEditingRow(null)}>
          <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: '900px', width: '95%', maxHeight: '90vh', overflowY: 'auto', padding: '2rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: '1px solid var(--surface-border)', paddingBottom: '1rem' }}>
               <h3 style={{ margin: 0 }}>✏️ Edit Module Data</h3>
               <button className="btn small-btn" onClick={() => setEditingRow(null)}>Close</button>
            </div>
            
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(350px, 1fr))", gap: "24px" }}>
              {(viewingFile?.columnHeaders || []).map((h, ci) => (
                <div key={ci} className="input-field">
                  <label style={{ display: 'block', marginBottom: '8px', fontWeight: '500', color: 'var(--text-primary)' }}>{h}</label>
                  <input
                    className="modal-input"
                    style={{ width: '100%', padding: '10px 12px', background: 'var(--input-bg)', border: '1px solid var(--surface-border)', borderRadius: '6px' }}
                    value={editingRow.rowData[h] !== undefined && editingRow.rowData[h] !== null ? editingRow.rowData[h] : ""}
                    onChange={(e) => {
                      setEditingRow(prev => ({
                        ...prev,
                        rowData: { ...prev.rowData, [h]: e.target.value }
                      }));
                    }}
                  />
                </div>
              ))}
            </div>

            <div className="modal-actions" style={{ marginTop: "2.5rem", paddingTop: '1.5rem', borderTop: '1px solid var(--surface-border)', display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button className="btn small-btn cancel-btn" onClick={() => setEditingRow(null)}>Discard Changes</button>
              <button className="btn primary-btn small-btn" onClick={async () => {
                try {
                  await updateImportedFileRow(viewingFile._id, editingRow.globalIndex, editingRow.rowData);
                  showToast("Record updated successfully");
                  
                  // Update viewingFile UI correctly
                  setViewingFile(prev => {
                    if (!prev) return prev;
                    const newRawData = [...prev.rawData];
                    const localIndex = editingRow.globalIndex - (viewDataPage - 1) * 50;
                    if (localIndex >= 0 && localIndex < newRawData.length) {
                      newRawData[localIndex] = editingRow.rowData;
                    }
                    return { ...prev, rawData: newRawData };
                  });
                  setEditingRow(null);
                } catch (err) {
                  showToast("Update failed: " + (err.response?.data?.error || err.message), "error");
                }
              }}>Save Changes</button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════
          ADD NEW RECORD MODAL
      ═══════════════════════════════════════════ */}
      {isAddingRow && viewingFile && (
        <div className="modal-overlay" onClick={() => !isSavingNewRow && setIsAddingRow(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: '900px', width: '95%', maxHeight: '90vh', overflowY: 'auto', padding: '2rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: '1px solid var(--surface-border)', paddingBottom: '1rem' }}>
              <h3 style={{ margin: 0 }}>➕ Add New Record</h3>
              <button className="btn small-btn" onClick={() => setIsAddingRow(false)} disabled={isSavingNewRow}>Close</button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(350px, 1fr))", gap: "24px" }}>
              {(viewingFile.columnHeaders || []).map((h, ci) => (
                <div key={ci} className="input-field">
                  <label style={{ display: 'block', marginBottom: '8px', fontWeight: '500', color: 'var(--text-primary)' }}>{h}</label>
                  <input
                    className="modal-input"
                    style={{ width: '100%', padding: '10px 12px', background: 'var(--input-bg)', border: '1px solid var(--surface-border)', borderRadius: '6px' }}
                    value={newRowData[h] !== undefined ? newRowData[h] : ""}
                    placeholder={`Enter ${h}...`}
                    onChange={(e) => {
                      setNewRowData(prev => ({ ...prev, [h]: e.target.value }));
                    }}
                  />
                </div>
              ))}
            </div>

            <div className="modal-actions" style={{ marginTop: "2.5rem", paddingTop: '1.5rem', borderTop: '1px solid var(--surface-border)', display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button className="btn small-btn cancel-btn" onClick={() => { setIsAddingRow(false); setNewRowData({}); }} disabled={isSavingNewRow}>
                Cancel
              </button>
              <button className="btn primary-btn small-btn" onClick={saveNewRow} disabled={isSavingNewRow}>
                {isSavingNewRow ? <span className="spinner" style={{ width: 14, height: 14 }} /> : "Save Record"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════
          DELETE ROW CONFIRMATION MODAL
      ═══════════════════════════════════════════ */}
      {deletingRowIndex !== null && (
        <div className="modal-overlay" onClick={() => !isDeletingRow && setDeletingRowIndex(null)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h3>🗑️ Delete Record?</h3>
            <p>
              Are you sure you want to delete record <strong>#{deletingRowIndex + 1}</strong>?
              <br />This action cannot be undone.
            </p>
            <div className="modal-actions">
              <button className="btn small-btn cancel-btn" onClick={() => setDeletingRowIndex(null)} disabled={isDeletingRow}>Cancel</button>
              <button className="btn small-btn" style={{ background: "#ef4444", color: "#fff", border: "none" }} onClick={confirmDeleteRow} disabled={isDeletingRow}>
                {isDeletingRow ? <span className="spinner" /> : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AIExcelManager;

