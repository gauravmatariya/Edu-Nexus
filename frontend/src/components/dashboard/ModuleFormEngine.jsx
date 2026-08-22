/**
 * ModuleFormEngine.jsx — Enterprise Form Engine (Phase 4)
 *
 * Wraps DynamicForm to add:
 *   ① Draft recovery (sessionStorage detection on mount)
 *   ② useAutosave — 30-second periodic + on-blur saves
 *   ③ Workflow status bar — live status chip + history button
 *   ④ Validation status indicator — error count badge on header
 *   ⑤ Readonly mode — for reviewing Published/Archived records
 *   ⑥ Lifecycle-aware Submit button text (Submit / Resubmit)
 *
 * Props:
 *   module        {object}   — Module document from backend
 *   user          {object}   — { userId, role, username }
 *   existingRecord {object|null} — Pre-populate with an existing ActivityRecord
 *   onSave        (values, recordId) => Promise<void>
 *   onAutosave    (values, recordId) => Promise<recordId|null>
 *   onCancel      () => void
 *   onClear       () => void
 *   showToast     (msg, type?) => void
 */

import React, { useState, useCallback, useRef } from "react";
import { DynamicForm } from "./ModuleManager";
import DraftRecoveryBanner from "../common/DraftRecoveryBanner";
import { useAutosave, checkForDraft, clearDraft } from "../../hooks/useAutosave";

// ── Status chip colours ──────────────────────────────────────────────────────
const STATUS_STYLES = {
  "Draft":           { bg: "rgba(100,116,139,0.2)",  border: "rgba(100,116,139,0.4)",  text: "#94a3b8",  label: "Draft" },
  "Under Review":    { bg: "rgba(59,130,246,0.15)",  border: "rgba(59,130,246,0.4)",   text: "#60a5fa",  label: "Under Review" },
  "Pending Approval":{ bg: "rgba(245,158,11,0.15)",  border: "rgba(245,158,11,0.4)",   text: "#fbbf24",  label: "Pending Approval" },
  "Approved":        { bg: "rgba(16,185,129,0.15)",  border: "rgba(16,185,129,0.4)",   text: "#34d399",  label: "Approved" },
  "Published":       { bg: "rgba(139,92,246,0.15)",  border: "rgba(139,92,246,0.4)",   text: "#a78bfa",  label: "Published" },
  "Archived":        { bg: "rgba(100,116,139,0.12)", border: "rgba(100,116,139,0.25)", text: "#64748b",  label: "Archived" },
  "Rejected":        { bg: "rgba(239,68,68,0.12)",   border: "rgba(239,68,68,0.3)",    text: "#f87171",  label: "Rejected" },
};

function StatusChip({ status }) {
  const s = STATUS_STYLES[status] || STATUS_STYLES["Draft"];
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: "5px",
      padding: "3px 10px", borderRadius: "20px",
      background: s.bg, border: `1px solid ${s.border}`,
      color: s.text, fontSize: "11px", fontWeight: 600,
      letterSpacing: "0.03em", whiteSpace: "nowrap",
    }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: s.text, flexShrink: 0 }} />
      {s.label}
    </span>
  );
}

function AutosaveIndicator({ isSaving, lastSavedAt, saveError }) {
  if (saveError) {
    return (
      <span style={{ fontSize: "11px", color: "#f87171", display: "flex", alignItems: "center", gap: "4px" }}>
        ⚠ Draft save failed
      </span>
    );
  }
  if (isSaving) {
    return (
      <span style={{ fontSize: "11px", color: "#94a3b8", display: "flex", alignItems: "center", gap: "4px" }}>
        <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%",
          border: "2px solid #94a3b8", borderTopColor: "transparent",
          animation: "spin 0.8s linear infinite" }} />
        Saving…
      </span>
    );
  }
  if (lastSavedAt) {
    const ago = Math.round((Date.now() - lastSavedAt) / 1000);
    const label = ago < 5 ? "just now" : ago < 60 ? `${ago}s ago` : `${Math.floor(ago / 60)}m ago`;
    return (
      <span style={{ fontSize: "11px", color: "#64748b" }}>
        ✓ Saved {label}
      </span>
    );
  }
  return null;
}

