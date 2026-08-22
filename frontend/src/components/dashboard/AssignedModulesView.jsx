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
  exportTemplateReport,
  exportMyModules,
  postAnnouncement,
} from "../../services/api";

// ── Auto Fill Components ─────────────────────────────────────────────────
import AutoFillDialog    from "./AutoFillDialog";
import AutoFillProgress  from "./AutoFillProgress";
import AutoFillPreview   from "./AutoFillPreview";
import MissingFieldsPopup from "./MissingFieldsPopup";
import ConflictResolver  from "./ConflictResolver";
import { analyzeAutoFill, learnAutoFill } from "../../services/api";
import Portal from "../common/Portal";

// ── Icons ──────────────────────────────────────────────────────────────────
function BackIcon()    { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function SendIcon()    { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>; }
function SaveIcon()    { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>; }
function DownloadIcon(){ return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>; }
function MegaphoneIcon(){ return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>; }
function ClipboardIcon(){ return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>; }

// ── Status Badge — Premium ───────────────────────────────────────────────
function StatusBadge({ status }) {
  const labels = { pending: "Pending", in_progress: "In Progress", submitted: "Submitted" };
  return (
    <span className={`am-status-badge status-${status || "pending"}`}>
      <span className="status-dot" />
      {labels[status] || "Pending"}
    </span>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Assigned Module Form — fills one specific assignment
// ═══════════════════════════════════════════════════════════════════════════
function AssignedModuleForm({ assignment, onBack, showToast, onRefresh }) {
  const fields    = assignment.moduleFields || [];
  const recoveryKey = `autofill_recovery_${assignment._id}`;

  // ── Session Recovery: Load saved progress ───────────────────────────
  const [values,  setValues]   = useState(() => {
    // Try to recover saved progress
    try {
      const saved = localStorage.getItem(recoveryKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.values && Object.keys(parsed.values).length > 0) {
          return parsed.values;
        }
      }
    } catch (e) { /* ignore corrupted data */ }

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

  // ── Auto Fill State ──────────────────────────────────────────────────
  const [autoFillPhase, setAutoFillPhase] = useState(() => {
    if (isSubmitted || assignment.status === "in_progress") return "form";
    // Check for recovered auto-fill state
    try {
      const saved = localStorage.getItem(recoveryKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.autoFillApplied) return "form";
      }
    } catch (e) { /* ignore */ }
    return "dialog";
  }); // "dialog" | "progress" | "preview" | "form"
  const [autoFillData, setAutoFillData]   = useState(() => {
    try {
      const saved = localStorage.getItem(recoveryKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        return parsed.autoFillData || null;
      }
    } catch (e) { /* ignore */ }
    return null;
  });
  const [autoFillRunning, setAutoFillRunning] = useState(false);
  const [showMissing, setShowMissing]     = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);
  const [autoFillApplied, setAutoFillApplied] = useState(() => {
    try {
      const saved = localStorage.getItem(recoveryKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        return !!parsed.autoFillApplied;
      }
    } catch (e) { /* ignore */ }
    return false;
  });

  // ── Session Recovery: Save progress on changes ──────────────────────
  useEffect(() => {
    if (isSubmitted) return; // Don't save recovery for submitted forms
    try {
      const recoveryData = {
        values,
        autoFillApplied,
        autoFillData: autoFillApplied ? autoFillData : null,
        savedAt: Date.now(),
      };
      localStorage.setItem(recoveryKey, JSON.stringify(recoveryData));
    } catch (e) { /* quota exceeded — ignore */ }
  }, [values, autoFillApplied, autoFillData, recoveryKey, isSubmitted]);

  const handleChange = (name, val) => setValues(prev => ({ ...prev, [name]: val }));

  // ── Auto Fill: Start Analysis ──────────────────────────────────────
  const handleAutoFill = async () => {
    setAutoFillPhase("progress");
    setAutoFillRunning(true);
    try {
      const result = await analyzeAutoFill(
        assignment.moduleId,
        fields.map(f => ({ name: f.name, label: f.label, type: f.type }))
      );
      setAutoFillData(result);

      // Pre-populate values from auto-fill results
      if (result.autoFilled && result.autoFilled.length > 0) {
        const newValues = { ...values };
        for (const af of result.autoFilled) {
          if (af.value !== undefined && af.value !== null && af.value !== "") {
            newValues[af.fieldName] = af.value;
          }
        }
        setValues(newValues);
      }
    } catch (err) {
      console.error("Auto-fill error:", err);
      showToast?.("Auto-fill analysis failed. You can fill the form manually.", "error");
      setAutoFillPhase("form");
    }
    setAutoFillRunning(false);
  };

  // ── Auto Fill: Progress Complete Callback ──────────────────────────
  const handleProgressComplete = () => {
    if (autoFillData) {
      setAutoFillPhase("preview");
    } else {
      // If data hasn't arrived yet, wait a bit
      setTimeout(() => {
        if (autoFillData) {
          setAutoFillPhase("preview");
        } else {
          setAutoFillPhase("form");
        }
      }, 1000);
    }
  };

  // ── Auto Fill: Apply from Preview ──────────────────────────────────
  const handleApplyAutoFill = () => {
    setAutoFillApplied(true);
    setAutoFillPhase("form");
    // Show missing fields popup if there are missing fields
    if (autoFillData?.missing?.length > 0) {
      setShowMissing(true);
    }
    // Show conflicts if any
    if (autoFillData?.conflicts?.length > 0) {
      setShowConflicts(true);
    }
    const filled = autoFillData?.stats?.filled || 0;
    const total = autoFillData?.stats?.total || 0;
    showToast?.(`✨ AI Auto-filled ${filled}/${total} fields successfully!`);
  };

  // ── Auto Fill: Resolve Conflict ────────────────────────────────────
  const handleResolveConflict = (fieldName, selectedValue) => {
    setValues(prev => ({ ...prev, [fieldName]: selectedValue }));
    // Remove resolved conflict from data
    if (autoFillData) {
      setAutoFillData(prev => ({
        ...prev,
        conflicts: prev.conflicts.filter(c => c.fieldName !== fieldName),
      }));
    }
    // Close popup if no more conflicts
    const remainingConflicts = autoFillData?.conflicts?.filter(c => c.fieldName !== fieldName) || [];
    if (remainingConflicts.length === 0) {
      setShowConflicts(false);
    }
  };

  // ── Auto Fill: Missing Field Value Change ──────────────────────────
  const handleMissingValueChange = (fieldName, value) => {
    setValues(prev => ({ ...prev, [fieldName]: value }));
  };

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

      // Learn confirmed values back to Knowledge Base (non-blocking)
      if (autoFillApplied) {
        try {
          const entries = fields
            .filter(f => values[f.name] !== undefined && values[f.name] !== null && String(values[f.name]).trim() !== "")
            .map(f => {
              const af = autoFillData?.autoFilled?.find(a => a.fieldName === f.name);
              return {
                fieldName: f.name,
                fieldLabel: f.label || f.name,
                value: values[f.name],
                standardKey: af?.standardKey || "",
                fieldType: f.type || "text",
              };
            });
          await learnAutoFill(entries, assignment.moduleId);
        } catch (learnErr) {
          console.error("Auto-fill learning error (non-blocking):", learnErr);
        }
      }

      showToast?.("🎉 Module submitted successfully!");
      // Clear session recovery data on successful submit
      try { localStorage.removeItem(recoveryKey); } catch (e) { /* ignore */ }
      onRefresh?.();
      onBack();
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to submit module", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // ── Auto Fill Dialog Phase ────────────────────────────────────────
  if (autoFillPhase === "dialog") {
    return (
      <Portal>
        <AutoFillDialog
          moduleName={assignment.moduleName}
          moduleIcon={assignment.moduleIcon}
          fieldCount={fields.length}
          onAutoFill={handleAutoFill}
          onManual={() => setAutoFillPhase("form")}
          onClose={() => setAutoFillPhase("form")}
        />
      </Portal>
    );
  }

  // ── Auto Fill Progress Phase ──────────────────────────────────────
  if (autoFillPhase === "progress") {
    return (
      <div className="dashboard-view animate-fade-in" style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "60vh" }}>
        <AutoFillProgress
          isRunning={autoFillRunning || !autoFillData}
          onComplete={handleProgressComplete}
        />
      </div>
    );
  }

  // ── Auto Fill Preview Phase ───────────────────────────────────────
  if (autoFillPhase === "preview" && autoFillData) {
    return (
      <div className="dashboard-view animate-fade-in">
        <div className="form-header-bar">
          <button className="btn icon-btn" onClick={onBack}><BackIcon /> Back to My Modules</button>
          <h2>{assignment.moduleIcon} {assignment.moduleName}</h2>
          <StatusBadge status={assignment.status} />
        </div>
        <AutoFillPreview
          fields={fields}
          values={values}
          autoFilledData={autoFillData}
          onValuesChange={setValues}
          onConfirm={handleApplyAutoFill}
          onBack={() => setAutoFillPhase("dialog")}
          stats={autoFillData.stats}
        />
      </div>
    );
  }

  // ── Normal Form Phase (with auto-fill highlights) ─────────────────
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

      {/* Auto Fill Success Banner */}
      {autoFillApplied && autoFillData && (
        <div className="autofill-success-banner">
          <span className="autofill-success-icon">✨</span>
          <span>
            AI Auto-filled <strong>{autoFillData.stats?.filled || 0}</strong> of{" "}
            <strong>{autoFillData.stats?.total || 0}</strong> fields
            {autoFillData.stats?.highConfidence > 0 && (
              <> • <span style={{ color: "#10b981" }}>{autoFillData.stats.highConfidence} high confidence</span></>
            )}
            {autoFillData.stats?.missing > 0 && (
              <> • <span style={{ color: "#f59e0b" }}>{autoFillData.stats.missing} need your input</span></>
            )}
          </span>
        </div>
      )}

      <form className="glass-form module-form animate-slide-up" onSubmit={handleSubmit}
        style={{ marginTop: "16px" }}>
        <div className="module-form-header">
          <h3 className="section-title">
            <span className="module-form-icon">{assignment.moduleIcon}</span>
            {assignment.moduleName}
          </h3>
          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            {!isSubmitted && (
              <button
                type="button"
                className="ai-autofill-btn"
                onClick={() => setAutoFillPhase("dialog")}
                title="Auto-fill form with AI from your knowledge base"
              >
                <span className="ai-autofill-sparkle-icon">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z" />
                  </svg>
                </span>
                <span>AI Auto-Fill</span>
              </button>
            )}
            <span className="module-record-badge">{fields.length} fields</span>
          </div>
        </div>

        <div className="input-grid">
          {fields.map((field, i) => {
            // Determine if this field was auto-filled
            const af = autoFillApplied && autoFillData?.autoFilled?.find(a => a.fieldName === field.name);
            const isMissing = autoFillApplied && autoFillData?.missing?.some(m => m.fieldName === field.name);
            const fieldHighlight = af
              ? (af.confidence >= 95 ? "autofill-highlight-auto" : "autofill-highlight-confirm")
              : (isMissing ? "autofill-highlight-missing" : "");

            return (
              <div className={`input-field ${fieldHighlight}`} key={field.name + i}>
                <label>
                  <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    {field.label}
                    {field.required && <span style={{ color: "var(--error)" }}> *</span>}
                    {af && (
                      <span className="autofill-confidence-badge" title={`AI confidence: ${af.confidence}% • Source: ${af.source}`}>
                        {af.confidence}%
                      </span>
                    )}
                  </span>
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
            );
          })}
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
                className="ai-autofill-btn"
                onClick={() => setAutoFillPhase("dialog")}
                title="Open AI Auto-Fill / Manual options"
              >
                <span className="ai-autofill-sparkle-icon">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z" />
                  </svg>
                </span>
                <span>AI Auto-Fill</span>
              </button>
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

      {/* Missing Fields Popup */}
      {showMissing && autoFillData?.missing?.length > 0 && (
        <Portal>
          <MissingFieldsPopup
            missingFields={autoFillData.missing}
            values={values}
            onValueChange={handleMissingValueChange}
            onClose={() => setShowMissing(false)}
            onDone={() => setShowMissing(false)}
          />
        </Portal>
      )}

      {/* Conflict Resolver */}
      {showConflicts && autoFillData?.conflicts?.length > 0 && (
        <Portal>
          <ConflictResolver
            conflicts={autoFillData.conflicts}
            onResolve={handleResolveConflict}
            onClose={() => setShowConflicts(false)}
          />
        </Portal>
      )}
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
            {exporting ? <><span className="spinner" style={{ width: 13, height: 13 }} /> Exporting…</> : <><DownloadIcon /> Export All</>}
          </button>
          <button
            className="btn primary-btn small-btn"
            style={{ background: "linear-gradient(135deg,#f59e0b,#d97706)", opacity: (exporting || !filterModuleId) ? 0.75 : 1 }}
            onClick={async () => {
              setExporting(true);
              try {
                await exportTemplateReport(filterModuleId);
                showToast?.("📥 Template export started");
              } catch (e) {
                showToast?.(e.response?.data?.error || "Template export failed", "error");
              } finally {
                setExporting(false);
              }
            }}
            disabled={exporting || !filterModuleId}
            title="Export using the original template format (select a module first)"
          >
            {exporting ? <><span className="spinner" style={{ width: 13, height: 13 }} /> Exporting…</> : <><DownloadIcon /> Export Template</>}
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
// Batch Module View — shows all forms in a module bundle; user picks one to fill
// ═══════════════════════════════════════════════════════════════════════════
function BatchModuleView({ batchAssignments, onBack, showToast, onRefresh }) {
  const [activeForm, setActiveForm] = useState(null);

  if (activeForm) {
    return (
      <AssignedModuleForm
        assignment={activeForm}
        onBack={() => { setActiveForm(null); onRefresh?.(); }}
        showToast={showToast}
        onRefresh={onRefresh}
      />
    );
  }

  const batchName  = batchAssignments[0]?.batchName || "Module Bundle";
  const totalForms = batchAssignments.length;
  const submitted  = batchAssignments.filter(a => a.status === "submitted").length;
  const pending    = batchAssignments.filter(a => a.status === "pending").length;

  return (
    <div className="dashboard-view animate-fade-in">
      {/* Header */}
      <div className="form-header-bar">
        <button className="btn icon-btn" onClick={onBack}><BackIcon /> Back to My Modules</button>
        <h2>📦 {batchName}</h2>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <span style={{
            padding: "4px 12px", borderRadius: "20px", fontSize: "0.78rem", fontWeight: 600,
            background: submitted === totalForms ? "rgba(16,185,129,0.15)" : "rgba(59,130,246,0.12)",
            color: submitted === totalForms ? "#10b981" : "#3b82f6"
          }}>
            {submitted}/{totalForms} submitted
          </span>
        </div>
      </div>

      {/* Summary bar */}
      <div style={{
        display: "flex", gap: "10px", marginBottom: "24px", flexWrap: "wrap",
        padding: "16px 20px", borderRadius: "var(--radius-lg)",
        background: "var(--surface)", border: "1px solid var(--surface-border)",
        backdropFilter: "blur(8px)", alignItems: "center"
      }}>
        <div style={{ fontSize: "0.88rem", color: "var(--text-secondary)", flex: 1 }}>
          This module bundle contains <strong>{totalForms}</strong> form{totalForms !== 1 ? "s" : ""}. Fill and submit each one.
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <span className="am-status-badge status-pending"><span className="status-dot" />{pending} Pending</span>
          <span className="am-status-badge status-submitted"><span className="status-dot" />{submitted} Done</span>
        </div>
      </div>

      {/* Form list */}
      <div className="am-module-list">
        {batchAssignments.map((a, idx) => (
          <div
            key={a._id}
            className={`am-module-card status-${a.status}`}
            onClick={() => setActiveForm(a)}
            style={{ animationDelay: `${idx * 0.04}s` }}
          >
            <div className="am-module-icon">{a.moduleIcon || "📋"}</div>
            <div className="am-module-info">
              <div className="am-module-name">{a.moduleName}</div>
              <div className="am-module-meta">
                <span className="am-module-meta-item"><span className="meta-icon">📋</span> {(a.moduleFields || []).length} fields</span>
                {a.submittedAt && (
                  <span className="am-module-meta-item"><span className="meta-icon">✅</span> {new Date(a.submittedAt).toLocaleDateString("en-IN")}</span>
                )}
              </div>
            </div>
            <div className="am-module-actions">
              <StatusBadge status={a.status} />
              <span className="am-card-arrow">→</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Main — Assigned Modules View
// ═══════════════════════════════════════════════════════════════════════════
function AssignedModulesView({ showToast, onBack, initialAssignmentId, initialBatchId }) {
  const [assignments,      setAssignments]      = useState([]);
  const [loading,          setLoading]          = useState(true);
  const [activeAssignment, setActiveAssignment] = useState(null);
  const [activeBatch,      setActiveBatch]      = useState(null); // array of assignments in a batch
  const [showAdminPanel,   setShowAdminPanel]   = useState(false);
  const [exporting,        setExporting]        = useState(false);

  const role    = localStorage.getItem("auth_role") || "";
  const isAdmin = ["super_admin","university_admin","institute_admin","admin"].includes(role);

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportMyModules();
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to export module data", "error");
    } finally {
      setExporting(false);
    }
  };

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAssignedModules();
      const list = res.assignments || [];
      setAssignments(list);
      // Deep-link: open a specific assignment (from legacy notification)
      if (initialAssignmentId) {
        const found = list.find(a => a._id === initialAssignmentId);
        if (found) setActiveAssignment(found);
      }
      // Deep-link: open a batch by batchId (from new batch notification)
      if (initialBatchId) {
        const batchItems = list.filter(a => a.batchId === initialBatchId);
        if (batchItems.length > 0) setActiveBatch(batchItems);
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

  // ── Active batch (from new batch notification) ──
  if (activeBatch) {
    return (
      <BatchModuleView
        batchAssignments={activeBatch}
        onBack={() => { setActiveBatch(null); loadAssignments(); }}
        showToast={showToast}
        onRefresh={loadAssignments}
      />
    );
  }

  // ── Active single form ──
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

  // ── Main list: group by batchId ──
  // Build display items: batch bundles + standalone assignments
  const batchMap = new Map();
  const standalone = [];
  for (const a of assignments) {
    if (a.batchId) {
      if (!batchMap.has(a.batchId)) batchMap.set(a.batchId, []);
      batchMap.get(a.batchId).push(a);
    } else {
      standalone.push(a);
    }
  }

  // Derive overall status for a batch
  const batchStatus = (items) => {
    if (items.every(i => i.status === "submitted")) return "submitted";
    if (items.some(i => i.status === "in_progress" || i.status === "submitted")) return "in_progress";
    return "pending";
  };

  // All displayable items (batches + standalones)
  const displayItems = [
    ...Array.from(batchMap.entries()).map(([batchId, items]) => ({
      type: "batch", batchId, items,
      label: items[0].batchName || "Module Bundle",
      icon: "📦",
      status: batchStatus(items),
      formCount: items.length,
      assignedByName: items[0].assignedByName,
      createdAt: items[0].createdAt,
    })),
    ...standalone.map(a => ({ type: "single", ...a })),
  ];

  const pending     = displayItems.filter(d => d.status === "pending").length;
  const in_progress = displayItems.filter(d => d.status === "in_progress").length;
  const submitted   = displayItems.filter(d => d.status === "submitted").length;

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
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          {isAdmin && (
            <button
              className="btn primary-btn small-btn"
              style={{ background: "linear-gradient(135deg,#8b5cf6,#6d28d9)" }}
              onClick={() => setShowAdminPanel(true)}
            >
              <ClipboardIcon /> View Submissions
            </button>
          )}
          <button
            className="btn primary-btn small-btn"
            style={{ background: "linear-gradient(135deg,#10b981,#059669)", opacity: exporting ? 0.75 : 1 }}
            onClick={handleExport}
            disabled={exporting || assignments.length === 0}
            title="Export my module data to Excel"
          >
            {exporting
              ? <><span className="spinner" style={{ width: 12, height: 12 }} /> Exporting…</>
              : <><DownloadIcon /> Export</>}
          </button>
          {onBack && (
            <button className="btn small-btn" style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }} onClick={onBack}>
              ← Dashboard
            </button>
          )}
        </div>
      </div>

      {/* ── Stats Grid — Premium ── */}
      {displayItems.length > 0 && (
        <div className="am-stats-grid">
          {[
            { label: "Total",       count: displayItems.length, color: "#94a3b8",  grad: "linear-gradient(90deg, #94a3b8, #64748b)" },
            { label: "Pending",     count: pending,             color: "#f59e0b",  grad: "linear-gradient(90deg, #f59e0b, #f97316)" },
            { label: "In Progress", count: in_progress,         color: "#3b82f6",  grad: "linear-gradient(90deg, #3b82f6, #6366f1)" },
            { label: "Submitted",   count: submitted,           color: "#10b981", grad: "linear-gradient(90deg, #10b981, #06b6d4)" },
          ].map(s => (
            <div className="am-stat-card" key={s.label} style={{ "--stat-color": s.color }}>
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: s.grad, borderRadius: "3px 3px 0 0" }} />
              <div className="am-stat-value" style={{ color: s.color }}>{s.count}</div>
              <div className="am-stat-label">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* ── Content ── */}
      {loading ? (
        <div className="dashboard-loading"><span className="spinner"/><p>Loading assigned modules…</p></div>
      ) : displayItems.length === 0 ? (
        <div className="am-empty-state">
          <div className="am-empty-icon">📭</div>
          <h3>No Modules Assigned Yet</h3>
          <p>Your institute admin hasn't sent any modules to you yet. Check back later or contact your administrator.</p>
        </div>
      ) : (
        <div className="am-module-list">
          {displayItems.map((item, idx) => {
            const isBatch = item.type === "batch";
            return (
              <div
                key={isBatch ? item.batchId : item._id}
                className={`am-module-card status-${item.status}${isBatch ? " batch-card" : ""}`}
                onClick={() => isBatch ? setActiveBatch(item.items) : setActiveAssignment(item)}
                style={{ animationDelay: `${idx * 0.04}s` }}
              >
                {/* Icon */}
                <div className="am-module-icon">
                  {isBatch ? "📦" : (item.moduleIcon || "📋")}
                </div>

                {/* Info */}
                <div className="am-module-info">
                  <div className="am-module-name">
                    {isBatch ? item.label : item.moduleName}
                    {isBatch && <span className="am-batch-tag" style={{ marginLeft: 10 }}>Bundle</span>}
                  </div>
                  <div className="am-module-meta">
                    {isBatch ? (
                      <span className="am-module-meta-item"><span className="meta-icon">📋</span> {item.formCount} form{item.formCount !== 1 ? "s" : ""}</span>
                    ) : (
                      <span className="am-module-meta-item"><span className="meta-icon">📋</span> {(item.moduleFields || []).length} fields</span>
                    )}
                    <span className="am-module-meta-item"><span className="meta-icon">👤</span> {item.assignedByName || "Admin"}</span>
                    <span className="am-module-meta-item"><span className="meta-icon">📅</span> {new Date(item.createdAt).toLocaleDateString("en-IN")}</span>
                    {!isBatch && item.submittedAt && (
                      <span className="am-module-meta-item"><span className="meta-icon">✅</span> {new Date(item.submittedAt).toLocaleDateString("en-IN")}</span>
                    )}
                  </div>
                </div>

                {/* Status + arrow */}
                <div className="am-module-actions">
                  <StatusBadge status={item.status} />
                  <span className="am-card-arrow">→</span>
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
