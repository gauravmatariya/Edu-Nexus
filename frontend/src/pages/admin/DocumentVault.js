/**
 * DocumentVault.js — Enterprise Document Lifecycle Management Console.
 *
 * Premium admin page for managing all institutional documents as permanent assets.
 * Features: document registry, detail panel, version timeline, bulk operations.
 */
import React, { useState, useEffect, useCallback, memo } from "react";
import { documentLifecycleApi, exportApi, archivalApi, integrityApi } from "../../services/documentLifecycleApi";
import "./DocumentVault.css";

// ── Status Badge ──────────────────────────────────────────────────────────────

const STATUS_META = {
  UPLOADED:          { color: "#7C3AED", bg: "#EDE9FE", icon: "⬆️" },
  ANALYZING:         { color: "#D97706", bg: "#FEF3C7", icon: "🔍" },
  ANALYZED:          { color: "#0891B2", bg: "#E0F2FE", icon: "✅" },
  MODULES_GENERATED: { color: "#059669", bg: "#D1FAE5", icon: "🧩" },
  AWAITING_APPROVAL: { color: "#D97706", bg: "#FEF3C7", icon: "⏳" },
  APPROVED:          { color: "#059669", bg: "#D1FAE5", icon: "✔️" },
  FAILED:            { color: "#DC2626", bg: "#FEE2E2", icon: "❌" },
  ARCHIVED:          { color: "#6B7280", bg: "#F3F4F6", icon: "📦" },
  PURGED:            { color: "#374151", bg: "#E5E7EB", icon: "🗑️" },
};

const StatusBadge = memo(({ status }) => {
  const meta = STATUS_META[status] || { color: "#6B7280", bg: "#F3F4F6", icon: "❓" };
  return (
    <span className="dv-status-badge" style={{ color: meta.color, background: meta.bg }}>
      {meta.icon} {status?.replace(/_/g, " ")}
    </span>
  );
});

// ── Integrity Badge ────────────────────────────────────────────────────────────

const IntegrityBadge = memo(({ status }) => {
  if (!status) return <span className="dv-integrity-badge integrity-badge unknown">— Unverified</span>;
  const cls = status === "PASS" ? "pass badge-verified" : status === "WARN" ? "warn badge-warning" : "fail badge-critical";
  const icon = status === "PASS" ? "🛡️" : status === "WARN" ? "⚠️" : "🚨";
  return <span className={`dv-integrity-badge integrity-badge ${cls}`}>{icon} {status}</span>;
});

// ── Document Row ───────────────────────────────────────────────────────────────

const DocumentRow = memo(({ doc, selected, onSelect, onClick, integrityStatus }) => (
  <tr
    className={`dv-row ${selected ? "selected" : ""}`}
    onClick={() => onClick(doc)}
  >
    <td onClick={e => { e.stopPropagation(); onSelect(doc.documentId); }}>
      <input type="checkbox" checked={selected} readOnly className="dv-checkbox" />
    </td>
    <td>
      <div className="dv-doc-name">
        <span className="dv-doc-icon">
          {doc.fileType === "xlsx" || doc.fileType === "xls" ? "📊"
            : doc.fileType === "csv" ? "📋" : "📄"}
        </span>
        <div>
          <div className="dv-doc-title">{doc.originalName}</div>
          <div className="dv-doc-sub">{doc.documentId?.slice(0, 20)}…</div>
        </div>
      </div>
    </td>
    <td><StatusBadge status={doc.status} /></td>
    <td>{doc.institutionalMetadata?.documentCategory || "—"}</td>
    <td>{doc.institutionalMetadata?.department || "—"}</td>
    <td>{doc.institutionalMetadata?.academicYear || "—"}</td>
    <td>v{doc.currentVersion || 1}</td>
    <td><IntegrityBadge status={integrityStatus} /></td>
    <td>{doc.exportHistory?.length || 0}</td>
    <td>{new Date(doc.createdAt).toLocaleDateString("en-IN")}</td>
  </tr>
));

// ── Detail Panel ──────────────────────────────────────────────────────────────

