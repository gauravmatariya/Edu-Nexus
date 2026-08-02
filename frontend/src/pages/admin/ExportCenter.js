/**
 * ExportCenter.js — Enterprise Export Strategy Selection & Management.
 *
 * Premium page for requesting, monitoring, and managing all document exports.
 * Features: visual strategy picker, configuration builder, export history,
 * validation report viewer, and download management.
 */
import React, { useState, useEffect, useCallback } from "react";
import { exportApi } from "../../services/documentLifecycleApi";
import "./ExportCenter.css";

// ── Strategy Definitions ──────────────────────────────────────────────────────

const STRATEGIES = [
  {
    id: "INSTITUTIONAL_REPORT",
    icon: "📊",
    name: "Institutional Report",
    desc: "Clean multi-section styled Excel report with institutional branding",
    color: "#6366F1",
    roles: ["admin", "institute_admin", "university_admin", "super_admin"],
    format: "xlsx",
  },
  {
    id: "ACCREDITATION_PACK",
    icon: "🎓",
    name: "Accreditation Pack",
    desc: "Full evidence pack with cover page, TOC, and per-criterion module sheets",
    color: "#059669",
    roles: ["institute_admin", "university_admin", "super_admin"],
    format: "xlsx",
  },
  {
    id: "TEMPLATE_REPLICA",
    icon: "🔄",
    name: "Template Replica",
    desc: "Pixel-perfect reconstruction of original institutional template with all formatting",
    color: "#7C3AED",
    roles: ["university_admin", "super_admin"],
    format: "xlsx",
  },
  {
    id: "DEPARTMENT_EXTRACT",
    icon: "🏢",
    name: "Department Extract",
    desc: "Filtered export including only records for selected department",
    color: "#D97706",
    roles: ["admin", "institute_admin", "university_admin", "super_admin"],
    format: "xlsx",
  },
  {
    id: "STATISTICAL_SUMMARY",
    icon: "📈",
    name: "Statistical Summary",
    desc: "Aggregated analytics with record counts by status, module, and department",
    color: "#0891B2",
    roles: ["admin", "institute_admin", "university_admin", "super_admin"],
    format: "xlsx",
  },
  {
    id: "ARCHIVAL_PACKAGE",
    icon: "📦",
    name: "Archival Package",
    desc: "ZIP bundle containing formatted Excel, source JSON, audit trail, and manifest",
    color: "#6B7280",
    roles: ["institute_admin", "university_admin", "super_admin"],
    format: "zip",
  },
  {
    id: "MACHINE_READABLE",
    icon: "⚙️",
    name: "Machine Readable",
    desc: "Structured JSON export with full metadata envelope for system integration",
    color: "#374151",
    roles: ["admin", "institute_admin", "university_admin", "super_admin", "faculty", "student"],
    format: "json",
  },
  {
    id: "FACULTY_REPORT",
    icon: "👤",
    name: "Faculty Report",
    desc: "Individual faculty activity report filtered to current user's submissions",
    color: "#BE185D",
    roles: ["faculty", "admin", "institute_admin", "university_admin", "super_admin"],
    format: "xlsx",
  },
];

// ── Strategy Card ─────────────────────────────────────────────────────────────

function StrategyCard({ strategy, selected, onClick, userRole }) {
  const allowed = strategy.roles.includes(userRole);
  return (
    <div
      className={`ec-strategy-card ${selected ? "selected" : ""} ${!allowed ? "locked" : ""}`}
      onClick={() => allowed && onClick(strategy.id)}
      style={{ "--strategy-color": strategy.color }}
    >
      <div className="ec-strategy-icon">{strategy.icon}</div>
      <div className="ec-strategy-info">
        <div className="ec-strategy-name">{strategy.name}</div>
        <div className="ec-strategy-desc">{strategy.desc}</div>
        <div className="ec-strategy-meta">
          <span className="ec-format-badge">.{strategy.format}</span>
          {!allowed && <span className="ec-locked-badge">🔒 Role restricted</span>}
        </div>
      </div>
      {selected && <div className="ec-selected-check">✓</div>}
    </div>
  );
}

// ── Export History Row ────────────────────────────────────────────────────────

