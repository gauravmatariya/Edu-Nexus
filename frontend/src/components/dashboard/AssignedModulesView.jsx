/**
 * AssignedModulesView.jsx
 *
 * Shown to faculty and students. Displays all modules assigned to them
 * by their institute admin. Supports:
 *   - Browsing assigned modules with status badges
 *   - Opening a module → filling forms
 *   - Save progress (partial)
 *   - Submit (final)
 *   - Admin sub-view: view all submissions + Excel export
 */

import React, { useState, useEffect, useCallback } from "react";
import {
  fetchAssignedModules,
  saveAssignedModuleProgress,
  submitAssignedModule,
  fetchAdminSubmissions,
  exportAssignedModuleReport,
  postAnnouncement,
} from "../../services/api";

// ── Icons ──────────────────────────────────────────────────────────────────
function BackIcon()    { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function SendIcon()    { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>; }
function SaveIcon()    { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>; }
function DownloadIcon(){ return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>; }
function MegaphoneIcon(){ return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>; }
function ClipboardIcon(){ return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>; }

// ── Status Badge ─────────────────────────────────────────────────────────
function StatusBadge({ status }) {
  const cfg = {
    pending:     { label: "Pending",     bg: "rgba(251,191,36,0.15)",  color: "#f59e0b", dot: "#f59e0b" },
    in_progress: { label: "In Progress", bg: "rgba(59,130,246,0.15)",  color: "#3b82f6", dot: "#3b82f6" },
    submitted:   { label: "Submitted",   bg: "rgba(16,185,129,0.15)",  color: "#10b981", dot: "#10b981" },
  };
  const s = cfg[status] || cfg.pending;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: "5px",
      padding: "3px 10px", borderRadius: "20px",
      background: s.bg, color: s.color,
      fontSize: "0.75rem", fontWeight: 600,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: s.dot, display: "inline-block" }} />
      {s.label}
    </span>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Assigned Module Form — fills one specific assignment
