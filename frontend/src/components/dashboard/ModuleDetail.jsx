import React, { useState } from "react";
import FormField from "../common/FormField";
import { submitBulkActivity } from "../../services/api";

/**
 * ModuleDetail — single activity module.
 * Shows a data-entry form for the selected activity type and a record count badge.
 *
 * Props:
 *  activity       - one entry from ACTIVITY_TYPES
 *  storedData     - the full storedData object (to calculate record counts)
 *  activeFileName - the current export file name
 *  onBack         - () => void  navigate back to module grid
 *  onRefresh      - () => void  refetch stored data after submit
 *  showToast      - (message, type?) => void
 */
function ModuleDetail({
  activity,
  storedData,
  activeFileName,
  onBack,
  onRefresh,
  showToast,
}) {
  // Initialise form data from the activity field definitions
  const initForm = () => {
    const data = {};
    activity.fields.forEach((f) => {
      data[f.name] =
        f.type === "select" && f.options?.length ? f.options[0] : "";
    });
    return data;
  };

  const [formData,    setFormData]    = useState(initForm);
  const [isSubmitting,setIsSubmitting]= useState(false);

  // Count stored records for this module's sheet section
  const recordCount = Object.values(storedData).reduce((sum, fileData) => {
    return sum + ((fileData[activity.sheetSection] || []).length);
  }, 0);

  const handleChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;

    // Check at least one field has a value
    const isFilled = Object.values(formData).some(
      (v) => v && v.toString().trim() !== ""
    );
    if (!isFilled) {
      showToast("Please fill in at least one field.", "error");
      return;
    }

    // Check required fields
    const missing = activity.fields.find(
      (f) => f.required && (!formData[f.name] || formData[f.name].toString().trim() === "")
    );
    if (missing) {
      showToast(`Please fill required field: ${missing.label}`, "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const orderedValues = activity.fields.map((f) => formData[f.name] || "");
      const fileName = activeFileName || "Default";

      await submitBulkActivity(fileName, [
        { section: activity.sheetSection, rows: [orderedValues] },
      ]);

      showToast(`${activity.title} record added successfully!`);
      setFormData(initForm()); // reset form
      await onRefresh();
    } catch (err) {
      showToast(
        "Submission failed: " + (err.response?.data?.error || err.message),
        "error"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="module-detail animate-fade-in">
      <div className="glass-form module-form">
        {/* Header */}
        <div className="module-form-header">
          <h3 className="section-title">
            <span className="module-form-icon">{activity.icon}</span>{" "}
            Add {activity.title}
          </h3>
          <span className="module-record-badge">{recordCount} records</span>
        </div>

        {activity.fields.length === 0 ? (
          <p style={{ color: "var(--text-light)", textAlign: "center", padding: "2rem" }}>
            This module does not have input fields.
          </p>
        ) : (
          <>
            <div className="input-grid">
              {activity.fields.map((field) => (
                <FormField
                  key={field.name}
                  field={field}
                  value={formData[field.name] || ""}
                  onChange={handleChange}
                />
              ))}
            </div>

            <div className="module-form-actions">
              <button
                type="button"
                className="btn small-btn cancel-btn"
                onClick={() => setFormData(initForm())}
              >
                Clear Form
              </button>
              <button
                type="button"
                className="btn primary-btn module-submit-btn"
                disabled={isSubmitting}
                onClick={handleSubmit}
              >
                {isSubmitting ? <span className="spinner" /> : "＋ Add Data"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default ModuleDetail;
