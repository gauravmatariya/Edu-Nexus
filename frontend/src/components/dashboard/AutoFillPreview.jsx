/**
 * AutoFillPreview.jsx — Preview before final save.
 *
 * Displays all fields color-coded:
 *  🟢 Auto Filled (95%+) — green
 *  🟡 Needs Confirmation (80-94%) — amber
 *  🔴 Missing — red, user must fill
 *  🔵 Modified — blue, user changed auto-filled value
 *
 * Users can edit any field before confirming.
 */

import React, { useState, useCallback } from "react";

function getFieldStatus(field, autoFilledMap, modifiedFields) {
  if (modifiedFields.has(field.name)) return "modified";
  const af = autoFilledMap[field.name];
  if (!af) return "missing";
  if (af.confidence >= 95) return "auto";
  if (af.confidence >= 80) return "confirm";
  return "missing";
}

const STATUS_LABELS = {
  auto: "Auto Filled",
  confirm: "Needs Confirmation",
  missing: "Missing",
  modified: "Modified",
};

const STATUS_ICONS = {
  auto: "✅",
  confirm: "⚠️",
  missing: "❌",
  modified: "✏️",
};

export default function AutoFillPreview({
  fields,
  values,
  autoFilledData,
  onValuesChange,
  onConfirm,
  onBack,
  stats,
}) {
  const [modifiedFields] = useState(() => new Set());
  const [confirmedFields, setConfirmedFields] = useState(() => new Set());

  // Build lookup from field name to auto-fill result
  const autoFilledMap = {};
  if (autoFilledData?.autoFilled) {
    for (const af of autoFilledData.autoFilled) {
      autoFilledMap[af.fieldName] = af;
    }
  }

  const handleFieldChange = useCallback((fieldName, newValue) => {
    modifiedFields.add(fieldName);
    onValuesChange(prev => ({ ...prev, [fieldName]: newValue }));
  }, [modifiedFields, onValuesChange]);

  const handleConfirmField = useCallback((fieldName) => {
    setConfirmedFields(prev => new Set(prev).add(fieldName));
  }, []);

  // Count stats
  const autoCount = fields.filter(f => getFieldStatus(f, autoFilledMap, modifiedFields) === "auto").length;
  const confirmCount = fields.filter(f => getFieldStatus(f, autoFilledMap, modifiedFields) === "confirm").length;
  const missingCount = fields.filter(f => getFieldStatus(f, autoFilledMap, modifiedFields) === "missing").length;
  const modifiedCount = fields.filter(f => getFieldStatus(f, autoFilledMap, modifiedFields) === "modified").length;

  return (
    <div className="autofill-preview">
      <div className="autofill-preview-header">
        <h3 className="autofill-preview-title">
          <span className="autofill-preview-sparkle">✨</span>
          Auto Fill Preview
        </h3>
        <p className="autofill-preview-subtitle">
          Review the auto-filled values. You can edit any field before saving.
        </p>
      </div>

      {/* Stats Bar */}
      <div className="autofill-preview-stats">
        {[
          { label: "Auto Filled",  count: autoCount,     color: "#10b981", bg: "rgba(16,185,129,0.12)" },
          { label: "Confirm",      count: confirmCount,  color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
          { label: "Missing",      count: missingCount,  color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
          { label: "Modified",     count: modifiedCount, color: "#3b82f6", bg: "rgba(59,130,246,0.12)" },
        ].map(s => (
          <div key={s.label} className="autofill-stat-chip" style={{ background: s.bg, color: s.color }}>
            <span className="autofill-stat-num">{s.count}</span>
            <span className="autofill-stat-label">{s.label}</span>
          </div>
        ))}
      </div>

      {/* Fields */}
      <div className="autofill-preview-fields">
        {fields.map((field, idx) => {
          const status = getFieldStatus(field, autoFilledMap, modifiedFields);
          const af = autoFilledMap[field.name];
          const isConfirmed = confirmedFields.has(field.name);

          return (
            <div
              key={field.name + idx}
              className={`autofill-preview-field autofill-field-${status} ${isConfirmed ? "confirmed" : ""}`}
            >
              <div className="autofill-field-header">
                <label className="autofill-field-label">
                  {field.label || field.name}
                  {field.required && <span style={{ color: "var(--error)" }}> *</span>}
                </label>
                <div className="autofill-field-badges">
                  <span className={`autofill-status-badge badge-${status}`}>
                    {STATUS_ICONS[status]} {STATUS_LABELS[status]}
                  </span>
                  {af && (
                    <span className="autofill-confidence-badge" title={`Source: ${af.source}`}>
                      {af.confidence}%
                    </span>
                  )}
                </div>
              </div>

              {field.type === "textarea" ? (
                <textarea
                  className="autofill-field-input mm-textarea"
                  value={values[field.name] || ""}
                  onChange={e => handleFieldChange(field.name, e.target.value)}
                  rows={3}
                  placeholder={field.label}
                />
              ) : field.type === "select" ? (
                <select
                  className="autofill-field-input"
                  value={values[field.name] || ""}
                  onChange={e => handleFieldChange(field.name, e.target.value)}
                >
                  <option value="">Select option...</option>
                  {(field.options || []).map(opt => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="autofill-field-input"
                  type={
                    field.type === "number" ? "number"
                    : field.type === "date" ? "date"
                    : field.type === "month" ? "month"
                    : field.type === "email" ? "email"
                    : field.type === "url" ? "url"
                    : "text"
                  }
                  value={values[field.name] || ""}
                  onChange={e => handleFieldChange(field.name, e.target.value)}
                  placeholder={field.label}
                />
              )}

              {/* Source info for auto-filled fields */}
              {af && (
                <div className="autofill-source-info">
                  <span className="autofill-source-label">Source:</span>
                  <span className="autofill-source-value">
                    {af.source === "knowledge_base" ? "Knowledge Base" :
                     af.source === "completed_form" ? "Previous Form" :
                     af.source === "previous_module" ? "Previous Module" :
                     af.source === "archived_history" ? "Archived History" :
                     af.source === "user_profile" ? "User Profile" : af.source}
                    {af.sourceModule ? ` (${af.sourceModule})` : ""}
                  </span>
                </div>
              )}

              {/* Confirm button for amber fields */}
              {status === "confirm" && !isConfirmed && (
                <button
                  type="button"
                  className="autofill-confirm-btn"
                  onClick={() => handleConfirmField(field.name)}
                >
                  ✓ Confirm this value
                </button>
              )}
              {status === "confirm" && isConfirmed && (
                <span className="autofill-confirmed-label">✓ Confirmed</span>
              )}
            </div>
          );
        })}
      </div>

      {/* Actions */}
      <div className="autofill-preview-actions">
        <button type="button" className="btn icon-btn" onClick={onBack}>
          ← Back
        </button>
        <button
          type="button"
          className="btn primary-btn autofill-apply-btn"
          onClick={onConfirm}
        >
          ✨ Apply Auto Fill & Continue
        </button>
      </div>
    </div>
  );
}