// ═══════════════════════════════════════════════════════════════════════════
function AssignedModuleForm({ assignment, onBack, showToast, onRefresh }) {
  const fields    = assignment.moduleFields || [];
  const [values,  setValues]   = useState(() => {
    const init = {};
    fields.forEach(f => {
      init[f.name] = assignment.formData?.[f.name] ??
        (f.type === "select" && f.options?.length ? f.options[0] : "");
    });
    return init;
  });
  const [saving,     setSaving]     = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const isSubmitted = assignment.status === "submitted";

  const handleChange = (name, val) => setValues(prev => ({ ...prev, [name]: val }));

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveAssignedModuleProgress(assignment._id, values);
      showToast?.("✅ Progress saved successfully");
      onRefresh?.();
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to save progress", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Validate required fields
    const missing = fields.find(f => {
      if (!f.required) return false;
      const v = values[f.name];
      return v === null || v === undefined || String(v).trim() === "";
    });
    if (missing) { showToast?.(`Please fill required field: ${missing.label}`, "error"); return; }

    if (!window.confirm("Submit this module? You won't be able to edit it afterwards.")) return;
    setSubmitting(true);
    try {
      await submitAssignedModule(assignment._id, values);
      showToast?.("🎉 Module submitted successfully!");
      onRefresh?.();
      onBack();
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to submit module", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="dashboard-view animate-fade-in">
      <div className="form-header-bar">
        <button className="btn icon-btn" onClick={onBack}><BackIcon /> Back to My Modules</button>
        <h2>{assignment.moduleIcon} {assignment.moduleName}</h2>
        <StatusBadge status={assignment.status} />
      </div>

      {isSubmitted && (
        <div style={{
          background: "rgba(16,185,129,0.1)", border: "1px solid rgba(16,185,129,0.3)",
          borderRadius: "var(--radius-md)", padding: "14px 18px", marginBottom: "20px",
          color: "#10b981", fontSize: "0.9rem", display: "flex", alignItems: "center", gap: "10px"
        }}>
          ✅ This module has been submitted on{" "}
          {assignment.submittedAt ? new Date(assignment.submittedAt).toLocaleString("en-IN") : "—"}.
          Your data has been recorded.
        </div>
      )}

      <form className="glass-form module-form animate-slide-up" onSubmit={handleSubmit}
        style={{ marginTop: "16px" }}>
        <div className="module-form-header">
          <h3 className="section-title">
            <span className="module-form-icon">{assignment.moduleIcon}</span>
            {assignment.moduleName}
          </h3>
          <span className="module-record-badge">{fields.length} fields</span>
        </div>

        <div className="input-grid">
          {fields.map((field, i) => (
            <div className="input-field" key={field.name + i}>
              <label>
                {field.label}
                {field.required && <span style={{ color: "var(--error)" }}> *</span>}
              </label>

              {field.type === "textarea" ? (
                <textarea
                  value={values[field.name] || ""}
                  onChange={e => handleChange(field.name, e.target.value)}
                  rows={3} className="mm-textarea" disabled={isSubmitted}
                />
              ) : field.type === "select" ? (
                <select
                  value={values[field.name] || ""}
                  onChange={e => handleChange(field.name, e.target.value)}
                  disabled={isSubmitted}
                >
                  <option value="">Select option...</option>
                  {(field.options || []).map(opt => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              ) : field.type === "checklist" ? (
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  {(field.options || []).map(opt => {
                    const items = typeof values[field.name] === "string"
                      ? values[field.name].split(",").filter(Boolean)
                      : (values[field.name] || []);
                    return (
                      <label key={opt} style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <input
                          type="checkbox"
                          checked={items.includes(opt)}
                          disabled={isSubmitted}
                          onChange={e => {
                            const arr = e.target.checked ? [...items, opt] : items.filter(v => v !== opt);
                            handleChange(field.name, arr.join(","));
                          }}
                        />
                        {opt}
                      </label>
                    );
                  })}
                </div>
              ) : (
                <input
                  type={
                    field.type === "number" ? "number"
                    : field.type === "date" ? "date"
                    : field.type === "month" ? "month"
                    : field.type === "url" ? "url"
                    : field.type === "email" ? "email"
                    : "text"
                  }
                  value={values[field.name] || ""}
                  onChange={e => handleChange(field.name, e.target.value)}
                  placeholder={field.label}
                  disabled={isSubmitted}
                />
              )}
            </div>
          ))}
        </div>

        {!isSubmitted && (
          <div className="module-form-actions">
            <button
              type="button" className="btn small-btn cancel-btn"
              onClick={onBack}
            >← Back</button>
            <div style={{ display: "flex", gap: "10px" }}>
              <button
                type="button"
                className="btn small-btn"
                style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }}
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? <><span className="spinner" style={{ width: 14, height: 14 }} /> Saving…</> : <><SaveIcon /> Save Progress</>}
              </button>
              <button
                type="submit"
                className="btn primary-btn module-submit-btn"
                disabled={submitting}
              >
                {submitting ? <><span className="spinner" style={{ width: 14, height: 14 }} /> Submitting…</> : <><SendIcon /> Submit Module</>}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Admin Submissions Panel
// ═══════════════════════════════════════════════════════════════════════════
function AdminSubmissionsPanel({ onBack, showToast }) {
  const [submissions,    setSubmissions]    = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [filterModuleId, setFilterModuleId] = useState("");
  const [exporting,      setExporting]      = useState(false);
  const [showAnnounce,   setShowAnnounce]   = useState(false);
  const [announceTitle,  setAnnounceTitle]  = useState("");
  const [announceMsg,    setAnnounceMsg]    = useState("");
  const [announceSending,setAnnounceSending]= useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminSubmissions(filterModuleId);
      setSubmissions(res.submissions || []);
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to load submissions", "error");
    } finally {
      setLoading(false);
    }
  }, [filterModuleId, showToast]);

  useEffect(() => { load(); }, [load]);

  // Unique module ids for filter dropdown
  const moduleOptions = [...new Map(submissions.map(s => [s.moduleId, { id: s.moduleId, name: s.moduleName, icon: s.moduleIcon }])).values()];

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportAssignedModuleReport(filterModuleId);
      showToast?.("📥 Export started");
    } catch (e) {
      showToast?.(e.response?.data?.error || "Export failed", "error");
    } finally {
      setExporting(false);
    }
  };

  const handleAnnounce = async () => {
    if (!announceMsg.trim()) { showToast?.("Please enter a message", "error"); return; }
    setAnnounceSending(true);
    try {
      const res = await postAnnouncement(announceTitle || "Announcement", announceMsg);
      showToast?.(res.message || "Announcement sent");
      setShowAnnounce(false);
      setAnnounceTitle(""); setAnnounceMsg("");
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to send announcement", "error");
    } finally {
      setAnnounceSending(false);
    }
  };

  // Group by status
  const pending     = submissions.filter(s => s.status === "pending");
  const in_progress = submissions.filter(s => s.status === "in_progress");
  const submitted   = submissions.filter(s => s.status === "submitted");

  return (
    <div className="dashboard-view animate-fade-in">
      <div className="form-header-bar">
        <button className="btn icon-btn" onClick={onBack}><BackIcon /> Back to Modules</button>
        <h2>📊 Module Submissions</h2>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            className="btn small-btn"
            style={{ background: "linear-gradient(135deg,#8b5cf6,#6d28d9)", color: "#fff", border: "none" }}
            onClick={() => setShowAnnounce(true)}
          >
            <MegaphoneIcon /> Announce
          </button>
          <button
            className="btn primary-btn small-btn"
            onClick={handleExport}
            disabled={exporting}
          >
            {exporting ? <><span className="spinner" style={{ width: 13, height: 13 }} /> Exporting…</> : <><DownloadIcon /> Export Excel</>}
          </button>
        </div>
      </div>

      {/* Filter bar */}
      <div style={{
        display: "flex", gap: "12px", alignItems: "center", marginBottom: "20px",
        padding: "12px 16px", background: "var(--bg-secondary)",
        border: "1px solid var(--surface-border)", borderRadius: "var(--radius-md)"
      }}>
        <label style={{ fontSize: "0.85rem", color: "var(--text-secondary)", fontWeight: 600 }}>Filter by Module:</label>
        <select
          value={filterModuleId}
          onChange={e => setFilterModuleId(e.target.value)}
          style={{ flex: 1, maxWidth: 320, padding: "6px 10px", borderRadius: "var(--radius-sm)", border: "1px solid var(--surface-border)", background: "var(--bg-primary)", color: "var(--text-primary)", fontSize: "0.88rem" }}
        >
          <option value="">All Modules</option>
          {moduleOptions.map(m => (
            <option key={m.id} value={m.id}>{m.icon} {m.name}</option>
          ))}
        </select>

        {/* Quick stats */}
        <div style={{ marginLeft: "auto", display: "flex", gap: "12px" }}>
          {[
            { label: "Total", count: submissions.length, color: "#94a3b8" },
            { label: "Pending", count: pending.length, color: "#f59e0b" },
            { label: "In Progress", count: in_progress.length, color: "#3b82f6" },
            { label: "Submitted", count: submitted.length, color: "#10b981" },
          ].map(s => (
            <div key={s.label} style={{ textAlign: "center" }}>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: s.color }}>{s.count}</div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Submissions table */}
      {loading ? (
        <div className="dashboard-loading"><span className="spinner"/><p>Loading submissions...</p></div>
      ) : submissions.length === 0 ? (
        <div style={{ textAlign: "center", padding: "60px 0", color: "var(--text-muted)" }}>
          <div style={{ fontSize: "3rem", marginBottom: "12px" }}>📭</div>
          <p>No assignments found{filterModuleId ? " for this module" : ""}.</p>
        </div>
      ) : (
        <div className="glass-form" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.88rem" }}>
              <thead>
                <tr style={{ background: "var(--bg-secondary)", borderBottom: "2px solid var(--surface-border)" }}>
                  {["#", "Module", "User", "Institute", "Assigned By", "Status", "Submitted At"].map(h => (
                    <th key={h} style={{ padding: "12px 14px", textAlign: "left", fontWeight: 700, color: "var(--text-secondary)", whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {submissions.map((sub, idx) => (
                  <tr
                    key={sub._id}
                    style={{
                      borderBottom: "1px solid var(--surface-border)",
                      background: idx % 2 === 0 ? "transparent" : "rgba(255,255,255,0.02)",
                      transition: "background 0.15s"
                    }}
                  >
                    <td style={{ padding: "10px 14px", color: "var(--text-muted)" }}>{idx + 1}</td>
                    <td style={{ padding: "10px 14px" }}>
                      <span style={{ marginRight: "6px" }}>{sub.moduleIcon}</span>
                      <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>{sub.moduleName}</span>
                    </td>
                    <td style={{ padding: "10px 14px", color: "var(--text-primary)" }}>{sub.userName || sub.userId}</td>
                    <td style={{ padding: "10px 14px", color: "var(--text-secondary)" }}>{sub.instituteName || "—"}</td>
                    <td style={{ padding: "10px 14px", color: "var(--text-secondary)" }}>{sub.assignedByName || "—"}</td>
                    <td style={{ padding: "10px 14px" }}><StatusBadge status={sub.status} /></td>
                    <td style={{ padding: "10px 14px", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {sub.submittedAt ? new Date(sub.submittedAt).toLocaleString("en-IN") : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Announcement Modal */}
      {showAnnounce && (
        <div className="modal-overlay animate-fade-in" onClick={() => setShowAnnounce(false)}>
          <div className="modal-box glass-form mm-modal-scale" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <h3 style={{ marginBottom: "16px" }}>📢 Send Announcement</h3>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "20px" }}>
              This announcement will be sent to all faculty and students in your institute.
            </p>
            <div className="input-grid">
              <div className="input-field" style={{ gridColumn: "1/-1" }}>
                <label>Title</label>
                <input value={announceTitle} onChange={e => setAnnounceTitle(e.target.value)} placeholder="e.g. Important Notice" />
              </div>
              <div className="input-field" style={{ gridColumn: "1/-1" }}>
                <label>Message <span style={{ color: "var(--error)" }}>*</span></label>
                <textarea value={announceMsg} onChange={e => setAnnounceMsg(e.target.value)} rows={4} className="mm-textarea" placeholder="Write your announcement here..." />
              </div>
            </div>
            <div className="modal-actions" style={{ marginTop: "20px" }}>
              <button className="btn icon-btn" onClick={() => setShowAnnounce(false)}>Cancel</button>
              <button className="btn primary-btn small-btn" onClick={handleAnnounce} disabled={announceSending || !announceMsg.trim()}>
                {announceSending ? <><span className="spinner" style={{ width: 13, height: 13 }} /> Sending…</> : <><SendIcon /> Send</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Main — Assigned Modules View
// ═══════════════════════════════════════════════════════════════════════════
function AssignedModulesView({ showToast, onBack, initialAssignmentId }) {
  const [assignments,      setAssignments]      = useState([]);
  const [loading,          setLoading]          = useState(true);
  const [activeAssignment, setActiveAssignment] = useState(null);
  const [showAdminPanel,   setShowAdminPanel]   = useState(false);

  const role    = localStorage.getItem("auth_role") || "";
  const isAdmin = ["super_admin","university_admin","institute_admin","admin"].includes(role);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAssignedModules();
      const list = res.assignments || [];
      setAssignments(list);
      // Deep-link: open a specific assignment if id was passed (from notification click)
      if (initialAssignmentId) {
        const found = list.find(a => a._id === initialAssignmentId);
        if (found) setActiveAssignment(found);
      }
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to load assigned modules", "error");
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToast, initialAssignmentId]);

  useEffect(() => { loadAssignments(); }, [loadAssignments]);

  // When initialAssignmentId changes AFTER mount (user clicks another notification
  // while already on assignedModules view), find and open the assignment
  useEffect(() => {
    if (!initialAssignmentId) return;
    const found = assignments.find(a => a._id === initialAssignmentId);
    if (found) setActiveAssignment(found);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAssignmentId]);

  // ── Active form ──
  if (activeAssignment) {
    return (
      <AssignedModuleForm
        assignment={activeAssignment}
        onBack={() => { setActiveAssignment(null); loadAssignments(); }}
        showToast={showToast}
        onRefresh={loadAssignments}
      />
    );
  }

  // ── Admin submissions panel ──
  if (showAdminPanel) {
    return (
      <AdminSubmissionsPanel
        onBack={() => setShowAdminPanel(false)}
        showToast={showToast}
      />
    );
  }

  // ── Main list ──
  const pending     = assignments.filter(a => a.status === "pending");
  const in_progress = assignments.filter(a => a.status === "in_progress");
  const submitted   = assignments.filter(a => a.status === "submitted");

  return (
    <div className="dashboard-view animate-fade-in">
      {/* Header */}
      <div className="mm-toolbar">
        <div>
          <h2 style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--text-primary)" }}>
            📬 My Assigned Modules
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.88rem", marginTop: "2px" }}>
            Modules assigned to you by your institute. Fill and submit to complete.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px" }}>
          {isAdmin && (
            <button
              className="btn primary-btn small-btn"
              style={{ background: "linear-gradient(135deg,#8b5cf6,#6d28d9)" }}
              onClick={() => setShowAdminPanel(true)}
            >
              <ClipboardIcon /> View Submissions
            </button>
          )}
          {onBack && (
            <button className="btn small-btn" style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }} onClick={onBack}>
              ← Dashboard
            </button>
          )}
        </div>
      </div>

      {/* Stats bar */}
      {assignments.length > 0 && (
        <div style={{
          display: "flex", gap: "12px", marginBottom: "24px", flexWrap: "wrap"
        }}>
          {[
            { label: "Total", count: assignments.length, color: "#94a3b8",  bg: "rgba(148,163,184,0.1)" },
            { label: "Pending", count: pending.length,    color: "#f59e0b",  bg: "rgba(245,158,11,0.1)" },
            { label: "In Progress", count: in_progress.length, color: "#3b82f6", bg: "rgba(59,130,246,0.1)" },
            { label: "Submitted", count: submitted.length, color: "#10b981", bg: "rgba(16,185,129,0.1)" },
          ].map(s => (
            <div key={s.label} style={{
              flex: "1", minWidth: 110, padding: "14px 18px", borderRadius: "var(--radius-md)",
              background: s.bg, border: `1px solid ${s.color}30`, textAlign: "center"
            }}>
              <div style={{ fontSize: "1.8rem", fontWeight: 800, color: s.color }}>{s.count}</div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "2px" }}>{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <div className="dashboard-loading"><span className="spinner"/><p>Loading assigned modules…</p></div>
      ) : assignments.length === 0 ? (
        <div style={{ textAlign: "center", padding: "80px 0", color: "var(--text-muted)" }}>
          <div style={{ fontSize: "4rem", marginBottom: "16px" }}>📭</div>
          <h3 style={{ color: "var(--text-secondary)", marginBottom: "8px" }}>No Modules Assigned Yet</h3>
          <p style={{ fontSize: "0.88rem" }}>Your institute admin hasn't sent any modules to you yet.</p>
          <p style={{ fontSize: "0.8rem", marginTop: "8px" }}>Check back later or contact your administrator.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {assignments.map((a, idx) => {
            const statusColors = {
              pending:     { border: "#f59e0b", glow: "rgba(245,158,11,0.15)" },
              in_progress: { border: "#3b82f6", glow: "rgba(59,130,246,0.15)" },
              submitted:   { border: "#10b981", glow: "rgba(16,185,129,0.15)" },
            };
            const sc = statusColors[a.status] || statusColors.pending;

            return (
              <div
                key={a._id}
                onClick={() => a.status !== "submitted" ? setActiveAssignment(a) : setActiveAssignment(a)}
                style={{
                  display: "flex", alignItems: "center", gap: "16px",
                  padding: "18px 22px",
                  background: "var(--bg-secondary)",
                  border: `1px solid ${sc.border}40`,
                  borderLeft: `4px solid ${sc.border}`,
                  borderRadius: "var(--radius-md)",
                  cursor: "pointer",
                  transition: "all 0.2s",
                  boxShadow: `0 2px 12px ${sc.glow}`,
                  animationDelay: `${idx * 0.04}s`
                }}
                onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
                onMouseLeave={e => e.currentTarget.style.transform = ""}
              >
                {/* Icon */}
                <div style={{
                  fontSize: "2.2rem", width: 52, height: 52, display: "flex",
                  alignItems: "center", justifyContent: "center",
                  background: "var(--bg-primary)", borderRadius: "var(--radius-md)",
                  flexShrink: 0
                }}>
                  {a.moduleIcon || "📋"}
                </div>

                {/* Info */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: "1rem", color: "var(--text-primary)", marginBottom: "4px" }}>
                    {a.moduleName}
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", display: "flex", gap: "14px", flexWrap: "wrap" }}>
                    <span>📋 {(a.moduleFields || []).length} fields</span>
                    <span>👤 Assigned by: {a.assignedByName || "Admin"}</span>
                    <span>📅 {new Date(a.createdAt).toLocaleDateString("en-IN")}</span>
                    {a.submittedAt && (
                      <span>✅ Submitted: {new Date(a.submittedAt).toLocaleDateString("en-IN")}</span>
                    )}
                  </div>
                </div>

                {/* Status + arrow */}
                <div style={{ display: "flex", alignItems: "center", gap: "12px", flexShrink: 0 }}>
                  <StatusBadge status={a.status} />
                  <span style={{ color: "var(--text-muted)", fontSize: "1.2rem" }}>→</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default AssignedModulesView;
