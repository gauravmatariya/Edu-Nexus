import React, { useState } from "react";
import FormField from "../common/FormField";
import { submitBulkActivity, exportActivities } from "../../lib/api";
import { FORM_ACTIVITY_TYPES } from "../../constants/activityTypes";

/**
 * AddDataForm — bulk form showing all activity sections at once.
 *
 * Faculty fill in as many sections as they have data for and submit everything
 * in a single request.
 *
 * Props:
 *  activeFileName - the current export file name
 *  onBack         - () => void navigate back to Excel Manager
 *  onRefresh      - () => void refetch stored data after submit
 *  showToast      - (message, type?) => void
 */
function AddDataForm({ activeFileName, onBack, onRefresh, showToast }) {
  // Common details that apply to all sections
  const [commonData, setCommonData] = useState(() => {
    try {
      return (
        JSON.parse(localStorage.getItem("academicCommonData") || "null") || {
          instituteName: "",
          department: "",
          country: "",
          facultyName: "",
        }
      );
    } catch {
      return { instituteName: "", department: "", country: "", facultyName: "" };
    }
  });

  // Per-section field values keyed by activity.id
  const [formSections, setFormSections] = useState(() => {
    const init = {};
    FORM_ACTIVITY_TYPES.forEach((act) => {
      init[act.id] = {};
      act.fields.forEach((f) => {
        init[act.id][f.name] =
          f.type === "select" && f.options?.length ? f.options[0] : "";
      });
    });
    return init;
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  const handleCommonChange = (e) => {
    const updated = { ...commonData, [e.target.name]: e.target.value };
    setCommonData(updated);
    localStorage.setItem("academicCommonData", JSON.stringify(updated));
  };

  const handleSectionChange = (activityId, fieldName, value) => {
    setFormSections((prev) => ({
      ...prev,
      [activityId]: {
        ...prev[activityId],
        [fieldName]: value,
      },
    }));
  };

  const resetForms = () => {
    const init = {};
    FORM_ACTIVITY_TYPES.forEach((act) => {
      init[act.id] = {};
      act.fields.forEach((f) => {
        init[act.id][f.name] =
          f.type === "select" && f.options?.length ? f.options[0] : "";
      });
    });
    setFormSections(init);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const { instituteName, department, facultyName } = commonData;
    if (!instituteName || !department || !facultyName) {
      showToast(
        "Please fill the required Common Details (Institute, Department, Faculty Name)",
        "error"
      );
      return;
    }

    const parsedData = [];

    FORM_ACTIVITY_TYPES.forEach((activity) => {
      const sectionData = formSections[activity.id];
      if (!sectionData) return;

      const isFilled = Object.values(sectionData).some(
        (val) => val && val.trim() !== ""
      );
      if (!isFilled) return;

      const get = (name) => sectionData[name] || "";

      let orderedValues;

      // Sections with custom column ordering
      if (activity.id === "researchGrant") {
        orderedValues = [
          "", instituteName, facultyName, department,
          get("fundingAgency"), get("schemeName"), get("investigators"),
          get("projectTitle"), get("duration"), get("sanctionDate"), get("agencyType"),
          get("collaborationDetails"), get("projectDetails"),
        ];
      } else if (activity.id === "conference") {
        orderedValues = [
          "", instituteName, department,
          get("authors"), get("paperTitle"), get("conferenceDetails"),
          get("level"), get("organizers"), get("conferenceDates"), get("venue"),
        ];
      } else if (activity.id === "seedMoney") {
        orderedValues = [
          "", get("projectCode"), get("facultyName") || facultyName, get("subDepartment"),
          get("schemeName"), get("investigators"), get("projectTitle"), get("duration"),
          get("sanctionDate"), get("startDate"), get("completionDate"), get("projectCost"),
          get("agencyType"), get("collaborationDetails"), get("projectDetails"),
          get("amountUtilized"), get("projectStatus"), get("monthYear"),
        ];
      } else {
        // Default: timestamp + common fields + activity fields
        orderedValues = [
          new Date().toLocaleString(),
          instituteName,
          department,
          commonData.country || "",
          facultyName,
        ];
        activity.fields.forEach((f) => orderedValues.push(get(f.name)));
      }

      parsedData.push({ section: activity.sheetSection, rows: [orderedValues] });
    });

    if (parsedData.length === 0) {
      showToast("Please fill at least one activity section.", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      await submitBulkActivity(activeFileName || "Default", parsedData);
      showToast("Data submitted successfully!");
      resetForms();
      await onRefresh();
      onBack();
      window.scrollTo({ top: 0, behavior: "smooth" });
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
    <div
      className="dashboard-view animate-fade-in"
      style={{ maxWidth: "900px", margin: "0 auto" }}
    >
      {/* Page header */}
      <div className="form-header-bar">
        <button type="button" className="btn icon-btn" onClick={onBack}>
          ← Back to Dashboard
        </button>
        <h2>Add New Data</h2>
        <div className="active-file-badge">{activeFileName || "Default"}</div>
      </div>

      <form className="glass-form" onSubmit={handleSubmit} style={{ marginBottom: "3rem" }}>
        {/* ── Common Details ── */}
        <div
          className="form-section"
          style={{
            borderBottom: "2px solid var(--border-color)",
            paddingBottom: "2rem",
            marginBottom: "2rem",
          }}
        >
          <h3 className="section-title" style={{ fontSize: "1.4rem" }}>
            Common Details
          </h3>
          <p style={{ color: "var(--text-light)", marginBottom: "1rem", fontSize: "0.9rem" }}>
            These details will be applied generally across the activities you fill below.
          </p>
          <div className="input-grid">
            {[
              { name: "instituteName", label: "Institute Name", placeholder: "e.g. MIT" },
              { name: "department",    label: "Department",     placeholder: "e.g. Computer Science" },
              { name: "facultyName",   label: "Faculty Name",   placeholder: "Your Full Name" },
              { name: "country",       label: "Country",        placeholder: "e.g. India" },
            ].map((field) => (
              <div className="input-field" key={field.name}>
                <label>{field.label}</label>
                <input
                  name={field.name}
                  value={commonData[field.name] || ""}
                  onChange={handleCommonChange}
                  placeholder={field.placeholder}
                />
              </div>
            ))}
          </div>
        </div>

        {/* ── Activity Sections ── */}
        {FORM_ACTIVITY_TYPES.map((activity) => (
          <div
            key={activity.id}
            className="form-section animate-fade-in"
            style={{
              padding: "2rem 1rem",
              background: "rgba(255,255,255,0.4)",
              borderRadius: "12px",
              marginBottom: "2rem",
              border: "1px solid rgba(226,232,240,0.8)",
            }}
          >
            <h3
              className="section-title"
              style={{
                color: "var(--primary-color)",
                marginBottom: "1.2rem",
                paddingBottom: "0.5rem",
                borderBottom: "1px solid var(--border-color)",
              }}
            >
              {activity.title}
            </h3>
            <div className="input-grid">
              {activity.fields.map((field) => (
                <FormField
                  key={field.name}
                  field={field}
                  value={formSections[activity.id]?.[field.name] || ""}
                  onChange={(name, value) =>
                    handleSectionChange(activity.id, name, value)
                  }
                />
              ))}
            </div>
          </div>
        ))}

        {/* Submit / Export */}
        <div
          className="form-actions"
          style={{ gap: "10px", marginTop: "3rem", justifyContent: "flex-end" }}
        >
          <button
            type="button"
            className="btn primary-btn action-btn manage-btn"
            onClick={() => exportActivities(activeFileName || "Default")}
          >
            Export
          </button>
          <button
            type="submit"
            className="btn primary-btn submit-btn"
            disabled={isSubmitting}
            style={{ padding: "0.8rem 2.5rem", fontSize: "1.05rem" }}
          >
            {isSubmitting ? <span className="spinner" /> : "Submit Data"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default AddDataForm;