function ExportHistoryRow({ record }) {
  const statusColor = {
    COMPLETED: "#10B981",
    FAILED:    "#EF4444",
    PENDING:   "#F59E0B",
    GENERATING:"#6366F1",
    CANCELLED: "#6B7280",
  }[record.status] || "#6B7280";

  return (
    <tr className="ec-history-row">
      <td>
        <div className="ec-history-strategy">{record.exportStrategy}</div>
      </td>
      <td>
        <span className="ec-history-format">.{record.outputFormat}</span>
      </td>
      <td>
        <span className="ec-history-status" style={{ color: statusColor }}>
          {record.status}
        </span>
      </td>
      <td>
        {record.fileSizeBytes
          ? `${(record.fileSizeBytes / 1024).toFixed(1)} KB`
          : "—"}
      </td>
      <td className="ec-history-date">
        {new Date(record.createdAt).toLocaleString("en-IN")}
      </td>
      <td>
        {record.validationPassed !== null && (
          <span className={`ec-val-badge ${record.validationPassed ? "pass" : "fail"}`}>
            {record.validationPassed ? "✅ Valid" : "❌ Invalid"}
          </span>
        )}
      </td>
    </tr>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function ExportCenter({ user, showToast }) {
  const [selectedStrategy, setSelectedStrategy]   = useState("INSTITUTIONAL_REPORT");
  const [exporting, setExporting]                 = useState(false);
  const [exportHistory, setExportHistory]         = useState([]);
  const [historyLoading, setHistoryLoading]       = useState(true);
  const [config, setConfig]                       = useState({
    accreditationBody: "",
    cycleYear: "",
    department: "",
  });
  const [lastExport, setLastExport]               = useState(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const resp = await exportApi.list({ limit: 20 });
      setExportHistory(resp.data?.data || []);
    } catch { /* non-fatal */ }
    finally { setHistoryLoading(false); }
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const handleExport = async () => {
    setExporting(true);
    setLastExport(null);
    try {
      const { fileName } = await exportApi.download({
        strategy: selectedStrategy,
        exportConfig: config,
      });
      setLastExport({ success: true, fileName });
      showToast?.(`✅ Export downloaded: ${fileName}`, "success");
      loadHistory();
    } catch (err) {
      setLastExport({ success: false, error: err.message });
      showToast?.(err.message || "Export failed", "error");
    } finally {
      setExporting(false);
    }
  };

  const strategy = STRATEGIES.find(s => s.id === selectedStrategy);

  return (
    <div className="ec-container">
      {/* ── Header ── */}
      <header className="ec-header">
        <div>
          <h1 className="ec-title">📤 Export Center</h1>
          <p className="ec-subtitle">Select a strategy and download your institutional data</p>
        </div>
        <div className="ec-header-stat">
          <span className="ec-stat-num">{exportHistory.length}</span>
          <span className="ec-stat-label">Exports this session</span>
        </div>
      </header>

      <div className="ec-layout">
        {/* ── Strategy Selection ── */}
        <section className="ec-panel">
          <h2 className="ec-panel-title">🎯 Export Strategy</h2>
          <div className="ec-strategy-grid">
            {STRATEGIES.map(s => (
              <StrategyCard
                key={s.id}
                strategy={s}
                selected={selectedStrategy === s.id}
                onClick={setSelectedStrategy}
                userRole={user?.role || "admin"}
              />
            ))}
          </div>
        </section>

        {/* ── Configuration & Execute ── */}
        <aside className="ec-sidebar">
          <div className="ec-config-panel">
            <h3 className="ec-config-title">
              {strategy?.icon} {strategy?.name}
            </h3>
            <p className="ec-config-desc">{strategy?.desc}</p>

            {selectedStrategy === "ACCREDITATION_PACK" && (
              <>
                <label className="ec-label">Accreditation Body</label>
                <input className="ec-input" placeholder="e.g., NAAC, NBA"
                  value={config.accreditationBody}
                  onChange={e => setConfig(c => ({ ...c, accreditationBody: e.target.value }))} />
                <label className="ec-label">Cycle Year</label>
                <input className="ec-input" placeholder="e.g., 2025-26"
                  value={config.cycleYear}
                  onChange={e => setConfig(c => ({ ...c, cycleYear: e.target.value }))} />
              </>
            )}
            {selectedStrategy === "DEPARTMENT_EXTRACT" && (
              <>
                <label className="ec-label">Department</label>
                <input className="ec-input" placeholder="e.g., Computer Engineering"
                  value={config.department}
                  onChange={e => setConfig(c => ({ ...c, department: e.target.value }))} />
              </>
            )}

            <div className="ec-output-info">
              <span className="ec-output-label">Output format:</span>
              <span className="ec-output-format">.{strategy?.format?.toUpperCase()}</span>
            </div>

            <button
              className="ec-export-btn"
              onClick={handleExport}
              disabled={exporting}
            >
              {exporting ? (
                <><span className="ec-spinner" /> Generating…</>
              ) : (
                <>📥 Download {strategy?.name}</>
              )}
            </button>

            {lastExport && (
              <div className={`ec-result ${lastExport.success ? "success" : "error"}`}>
                {lastExport.success
                  ? `✅ Downloaded: ${lastExport.fileName}`
                  : `❌ ${lastExport.error}`}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* ── Export History ── */}
      <section className="ec-history-section">
        <h2 className="ec-panel-title">📋 Export History</h2>
        {historyLoading ? (
          <div className="ec-loading">Loading history…</div>
        ) : exportHistory.length === 0 ? (
          <div className="ec-empty">No exports yet. Select a strategy and click Download.</div>
        ) : (
          <div className="ec-history-table-wrap">
            <table className="ec-history-table">
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Format</th>
                  <th>Status</th>
                  <th>Size</th>
                  <th>Generated</th>
                  <th>Validation</th>
                </tr>
              </thead>
              <tbody>
                {exportHistory.map(r => (
                  <ExportHistoryRow key={r._id || r.exportId} record={r} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