// ── Workflow status bar — shown above the form ───────────────────────────────
function WorkflowStatusBar({ status, workflowHistory, onViewHistory }) {
  if (!status || status === "Draft") return null;

  const lastEntry = workflowHistory?.length
    ? workflowHistory[workflowHistory.length - 1]
    : null;

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: "10px",
      padding: "10px 16px",
      background: "rgba(15,23,42,0.6)",
      border: "1px solid rgba(51,65,85,0.5)",
      borderRadius: "10px", marginBottom: "14px", flexWrap: "wrap",
    }}>
      <StatusChip status={status} />
      {lastEntry && (
        <span style={{ fontSize: "12px", color: "#64748b", flex: 1 }}>
          {lastEntry.comment ? `"${lastEntry.comment}"` : `By ${lastEntry.actorName || "system"}`}
        </span>
      )}
      {workflowHistory?.length > 0 && (
        <button
          onClick={onViewHistory}
          style={{
            padding: "4px 10px", borderRadius: "6px", fontSize: "11px",
            border: "1px solid rgba(99,102,241,0.3)", background: "rgba(99,102,241,0.08)",
            color: "#818cf8", cursor: "pointer", fontWeight: 500,
          }}
        >
          View History ({workflowHistory.length})
        </button>
      )}
    </div>
  );
}

