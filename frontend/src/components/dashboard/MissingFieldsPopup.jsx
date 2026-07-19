/**
 * MissingFieldsPopup.jsx — Shows only the fields that AI couldn't fill.
 *
 * After auto-fill completes, this popup shows the missing fields
 * (e.g., ORCID, Patent Number) so the user fills only what's needed.
 */

import React from "react";
import Portal from "../common/Portal";

export default function MissingFieldsPopup({ missingFields, values, onValueChange, onClose, onDone }) {
  if (!missingFields || missingFields.length === 0) return null;

  return (
    <Portal>
    <div className="autofill-missing-overlay" onClick={onClose}>
      <div className="autofill-missing-popup" onClick={e => e.stopPropagation()}>
        <div className="autofill-missing-header">
          <div className="autofill-missing-icon-wrap">
            <span className="autofill-missing-icon">📝</span>
          </div>
          <h3 className="autofill-missing-title">Missing Information</h3>
          <p className="autofill-missing-subtitle">
            The AI couldn&#39;t find values for {missingFields.length} field{missingFields.length !== 1 ? "s" : ""}.
            Please fill them below.
          </p>
        </div>

        <div className="autofill-missing-fields">
          {missingFields.map((field, idx) => (
            <div key={field.fieldName + idx} className="autofill-missing-field">
              <label className="autofill-missing-label">
                {field.fieldLabel || field.fieldName}
              </label>
              {field.fieldType === "textarea" ? (
                <textarea
                  className="autofill-missing-input mm-textarea"
                  value={values[field.fieldName] || ""}
                  onChange={e => onValueChange(field.fieldName, e.target.value)}
                  rows={2}
                  placeholder={`Enter ${field.fieldLabel || field.fieldName}...`}
                />
              ) : (
                <input
                  className="autofill-missing-input"
                  type={
                    field.fieldType === "number" ? "number"
                    : field.fieldType === "date" ? "date"
                    : field.fieldType === "email" ? "email"
                    : field.fieldType === "url" ? "url"
                    : "text"
                  }
                  value={values[field.fieldName] || ""}
                  onChange={e => onValueChange(field.fieldName, e.target.value)}
                  placeholder={`Enter ${field.fieldLabel || field.fieldName}...`}
                />
              )}
            </div>
          ))}
        </div>

        <div className="autofill-missing-actions">
          <button type="button" className="btn icon-btn" onClick={onClose}>
            Skip for Now
          </button>
          <button type="button" className="btn primary-btn small-btn" onClick={onDone}>
            ✓ Done — Continue to Form
          </button>
        </div>
      </div>
    </div>
    </Portal>
  );
}
