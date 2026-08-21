/**
 * AuditTrailViewer.js — Enterprise Audit Trail Browser.
 */
import React, { useState, useEffect, useCallback } from "react";
import { integrityApi } from "../../services/documentLifecycleApi";
import "./AuditTrailViewer.css";

const ACTION_ICONS = {
  upload: "⬆️", export: "📤", document_archived: "📦", document_integrity_verified: "🛡️",
  document_integrity_failed: "🚨", login: "🔑", login_failed: "🔒", export_completed: "✅",
  archival_completed: "📦", governance_policy_updated: "⚖️", tamper_detected: "🚨",
  audit_chain_verified: "✅", revision_created: "📝", document_version_restored: "↩",
};

const getActionIcon = (action) => {
  if (ACTION_ICONS[action]) return ACTION_ICONS[action];
  if (action?.includes("fail")) return "❌";
  if (action?.includes("error")) return "❌";
  if (action?.includes("delete") || action?.includes("purge")) return "🗑️";
  if (action?.includes("create")) return "➕";
  if (action?.includes("update")) return "✏️";
  if (action?.includes("archive")) return "📦";
  if (action?.includes("export")) return "📤";
  if (action?.includes("verify") || action?.includes("integrity")) return "🛡️";
  return "•";
};

export default function AuditTrailViewer({ user, showToast }) {
  const [events, setEvents]         = useState([]);
  const [total, setTotal]           = useState(0);
  const [loading, setLoading]       = useState(true);
  const [chainStatus, setChain]     = useState(null);
  const [chainLoading, setChainLoading] = useState(false);
  const [selectedEvent, setSelected] = useState(null);
  const [filters, setFilters]       = useState({
    action: "", startDate: "", endDate: "", success: "",
  });

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const params = { includeMetadata: true, ...filters };
      if (filters.success !== "") params.success = filters.success === "true" ? true : false;
      else delete params.success;
      const resp = await integrityApi.exportAuditTrail(params);
      setEvents(resp.data?.data?.events || []);
      setTotal(resp.data?.data?.total || 0);
    } catch { /* non-fatal */ }
    finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { loadEvents(); }, [loadEvents]);

  const verifyChain = async () => {
    setChainLoading(true);
    try {
      const resp = await integrityApi.verifyAuditChain({
        startDate: filters.startDate || undefined,
        endDate: filters.endDate || undefined,
      });
      setChain(resp.data?.data);
      showToast?.(resp.data?.data?.valid ? "✅ Audit chain verified" : "🚨 Chain integrity broken!", resp.data?.data?.valid ? "success" : "error");
    } catch {
      showToast?.("Chain verification failed", "error");
    } finally {
      setChainLoading(false);
    }
  };

  const downloadTrail = async () => {
    try {
      const token = localStorage.getItem("auth_token");
      const params = new URLSearchParams({ ...filters, download: "true", includeMetadata: "true" });
      const resp = await fetch(`${process.env.REACT_APP_API_URL || ""}/api/integrity/audit-trail/export?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `audit_trail_${new Date().toISOString().slice(0,10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch {
      showToast?.("Download failed", "error");
    }
  };

  return (
    <div className="at-container">
      <header className="at-header">
        <div>
          <h1 className="at-title">🔍 Audit Trail</h1>
          <p className="at-subtitle">Tamper-evident enterprise audit log browser</p>
        </div>
        <div className="at-header-actions">
          <div className={`at-chain-badge ${chainStatus === null ? "unknown" : chainStatus?.valid ? "valid" : "broken"}`}>
            {chainStatus === null ? "— Chain" : chainStatus?.valid ? "🛡️ Chain Intact" : "🚨 Chain Broken"}
          </div>
          <button className="at-action-btn" onClick={verifyChain} disabled={chainLoading}>
            {chainLoading ? "Verifying…" : "🛡️ Verify Chain"}
          </button>
          <button className="at-action-btn" onClick={downloadTrail}>📥 Download</button>
        </div>
      </header>

      <div className="at-stats-row">
        <div className="at-stat-pill">
          <span className="at-stat-num">{total.toLocaleString()}</span>
          <span className="at-stat-label">Total Events</span>
        </div>
        <div className="at-stat-pill">
          <span className="at-stat-num">{events.filter(e => !e.success).length}</span>
          <span className="at-stat-label">Failures</span>
        </div>
        <div className="at-stat-pill" style={{ borderColor: chainStatus?.valid === false ? "rgba(239,68,68,.3)" : undefined }}>
          <span className="at-stat-num">{chainStatus?.total ?? "—"}</span>
          <span className="at-stat-label">Verified</span>
        </div>
      </div>

      {/* Chain broken warning */}
      {chainStatus && !chainStatus.valid && (
        <div className="at-alert-banner">
          🚨 <strong>Audit chain integrity compromised!</strong> {chainStatus.message}
          {chainStatus.brokenAt && <span> — Broken at record ID: {chainStatus.brokenAt}</span>}
        </div>
      )}

      {/* Filters */}
      <div className="at-filters">
        <input className="at-filter-input" placeholder="Filter by action…"
          value={filters.action}
          onChange={e => setFilters(f => ({ ...f, action: e.target.value }))} />
        <input className="at-filter-input" type="date" title="Start date"
          value={filters.startDate}
          onChange={e => setFilters(f => ({ ...f, startDate: e.target.value }))} />
        <input className="at-filter-input" type="date" title="End date"
          value={filters.endDate}
          onChange={e => setFilters(f => ({ ...f, endDate: e.target.value }))} />
        <select className="at-filter-select" value={filters.success}
          onChange={e => setFilters(f => ({ ...f, success: e.target.value }))}>
          <option value="">All Results</option>
          <option value="true">Success Only</option>
          <option value="false">Failures Only</option>
        </select>
        <button className="at-filter-btn" onClick={loadEvents}>🔍 Apply</button>
        <button className="at-filter-btn ghost" onClick={() => setFilters({ action: "", startDate: "", endDate: "", success: "" })}>Clear</button>
      </div>

      {/* Events Table */}
      <div className="at-table-wrap">
        {loading ? (
          <div className="at-loading"><div className="at-spinner" /><p>Loading audit events…</p></div>
        ) : events.length === 0 ? (
          <div className="at-empty">No audit events found for the selected filters</div>
        ) : (
          <table className="at-table audit-table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Action</th>
                <th>User</th>
                <th>Description</th>
                <th>Result</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e, i) => {
                // Determine semantic action class
                const actionClass = e.action?.includes('create') ? 'audit-action-create'
                  : e.action?.includes('update') || e.action?.includes('edit') ? 'audit-action-update'
                  : e.action?.includes('delete') || e.action?.includes('purge') ? 'audit-action-delete'
                  : e.action?.includes('export') ? 'audit-action-export'
                  : e.action?.includes('login') ? 'audit-action-login'
                  : '';
                return (
                  <tr
                    key={e._id || i}
                    className={`at-row ${!e.success ? "failed" : ""} ${selectedEvent?._id === e._id ? "selected" : ""}`}
                    onClick={() => setSelected(selectedEvent?._id === e._id ? null : e)}
                  >
                    <td>
                      <span className="at-event-icon at-timeline-dot" style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:28,height:28,borderRadius:'50%',background:'rgba(99,102,241,0.08)',fontSize:'0.85rem'}}>
                        {getActionIcon(e.action)}
                      </span>
                    </td>
                    <td>
                      <span className={`at-action-label ${actionClass}`}>{e.action?.replace(/_/g, " ")}</span>
                    </td>
                    <td>
                      <span className="at-user">{e.username || e.userId}</span>
                      {e.role && <span className="at-role">{e.role}</span>}
                    </td>
                    <td className="at-desc">{e.description}</td>
                    <td>
                      <span className={`at-result-badge ${e.success ? "success at-verified" : "fail"}`}>
                        {e.success ? "✅" : "❌"}
                      </span>
                    </td>
                    <td className="at-time">{new Date(e.timestamp || e.createdAt).toLocaleString("en-IN")}</td>
                  </tr>

                );
              })}
            </tbody>
          </table>
        )}
      </div>


      {/* Event Detail Modal */}
      {selectedEvent && (
        <div className="at-modal-overlay" onClick={() => setSelected(null)}>
          <div className="at-modal" onClick={e => e.stopPropagation()}>
            <div className="at-modal-header">
              <h3>{getActionIcon(selectedEvent.action)} {selectedEvent.action?.replace(/_/g, " ")}</h3>
              <button className="at-close-btn" onClick={() => setSelected(null)}>✕</button>
            </div>
            <div className="at-modal-body">
              <div className="at-detail-grid">
                <div className="at-detail-row"><span>Action</span><span>{selectedEvent.action}</span></div>
                <div className="at-detail-row"><span>User</span><span>{selectedEvent.username || selectedEvent.userId}</span></div>
                <div className="at-detail-row"><span>Role</span><span>{selectedEvent.role || "—"}</span></div>
                <div className="at-detail-row"><span>Description</span><span>{selectedEvent.description}</span></div>
                <div className="at-detail-row"><span>Result</span><span>{selectedEvent.success ? "✅ Success" : "❌ Failed"}</span></div>
                <div className="at-detail-row"><span>Time</span><span>{new Date(selectedEvent.timestamp || selectedEvent.createdAt).toLocaleString("en-IN")}</span></div>
                {selectedEvent.traceId && <div className="at-detail-row"><span>Trace ID</span><span className="mono">{selectedEvent.traceId}</span></div>}
                <div className="at-detail-row"><span>Hash</span><span className="mono">{selectedEvent.hash?.slice(0, 20)}…</span></div>
              </div>
              {selectedEvent.metadata && Object.keys(selectedEvent.metadata).length > 0 && (
                <div className="at-metadata">
                  <div className="at-meta-title">Metadata</div>
                  <pre className="at-meta-pre">{JSON.stringify(selectedEvent.metadata, null, 2)}</pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