const DetailPanel = memo(({ doc, onClose, onArchive, onVerify, onExport, onViewHistory }) => {
  if (!doc) return null;
  const meta = doc.institutionalMetadata || {};
  const processing = doc.processingMetadata || {};
  const lifecycle = doc.lifecycle || {};
  const relationships = doc.relationships || {};
  const exports_ = doc.exportHistory || [];

  return (
    <aside className="dv-detail-panel">
      <div className="dv-detail-header">
        <h3 className="dv-detail-title">
          📄 {doc.originalName}
        </h3>
        <button className="dv-close-btn" onClick={onClose}>✕</button>
      </div>

      <div className="dv-detail-scroll">
        {/* Status row */}
        <div className="dv-detail-status-row">
          <StatusBadge status={doc.status} />
          <span className="dv-detail-version">Version {doc.currentVersion || 1}</span>
          {doc.storagePolicy?.checksumSHA256 && (
            <span className="dv-detail-checksum" title={doc.storagePolicy.checksumSHA256}>
              🔒 SHA-256: {doc.storagePolicy.checksumSHA256.slice(0, 12)}…
            </span>
          )}
        </div>

        {/* Institutional Metadata */}
        <section className="dv-detail-section">
          <h4 className="dv-section-title">🏛️ Institutional Metadata</h4>
          <div className="dv-detail-grid">
            <MetaRow label="Category"     value={meta.documentCategory} />
            <MetaRow label="Department"   value={meta.department} />
            <MetaRow label="Academic Year" value={meta.academicYear} />
            <MetaRow label="Accreditation" value={meta.accreditationCycle} />
            <MetaRow label="Owner"         value={meta.ownerName || meta.owner} />
            <MetaRow label="Confidentiality" value={meta.confidentiality} />
            <MetaRow label="Tags"          value={meta.tags?.join(", ") || "—"} />
            <MetaRow label="Naming OK"     value={meta.namingStandardCompliant === null ? "Not checked"
              : meta.namingStandardCompliant ? "✅ Compliant" : "⚠️ " + meta.namingViolationReason} />
          </div>
        </section>

        {/* Processing Metadata */}
        {processing.aiConfidenceScore !== null && (
          <section className="dv-detail-section">
            <h4 className="dv-section-title">🤖 AI Processing</h4>
            <div className="dv-detail-grid">
              <MetaRow label="AI Confidence"    value={processing.aiConfidenceScore != null ? `${processing.aiConfidenceScore}%` : "—"} />
              <MetaRow label="Field Mapping"    value={processing.fieldMappingAccuracy != null ? `${processing.fieldMappingAccuracy}%` : "—"} />
              <MetaRow label="Sections"         value={processing.extractedSections} />
              <MetaRow label="Fields Detected"  value={processing.totalFieldsDetected} />
              <MetaRow label="Parser Version"   value={processing.parserVersion || "—"} />
              <MetaRow label="Last Analyzed"    value={processing.lastAnalyzedAt ? new Date(processing.lastAnalyzedAt).toLocaleString("en-IN") : "—"} />
            </div>
          </section>
        )}

        {/* Relationships */}
        <section className="dv-detail-section">
          <h4 className="dv-section-title">🔗 Relationships</h4>
          <div className="dv-detail-grid">
            <MetaRow label="Linked Modules"  value={relationships.linkedModules?.length || doc.linkedModules?.length || 0} />
            <MetaRow label="Total Exports"   value={exports_.length} />
            <MetaRow label="Revision Count"  value={doc.revisionCount || 0} />
          </div>
        </section>

        {/* Lifecycle */}
        <section className="dv-detail-section">
          <h4 className="dv-section-title">📅 Lifecycle</h4>
          <div className="dv-detail-grid">
            <MetaRow label="Retention Date"  value={lifecycle.retentionDate ? new Date(lifecycle.retentionDate).toLocaleDateString("en-IN") : "—"} />
            <MetaRow label="Archived At"     value={lifecycle.archivedAt ? new Date(lifecycle.archivedAt).toLocaleString("en-IN") : "—"} />
            <MetaRow label="Archive Reason"  value={lifecycle.archivalReason || "—"} />
          </div>
        </section>

        {/* Export History */}
        {exports_.length > 0 && (
          <section className="dv-detail-section">
            <h4 className="dv-section-title">📤 Export History ({exports_.length})</h4>
            <div className="dv-export-history">
              {exports_.slice(0, 5).map((e, i) => (
                <div key={i} className="dv-export-entry">
                  <span className="dv-export-strategy">{e.exportStrategy}</span>
                  <span className="dv-export-format">.{e.outputFormat}</span>
                  <span className="dv-export-date">{new Date(e.exportedAt).toLocaleDateString("en-IN")}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Actions */}
        <section className="dv-detail-actions">
          <button className="dv-action-btn primary" onClick={() => onViewHistory(doc)}>
            🕐 Version History
          </button>
          <button className="dv-action-btn" onClick={() => onVerify(doc.documentId)}>
            🛡️ Verify Integrity
          </button>
          <button className="dv-action-btn" onClick={() => onExport(doc)}>
            📤 Export
          </button>
          {doc.status !== "ARCHIVED" && (
            <button className="dv-action-btn danger" onClick={() => onArchive(doc)}>
              📦 Archive
            </button>
          )}
        </section>
      </div>
    </aside>
  );
});

const MetaRow = ({ label, value }) => (
  <div className="dv-meta-row">
    <span className="dv-meta-label">{label}</span>
    <span className="dv-meta-value">{value ?? "—"}</span>
  </div>
);

// ── Version History Modal ─────────────────────────────────────────────────────

const VersionHistoryModal = memo(({ doc, onClose, onRestore }) => {
  const [revisions, setRevisions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!doc) return;
    setLoading(true);
    documentLifecycleApi.getHistory(doc.documentId, { limit: 30 })
      .then(r => setRevisions(r.data?.revisions || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [doc]);

  return (
    <div className="dv-modal-overlay" onClick={onClose}>
      <div className="dv-modal" onClick={e => e.stopPropagation()}>
        <div className="dv-modal-header">
          <h3>🕐 Version History — {doc?.originalName}</h3>
          <button className="dv-close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="dv-modal-body">
          {loading ? (
            <div className="dv-loading">Loading revisions…</div>
          ) : revisions.length === 0 ? (
            <div className="dv-empty">No revision history yet</div>
          ) : (
            <div className="dv-timeline">
              {revisions.map((rev, i) => (
                <div key={rev._id} className="dv-timeline-entry">
                  <div className="dv-timeline-dot" style={{ background: i === 0 ? "#6366F1" : "#D1D5DB" }} />
                  <div className="dv-timeline-content">
                    <div className="dv-timeline-header">
                      <span className="dv-timeline-version">v{rev.version}</span>
                      <span className="dv-timeline-source">{rev.changeSource}</span>
                      <span className="dv-timeline-date">
                        {new Date(rev.createdAt).toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="dv-timeline-reason">{rev.reason || "No reason provided"}</div>
                    <div className="dv-timeline-by">By: {rev.modifiedByName || rev.modifiedBy}</div>
                    {rev.changedFieldCount > 0 && (
                      <div className="dv-timeline-changes">
                        {rev.changedFieldCount} field(s) changed — {rev.diffSummary}
                      </div>
                    )}
                    {i > 0 && (
                      <button
                        className="dv-restore-btn"
                        onClick={() => onRestore(doc.documentId, rev.version)}
                      >
                        ↩ Restore to v{rev.version}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

// ── Archive Confirm Modal ──────────────────────────────────────────────────────

const ArchiveModal = memo(({ doc, onClose, onConfirm, loading }) => {
  const [reason, setReason] = useState("");
  return (
    <div className="dv-modal-overlay" onClick={onClose}>
      <div className="dv-modal small" onClick={e => e.stopPropagation()}>
        <div className="dv-modal-header">
          <h3>📦 Archive Document</h3>
          <button className="dv-close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="dv-modal-body">
          <p className="dv-modal-desc">
            Archiving <strong>{doc?.originalName}</strong> will seal it as a permanent archival package.
            The document will remain queryable but read-only.
          </p>
          <label className="dv-form-label">Reason for archival</label>
          <textarea
            className="dv-textarea"
            placeholder="e.g., Retention period completed, Academic year closed..."
            value={reason}
            onChange={e => setReason(e.target.value)}
            rows={3}
          />
          <div className="dv-modal-footer">
            <button className="dv-action-btn" onClick={onClose}>Cancel</button>
            <button
              className="dv-action-btn danger"
              disabled={!reason.trim() || loading}
              onClick={() => onConfirm(doc.documentId, reason)}
            >
              {loading ? "Archiving…" : "📦 Archive Document"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

// ── Main Document Vault Page ──────────────────────────────────────────────────

export default function DocumentVault({ user, showToast }) {
  const [documents, setDocuments]       = useState([]);
  const [loading, setLoading]           = useState(true);
  const [selectedDoc, setSelectedDoc]   = useState(null);
  const [selectedIds, setSelectedIds]   = useState(new Set());
  const [historyDoc, setHistoryDoc]     = useState(null);
  const [archiveDoc, setArchiveDoc]     = useState(null);
  const [archiving, setArchiving]       = useState(false);
  const [integrityMap, setIntegrityMap] = useState({});
  const [filters, setFilters]           = useState({
    search: "", status: "", category: "", academicYear: "",
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 20, page };
      if (filters.status) params.status = filters.status;
      const resp = await documentLifecycleApi.list(params);
      let docs = resp.data?.documents || [];

      // Client-side filters
      if (filters.search) {
        const q = filters.search.toLowerCase();
        docs = docs.filter(d =>
          d.originalName?.toLowerCase().includes(q) ||
          d.documentId?.toLowerCase().includes(q) ||
          d.institutionalMetadata?.department?.toLowerCase().includes(q)
        );
      }
      if (filters.category) {
        docs = docs.filter(d => d.institutionalMetadata?.documentCategory === filters.category);
      }
      if (filters.academicYear) {
        docs = docs.filter(d => d.institutionalMetadata?.academicYear === filters.academicYear);
      }

      setDocuments(docs);
      setTotalPages(Math.ceil((resp.data?.count || docs.length) / 20));
    } catch {
      showToast?.("Failed to load documents", "error");
    } finally {
      setLoading(false);
    }
  }, [page, filters, showToast]);

  useEffect(() => { loadDocuments(); }, [loadDocuments]);

  const handleVerify = async (documentId) => {
    try {
      const resp = await integrityApi.verifyDocument(documentId);
      const status = resp.data?.data?.overallStatus;
      setIntegrityMap(prev => ({ ...prev, [documentId]: status }));
      showToast?.(`Integrity check: ${status}`, status === "PASS" ? "success" : status === "WARN" ? "warning" : "error");
    } catch {
      showToast?.("Integrity check failed", "error");
    }
  };

  const handleArchiveConfirm = async (documentId, reason) => {
    setArchiving(true);
    try {
      await archivalApi.initiate(documentId, { reason, entityType: "SourceDocument" });
      showToast?.("Document archived successfully", "success");
      setArchiveDoc(null);
      setSelectedDoc(null);
      loadDocuments();
    } catch (err) {
      showToast?.(err.message || "Archival failed", "error");
    } finally {
      setArchiving(false);
    }
  };

  const handleExport = async (doc) => {
    try {
      await exportApi.download({
        strategy: "INSTITUTIONAL_REPORT",
        sourceDocumentIds: [doc.documentId],
      });
      showToast?.("Export downloaded", "success");
    } catch (err) {
      showToast?.(err.message || "Export failed", "error");
    }
  };

  const handleRestore = async (documentId, version) => {
    try {
      await documentLifecycleApi.restoreVersion(documentId, version);
      showToast?.(`Restored to version ${version}`, "success");
      setHistoryDoc(null);
      loadDocuments();
    } catch (err) {
      showToast?.(err.message || "Restore failed", "error");
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const categories = [...new Set(documents.map(d => d.institutionalMetadata?.documentCategory).filter(Boolean))];
  const years = [...new Set(documents.map(d => d.institutionalMetadata?.academicYear).filter(Boolean))];

  return (
    <div className="dv-container">
      {/* ── Header ── */}
      <header className="dv-header">
        <div className="dv-header-left">
          <h1 className="dv-page-title">
            <span className="dv-title-icon">🗄️</span>
            Document Vault
          </h1>
          <p className="dv-page-subtitle">
            Enterprise institutional document lifecycle management
          </p>
        </div>
        <div className="dv-header-stats">
          <div className="dv-stat-pill">
            <span className="dv-stat-num">{documents.length}</span>
            <span className="dv-stat-label">Documents</span>
          </div>
          <div className="dv-stat-pill">
            <span className="dv-stat-num">{documents.filter(d => d.status === "MODULES_GENERATED").length}</span>
            <span className="dv-stat-label">Active</span>
          </div>
          <div className="dv-stat-pill">
            <span className="dv-stat-num">{documents.filter(d => d.status === "ARCHIVED").length}</span>
            <span className="dv-stat-label">Archived</span>
          </div>
        </div>
      </header>

      {/* ── Filters ── */}
      <div className="dv-filters">
        <div className="dv-search-wrap">
          <span className="dv-search-icon">🔍</span>
          <input
            className="dv-search"
            placeholder="Search documents, IDs, departments…"
            value={filters.search}
            onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
          />
        </div>
        <select className="dv-filter-select" value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}>
          <option value="">All Status</option>
          {Object.keys(STATUS_META).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="dv-filter-select" value={filters.category} onChange={e => setFilters(f => ({ ...f, category: e.target.value }))}>
          <option value="">All Categories</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="dv-filter-select" value={filters.academicYear} onChange={e => setFilters(f => ({ ...f, academicYear: e.target.value }))}>
          <option value="">All Years</option>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        {selectedIds.size > 0 && (
          <div className="dv-bulk-actions">
            <span className="dv-bulk-count">{selectedIds.size} selected</span>
            <button className="dv-bulk-btn" onClick={async () => {
              for (const id of selectedIds) await handleVerify(id).catch(() => {});
              showToast?.(`Verified ${selectedIds.size} documents`, "success");
            }}>
              🛡️ Verify All
            </button>
          </div>
        )}
      </div>

      {/* ── Main Content ── */}
      <div className="dv-content">
        {/* Table */}
        <div className={`dv-table-wrap ${selectedDoc ? "with-panel" : ""}`}>
          {loading ? (
            <div className="dv-loading-state">
              <div className="dv-spinner" />
              <p>Loading institutional documents…</p>
            </div>
          ) : documents.length === 0 ? (
            <div className="dv-empty-state empty-state">
              <span className="dv-empty-icon empty-state-icon">🗄️</span>
              <p className="empty-state-title">No documents found</p>
              <span className="empty-state-desc">Upload institutional documents via the AI Manager</span>
            </div>
          ) : (
            <table className="dv-table at-table">
              <thead>
                <tr>
                  <th><input type="checkbox" onChange={e => {
                    if (e.target.checked) setSelectedIds(new Set(documents.map(d => d.documentId)));
                    else setSelectedIds(new Set());
                  }} /></th>
                  <th>Document</th>
                  <th>Status</th>
                  <th>Category</th>
                  <th>Department</th>
                  <th>Year</th>
                  <th>Version</th>
                  <th>Integrity</th>
                  <th>Exports</th>
                  <th>Uploaded</th>
                </tr>
              </thead>
              <tbody>
                {documents.map(doc => (
                  <DocumentRow
                    key={doc.documentId || doc._id}
                    doc={doc}
                    selected={selectedIds.has(doc.documentId)}
                    onSelect={toggleSelect}
                    onClick={setSelectedDoc}
                    integrityStatus={integrityMap[doc.documentId]}
                  />
                ))}
              </tbody>
            </table>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="dv-pagination">
              <button className="dv-page-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
              <span className="dv-page-info">Page {page} of {totalPages}</span>
              <button className="dv-page-btn" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>Next →</button>
            </div>
          )}
        </div>

        {/* Detail Panel */}
        {selectedDoc && (
          <DetailPanel
            doc={selectedDoc}
            onClose={() => setSelectedDoc(null)}
            onArchive={(doc) => setArchiveDoc(doc)}
            onVerify={handleVerify}
            onExport={handleExport}
            onViewHistory={(doc) => setHistoryDoc(doc)}
          />
        )}
      </div>

      {/* Modals */}
      {historyDoc && (
        <VersionHistoryModal
          doc={historyDoc}
          onClose={() => setHistoryDoc(null)}
          onRestore={handleRestore}
        />
      )}
      {archiveDoc && (
        <ArchiveModal
          doc={archiveDoc}
          onClose={() => setArchiveDoc(null)}
          onConfirm={handleArchiveConfirm}
          loading={archiving}
        />
      )}
    </div>
  );
}