// ── Revision history drawer ──────────────────────────────────────────────────
function HistoryDrawer({ history, onClose }) {
  if (!history?.length) return null;
  return (
    <div style={{
      position: "fixed", top: 0, right: 0, bottom: 0, width: 380, zIndex: 1100,
      background: "rgba(15,23,42,0.98)", backdropFilter: "blur(16px)",
      borderLeft: "1px solid rgba(51,65,85,0.6)",
      display: "flex", flexDirection: "column",
      boxShadow: "-8px 0 32px rgba(0,0,0,0.4)",
    }}>
      {/* Header */}
      <div style={{
        padding: "18px 20px", borderBottom: "1px solid rgba(51,65,85,0.5)",
        display: "flex", alignItems: "center", justifyContent: "space-between",
      }}>
        <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 700, color: "#e2e8f0" }}>
          📋 Workflow History
        </h3>
        <button onClick={onClose} style={{ background: "none", border: "none", color: "#64748b", fontSize: "20px", cursor: "pointer", lineHeight: 1 }}>×</button>
      </div>

      {/* Timeline */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
        {[...history].reverse().map((entry, i) => {
          const s = STATUS_STYLES[entry.toStatus] || STATUS_STYLES["Draft"];
          const ts = entry.timestamp ? new Date(entry.timestamp).toLocaleString() : "—";
          return (
            <div key={i} style={{ position: "relative", paddingLeft: 24, marginBottom: 20 }}>
              {/* Timeline line */}
              {i < history.length - 1 && (
                <div style={{ position: "absolute", left: 8, top: 18, bottom: -14, width: 2, background: "rgba(51,65,85,0.5)" }} />
              )}
              {/* Dot */}
              <div style={{ position: "absolute", left: 3, top: 4, width: 10, height: 10, borderRadius: "50%", background: s.text }} />
              {/* Content */}
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <StatusChip status={entry.toStatus} />
                  <span style={{ fontSize: "11px", color: "#475569" }}>{ts}</span>
                </div>
                {entry.actorName && (
                  <div style={{ fontSize: "12px", color: "#64748b", marginTop: 4 }}>
                    By <strong style={{ color: "#94a3b8" }}>{entry.actorName}</strong>
                  </div>
                )}
                {entry.comment && (
                  <div style={{
                    marginTop: 6, padding: "6px 10px", borderRadius: 6,
                    background: "rgba(51,65,85,0.3)", fontSize: "12px", color: "#94a3b8",
                    fontStyle: "italic",
                  }}>
                    "{entry.comment}"
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Main ModuleFormEngine ────────────────────────────────────────────────────
export default function ModuleFormEngine({
  module,
  user,
  existingRecord = null,
  onSave,
  onAutosave,
  onCancel,
  onClear,
  showToast,
  onValuesChange,  // optional: called whenever form values change, for parent read
}) {
  const userId = user?.userId || localStorage.getItem("auth_userId");
  const moduleId = module?.moduleId || module?.name;

  // Derive status + workflow history from existingRecord
  const [recordStatus, setRecordStatus]  = useState(existingRecord?.status   || "Draft");
  const [workflowHistory] = useState(existingRecord?._workflowHistory || []);
  const [showHistory,   setShowHistory]   = useState(false);

  // Draft recovery
  const draft = checkForDraft(userId, moduleId);
  const [showDraftBanner, setShowDraftBanner] = useState(!!draft && !existingRecord);
  const [draftValues,     setDraftValues]     = useState(null);

  // Track form values ref so useAutosave can read them
  const formValuesRef = useRef({});
  const getFormValues = useCallback(() => formValuesRef.current, []);

  // useAutosave hook
  const {
    isSaving, lastSavedAt, saveError, markDirty, saveNow,
  } = useAutosave({
    userId,
    moduleId,
    getFormValues,
    existingRecordId: existingRecord?._id || existingRecord?.recordId || null,
    onRecordCreated: (id) => { /* record created via autosave */ },
    enabled: recordStatus === "Draft" || recordStatus === "Rejected",
  });

  // Intercept onAutosave from DynamicForm and track values
  const handleAutosaveIntercepted = useCallback(async (values, recordId) => {
    formValuesRef.current = values;
    markDirty();
    onValuesChange?.(values);  // forward to parent for export
    const result = await onAutosave?.(values, recordId);
    return result;
  }, [onAutosave, markDirty, onValuesChange]);

  // Intercept onSave — update local status after submit
  const handleSaveIntercepted = useCallback(async (values, recordId) => {
    formValuesRef.current = values;
    saveNow(); // ensure final state is flushed
    const result = await onSave?.(values, recordId);
    setRecordStatus("Under Review");
    clearDraft(userId, moduleId);
    return result;
  }, [onSave, saveNow, userId, moduleId]);

  // Draft resume — pass values into DynamicForm via existingRecord shape
  const handleResumeDraft = useCallback(() => {
    if (draft) {
      setDraftValues(draft.draftData || null);
      setShowDraftBanner(false);
    }
  }, [draft]);

  const handleDiscardDraft = useCallback(() => {
    clearDraft(userId, moduleId);
    setShowDraftBanner(false);
  }, [userId, moduleId]);

  // Readonly mode — Published or Archived records cannot be edited
  const isReadonly = ["Published", "Archived"].includes(recordStatus);
  // Resubmit mode — Rejected records need resubmit text
  const isResubmit = recordStatus === "Rejected";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0, position: "relative" }}>
      {/* ── Workflow Status Bar ── */}
      <WorkflowStatusBar
        status={recordStatus}
        workflowHistory={workflowHistory}
        onViewHistory={() => setShowHistory(true)}
      />

      {/* ── Draft Recovery Banner ── */}
      {showDraftBanner && draft && (
        <DraftRecoveryBanner
          savedAt={draft.savedAt}
          onResume={handleResumeDraft}
          onDiscard={handleDiscardDraft}
        />
      )}

      {/* ── Autosave Indicator (top-right status line) ── */}
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6, minHeight: 20 }}>
        <AutosaveIndicator isSaving={isSaving} lastSavedAt={lastSavedAt} saveError={saveError} />
      </div>

      {/* ── Readonly Warning ── */}
      {isReadonly && (
        <div style={{
          padding: "10px 16px", borderRadius: 10, marginBottom: 12,
          background: "rgba(100,116,139,0.12)", border: "1px solid rgba(100,116,139,0.25)",
          fontSize: "13px", color: "#64748b",
        }}>
          🔒 This record is <strong>{recordStatus}</strong> and cannot be edited.
        </div>
      )}

      {/* ── DynamicForm (rendered normally) ── */}
      <DynamicForm
        module={module}
        showToast={showToast}
        onSave={isReadonly ? null : handleSaveIntercepted}
        onAutosave={isReadonly ? null : handleAutosaveIntercepted}
        onCancel={onCancel}
        onClear={onClear}
        initialValues={draftValues || existingRecord?.fields || null}
        readonly={isReadonly}
        submitLabel={isResubmit ? "Resubmit for Review" : "Submit for Review"}
      />

      {/* ── Workflow History Drawer ── */}
      {showHistory && (
        <>
          <div
            onClick={() => setShowHistory(false)}
            style={{ position: "fixed", inset: 0, zIndex: 1099, background: "rgba(0,0,0,0.4)" }}
          />
          <HistoryDrawer history={workflowHistory} onClose={() => setShowHistory(false)} />
        </>
      )}

      {/* Spin animation */}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
