import React, { useState } from "react";
import Modal from "../common/Modal";
import PageHeader from "../common/PageHeader";
import BundleCard from "../common/BundleCard";
import { FORM_ACTIVITY_TYPES } from "../../utilities/activityTypes";
import { fetchRecords, fetchModules } from "../../services/api";
import * as XLSX from "xlsx";

/**
 * ExcelManager — "Data Manager" — three-level navigation:
 *
 *   Level 1  Data Manager      — premium bundle cards (one per saved bundle)
 *   Level 2  Bundle Detail     — module grid for the open bundle + Export Bundle Data
 *   Level 3  Module Form View  — read-only field-level form for a single module
 *
 * Export is ALWAYS scoped to the currently open bundle.
 * Data from different bundles is never mixed.
 */

// ── Converts a raw DB field key to a human-readable label ─────────────────
function formatFieldLabel(key) {
  if (!key || key.startsWith("_")) return null;
  return key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// ── Static section headers (fallback) ─────────────────────────────────────
// eslint-disable-next-line no-unused-vars
const SECTION_HEADERS = {
  "Research Grant": ["Funding Agency","Name of the Scheme","Principal Investigator / Co-Investigator","Project Title","Duration","Project Sanction Date","Funding Agency Type","Details of Collaboration","Details of the research project","Proof Document"],
  "Conference Participation by Faculty / Students": ["Name of the author / Co-author","Title of the paper","Conference Details","National / International","Organizers Details","Dates of the conference","Venue","Proof Document"],
  "Seed Money": ["Project Code","Faculty Name","Name of Sub Department","Name of the Scheme","Principal Investigator / Co-investigator","Project Title","Duration","Project Sanction Date","Project Start Date","Project Completion Date","Total Project Cost","Funding Agency Type","Details of Collaboration","Details of the Research Project","Amount Utilized in Rs","Status of Project","Month & Year","Proof Document"],
  "Research Paper / Conference Paper Publication": ["Name of the author(s)","Title of the Research Article","Name of the Journal","Volume","Issue","Page No.","Month of Publication","Year of Publication","ISSN / ISBN number","Name of Publisher","Indexed in","Published article WebLink","Proof Document"],
  "Book/Book Chapters": ["Name of the author(s)","Title of the book chapter","Name of the book","Volume","Issue","Page No.","Year of Publication","ISSN / ISBN number","Name of Publisher","Published chapter WebLink","Proof Document"],
  "Consultancy": ["Sponsoring agency / Name of the Industry","Names of Principal investigator / Co-investigator","Project title","Duration","Project Start date","Project Completion date","Total Project cost","Sponsoring agency Type","Details of Collaboration","Details of the consultancy project","Proof Document"],
  "Patent Details": ["Inventor(s) name","Applicant name","Title of the patent","Country of filing the patent","Patent Application Number","Patent Application Date","Publication number","Publication date","Patent number","Date of patent","Details of Inventions","Proof Document"],
  "E-Content Developed": ["Teacher's Name","Name of Module developed","Platform","Content Launching Date","Link to the content","Month & Year","Proof Document"],
  "Workshops / Seminar / Symposium / FDP / STTP Organized by the Institute": ["Year","Details of Workshops / Seminar","Number of Participants","Date(s)","Convenor name","Organizing committee details","Sponsoring agency details","Amount Received (INR)","Mode of event","Proof Document"],
  "Fellowships": ["Name of Research fellow","Type of the fellowship","Fellowship Amount (INR)","Year of enrolment","Sponsoring agency","Duration of fellowship","Qualifying exam","Remarks","Proof Document"],
  "Award/Recognitions won by Faculty / Students": ["Name of the Awardee","Name of the Awarding Agency","Date of Award","Award / Recognition Details","Category","Award in the field of","Remarks","Proof Document"],
  "Career Counseling & Guidance": ["Details of program","Date","Activity Conducted","No of students attended / participated","Remarks","Month & Year","Link of Report","Proof Document"],
  "Capacity & Skill Development Programs for Students": ["Details of program","Date","Activity Conducted","No of students attended / participated","Sponsoring Agency","Remarks","Month & Year","Link of Report","Proof Document"],
  "Sports / Events / Competitions / Cultural Programs organized by Department": ["Name of the Event","Type of event","From Date","To Date","No of participants","Online / Offline","Venue","Link of Report","Proof Document"],
  "Professional Development / Administrative Training": ["Employee Code","Name of Teaching / Non Teaching Staff","Teaching / Non Teaching","Name of the Training","Details of training","From","To","No. of participants","Online / Offline","Venue","Proof Document"],
  "Students Qualifying Exams": ["Student Name","Exam (NET/GATE/etc.)","Rank/Score","Proof Document"],
  "Students Undergoing Online Courses": ["Student Roll No","Name of Program","Title of Course","Platform Name","Registration No","From","To","Completed","Credits Transferred","No of students offered Online Courses","Link","Proof Document"],
  "Faculty Development Program Attended by Faculty": ["Name of Faculty who attended","Title of Program","From","To","National / International","Organizer Details","Dates of Conference","Online / Offline","Venue","Proof Document"],
  "Collaboration / MoU": ["Details of Collaborating Organization","Name of Institution / Industry","Date of Signing MoU","Duration of MoU","Scope of MoU","Beneficiary Details","Remarks","Proof Document"],
  "PhD Award": ["Name of the PhD scholar","Name of Guide / Co-Guide","Title of Thesis","Year of Registration","Year of Award of PhD","Subject Areas","Remarks","Proof Document"],
  "Placement Details": ["Batch Size","No of Students Applied","Name of the Company","Academic Year","Number of Students Placed","Maximum Salary Offered","Minimum Salary Offered","Median Salary Offered","Proof Document"],
};

// ── Navigation levels ──────────────────────────────────────────────────────
const VIEW_LIST    = "list";    // Level 1 — bundle list
const VIEW_BUNDLE  = "bundle";  // Level 2 — bundle detail (module grid)
const VIEW_MODULE  = "module";  // Level 3 — read-only module form

function ExcelManager({ onRefresh, showToast }) {
  // ── Navigation state ─────────────────────────────────────────────────────
  const [view,           setView]           = useState(VIEW_LIST);
  const [openBundle,     setOpenBundle]     = useState(null);   // { bundle, modules }
  const [expandedModule, setExpandedModule] = useState(null);   // sectionName string
  const [showExportPicker, setShowExportPicker] = useState(false);

  // ── Data state ───────────────────────────────────────────────────────────
  const [dbRecords,   setDbRecords]   = useState([]);
  const [allModules,  setAllModules]  = useState([]);

  // ── Data loading ─────────────────────────────────────────────────────────
  const loadDbRecords = React.useCallback(() => {
    fetchRecords()
      .then(setDbRecords)
      .catch((err) => console.error("Data Manager fetch error:", err));
  }, []);

  const loadModules = React.useCallback(() => {
    fetchModules()
      .then(setAllModules)
      .catch((err) => console.error("Data Manager modules fetch error:", err));
  }, []);

  React.useEffect(() => {
    loadDbRecords();
    loadModules();
  }, [loadDbRecords, loadModules]);

  // Sync on save / clear events from Add New Module
  React.useEffect(() => {
    const handle = () => { loadDbRecords(); loadModules(); };
    window.addEventListener("records_changed", handle);
    return () => window.removeEventListener("records_changed", handle);
  }, [loadDbRecords, loadModules]);

  // ── Records grouped by module ─────────────────────────────────────────
  const recordsByModule = React.useMemo(() => {
    const map = {};
    dbRecords.forEach(r => {
      const section = r.sheetSection || r.moduleName || "Unknown Module";
      if (!map[section]) map[section] = [];
      const dataFields = r.formFields || r.fields || {};
      const fieldKeys  = Object.keys(dataFields).filter(k => !k.startsWith("_"));
      if (fieldKeys.length === 0) return;
      const hasValue = fieldKeys.some(k => {
        const v = dataFields[k];
        return v !== null && v !== undefined && String(v).trim() !== "";
      });
      if (!hasValue) return;
      map[section].push({ ...dataFields, _id: r._id, _createdAt: r.createdAt });
    });
    // Keep only the latest record per module
    Object.keys(map).forEach(section => {
      if (map[section].length > 1) {
        map[section].sort((a, b) => new Date(a._createdAt || 0) - new Date(b._createdAt || 0));
        map[section] = [map[section][map[section].length - 1]];
      }
    });
    return map;
  }, [dbRecords]);

  // ── Visible modules (only those with saved data) ──────────────────────
  const visibleModules = React.useMemo(() => {
    const result = [];
    const seen   = new Set();
    Object.keys(recordsByModule).forEach(sectionName => {
      const records = recordsByModule[sectionName] || [];
      if (records.length === 0 || seen.has(sectionName)) return;
      seen.add(sectionName);
      let activity = FORM_ACTIVITY_TYPES.find(a => a.sheetSection === sectionName);
      if (!activity) {
        const fieldCount = records[0] ? Object.keys(records[0]).filter(k => k !== "_id").length : 0;
        activity = {
          id: sectionName, sheetSection: sectionName,
          title: sectionName, name: sectionName, icon: "📋",
          fields: Array(fieldCount).fill({ name: "", label: "" }),
        };
      }
      result.push({ activity, records, sectionName });
    });
    return result;
  }, [recordsByModule]);

  const totalRecords = React.useMemo(
    () => visibleModules.reduce((sum, m) => sum + m.records.length, 0),
    [visibleModules]
  );

  // ── Bundle groups ─────────────────────────────────────────────────────
  const bundleGroups = React.useMemo(() => {
    const savedBundles    = JSON.parse(localStorage.getItem("edunexus_bundles")           || "[]");
    const moduleBundleMap = JSON.parse(localStorage.getItem("edunexus_module_bundle_map") || "{}");

    // Build moduleName → moduleId from API data
    const nameToModuleId = {};
    allModules.forEach(m => { if (m.moduleId && m.name) nameToModuleId[m.name] = m.moduleId; });

    // Group visibleModules by bundleId
    const grouped    = {};
    const ungrouped  = [];
    visibleModules.forEach(vm => {
      const moduleId = nameToModuleId[vm.sectionName];
      const bundleId = moduleId ? moduleBundleMap[moduleId] : null;
      if (bundleId) {
        if (!grouped[bundleId]) grouped[bundleId] = [];
        grouped[bundleId].push(vm);
      } else {
        ungrouped.push(vm);
      }
    });

    // Build ordered result — only non-empty bundles
    const result = [];
    savedBundles.forEach(bundle => {
      const items = grouped[bundle.id];
      if (items && items.length > 0) result.push({ bundle, modules: items });
    });

    if (ungrouped.length > 0) {
      result.push({
        bundle: {
          id: "__ungrouped__",
          name: "Other Modules",
          icon: "📋",
          subtitle: "Modules not assigned to a collection",
          accentGrad: "linear-gradient(135deg, #94a3b8, #64748b)",
          accentColor: "#94a3b8",
        },
        modules: ungrouped,
      });
    }
    return result;
  }, [visibleModules, allModules]);

  // Keep openBundle in sync when records refresh while viewing a bundle
  React.useEffect(() => {
    if (openBundle && view === VIEW_BUNDLE) {
      const refreshed = bundleGroups.find(g => g.bundle.id === openBundle.bundle.id);
      if (refreshed) {
        setOpenBundle(refreshed);
      } else {
        // Bundle no longer has data — go back to list
        setView(VIEW_LIST);
        setOpenBundle(null);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundleGroups]);

  // ── getHeaders helper ─────────────────────────────────────────────────
  const getHeaders = React.useCallback((sectionName) => {
    const records    = recordsByModule[sectionName] || [];
    const firstRecord = records[0];
    if (firstRecord && typeof firstRecord === "object") {
      const actualKeys = Object.keys(firstRecord).filter(k => !k.startsWith("_"));
      if (actualKeys.length > 0) {
        const activity  = FORM_ACTIVITY_TYPES.find(a => a.sheetSection === sectionName);
        const labelMap  = {};
        if (activity && activity.fields) activity.fields.forEach(f => { labelMap[f.name] = f.label; });
        return actualKeys.map(k => ({ key: k, label: labelMap[k] || formatFieldLabel(k) || k }));
      }
    }
    const activity = FORM_ACTIVITY_TYPES.find(a => a.sheetSection === sectionName);
    if (activity && activity.fields && activity.fields.length > 0) {
      return activity.fields.map(f => ({ key: f.name, label: f.label }));
    }
    return [];
  }, [recordsByModule]);

  // ── Export helpers ────────────────────────────────────────────────────
  // Exports ONLY the modules belonging to the currently open bundle
  const exportBundle = React.useCallback((format = "xlsx") => {
    if (!openBundle) return;
    const bundleModules = openBundle.modules;

    if (format === "json") {
      const exportData = bundleModules.map(({ sectionName, records }) => ({
        moduleName: sectionName,
        data: records.map(r => { const { _id, _createdAt, ...rest } = r; return rest; }),
      }));
      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url;
      a.download = `${openBundle.bundle.name.replace(/\s+/g, "_")}_Export.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`✅ Exported "${openBundle.bundle.name}" as JSON`);
      return;
    }

    const wb   = XLSX.utils.book_new();
    const rows = [];
    bundleModules.forEach(({ sectionName, records }) => {
      if (records.length === 0) return;
      if (rows.length > 0) rows.push([]);
      rows.push([sectionName]);
      const headers = getHeaders(sectionName);
      rows.push(["Sr. No.", ...headers.map(h => h.label)]);
      records.forEach((record, idx) => {
        rows.push([idx + 1, ...headers.map(h => record[h.key] !== undefined ? record[h.key] : "")]);
      });
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const colWidths = [];
    rows.forEach(row => {
      (row || []).forEach((cell, ci) => {
        const len = cell ? cell.toString().length : 10;
        colWidths[ci] = Math.max(colWidths[ci] || 10, len + 4);
      });
    });
    ws["!cols"] = colWidths.map(w => ({ wch: Math.min(w, 60) }));
    XLSX.utils.book_append_sheet(wb, ws, openBundle.bundle.name.substring(0, 31));

    const safeFileName = `${openBundle.bundle.name.replace(/\s+/g, "_")}_Export`;
    if (format === "csv") {
      XLSX.writeFile(wb, `${safeFileName}.csv`, { bookType: "csv" });
      showToast(`✅ Exported "${openBundle.bundle.name}" as CSV`);
    } else {
      XLSX.writeFile(wb, `${safeFileName}.xlsx`);
      showToast(`✅ Exported "${openBundle.bundle.name}" as XLSX`);
    }
  }, [openBundle, getHeaders, showToast]);

  // ── Navigation helpers ────────────────────────────────────────────────
  const openBundleView = (group) => {
    setOpenBundle(group);
    setView(VIEW_BUNDLE);
    setExpandedModule(null);
  };

  const openModuleView = (sectionName) => {
    setExpandedModule(sectionName);
    setView(VIEW_MODULE);
  };

  const backToList = () => {
    setView(VIEW_LIST);
    setOpenBundle(null);
    setExpandedModule(null);
  };

  const backToBundle = () => {
    setView(VIEW_BUNDLE);
    setExpandedModule(null);
  };

  // ─────────────────────────────────────────────────────────────────────────
  // LEVEL 3 — Module Form View (read-only)
  // ─────────────────────────────────────────────────────────────────────────
  if (view === VIEW_MODULE && expandedModule) {
    const moduleData = visibleModules.find(m => m.sectionName === expandedModule);
    if (!moduleData) { backToBundle(); return null; }
    const { activity, records, sectionName } = moduleData;
    const headers = getHeaders(sectionName);

    return (
      <div className="dm-fullscreen-view animate-fade-in">
        {/* Breadcrumb + header */}
        <div className="form-header-bar" style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center" }}>
          <div style={{ justifySelf: "start", display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              className="btn small-btn"
              onClick={backToBundle}
              style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }}
            >
              ← Back
            </button>
            <span style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
              {openBundle?.bundle?.icon} {openBundle?.bundle?.name}
              <span style={{ margin: "0 6px" }}>›</span>
              {activity.icon} {activity.title}
            </span>
          </div>
          <h2 style={{ justifySelf: "center", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            {activity.icon} {activity.title}
          </h2>
          <div style={{ justifySelf: "end" }}>
            <span className="module-record-badge">{headers.length} fields</span>
          </div>
        </div>

        {/* Read-only records */}
        {records.map((record, ri) => (
          <div key={ri} className="glass-form module-form animate-slide-up" style={{ marginTop: "16px" }}>
            <div className="module-form-header">
              <h3 className="section-title">
                <span className="module-form-icon">{activity.icon}</span> {activity.title}
              </h3>
              <span className="module-record-badge">{headers.length} fields</span>
            </div>
            <div className="input-grid">
              {headers.map((hdr, fi) => {
                const rawRecord   = records[ri] || {};
                const value       = rawRecord[hdr.key];
                const displayValue = value !== undefined && value !== null ? String(value) : "";
                const isLongText  = displayValue.length > 100;
                return (
                  <div className="input-field" key={fi}>
                    <label>{hdr.label}</label>
                    {isLongText ? (
                      <textarea readOnly value={displayValue} rows={3} className="mm-textarea"
                        style={{ cursor: "default", opacity: 0.95, resize: "none" }} />
                    ) : (
                      <input readOnly type="text" value={displayValue} style={{ cursor: "default", opacity: 0.95 }} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {records.length === 0 && (
          <div style={{ padding: "3rem", textAlign: "center", color: "var(--text-secondary)", background: "var(--bg-secondary)", borderRadius: "var(--radius-lg)", border: "1px dashed var(--surface-border)", marginTop: "16px" }}>
            <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>📭</div>
            <p>No records found for this module.</p>
          </div>
        )}
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // LEVEL 2 — Bundle Detail View
  // ─────────────────────────────────────────────────────────────────────────
  if (view === VIEW_BUNDLE && openBundle) {
    const { bundle, modules: bundleModules } = openBundle;
    const bundleRecordCount = bundleModules.reduce((sum, m) => sum + m.records.length, 0);

    return (
      <div className="animate-fade-in">
        {/* Header */}
        <div className="form-header-bar" style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", marginBottom: "24px" }}>
          <div style={{ justifySelf: "start", display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              type="button"
              className="btn small-btn"
              onClick={backToList}
              style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }}
            >
              ← Data Manager
            </button>
          </div>
          <h2 style={{ justifySelf: "center", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span>{bundle.icon}</span> {bundle.name}
          </h2>
          <div style={{ justifySelf: "end", display: "flex", gap: "10px", alignItems: "center" }}>
            <button
              className="btn small-btn"
              onClick={() => { onRefresh(); loadDbRecords(); }}
              style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }}
            >
              ↻ Refresh
            </button>
            <button
              className="btn primary-btn small-btn"
              onClick={() => {
                if (bundleRecordCount === 0) { showToast("No data to export", "error"); return; }
                setShowExportPicker(true);
              }}
              style={{ display: "flex", alignItems: "center", gap: "6px" }}
            >
              📤 Export Bundle Data
            </button>
          </div>
        </div>

        {/* Bundle info strip */}
        <div style={{
          display: "flex", alignItems: "center", gap: "16px",
          padding: "14px 20px", marginBottom: "20px",
          background: "var(--surface)", border: "1px solid var(--surface-border)",
          borderRadius: "var(--radius-lg)",
          borderLeft: `4px solid ${bundle.accentColor || "#6366f1"}`,
        }}>
          <div style={{ fontSize: "2rem" }}>{bundle.icon}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: "1rem", color: "var(--text-primary)" }}>{bundle.name}</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "2px" }}>
              {bundle.subtitle || "Custom Collection"}
            </div>
          </div>
          <span style={{
            background: `${bundle.accentColor || "#6366f1"}15`,
            borderColor: `${bundle.accentColor || "#6366f1"}30`,
            color: bundle.accentColor || "#6366f1",
            border: "1px solid",
            borderRadius: "50px",
            padding: "4px 14px",
            fontSize: "0.78rem",
            fontWeight: 700,
            whiteSpace: "nowrap",
          }}>
            {bundleModules.length} {bundleModules.length === 1 ? "Module" : "Modules"}
          </span>
          <span style={{
            background: "rgba(16,185,129,0.1)",
            border: "1px solid rgba(16,185,129,0.2)",
            color: "#10b981",
            borderRadius: "50px",
            padding: "4px 14px",
            fontSize: "0.78rem",
            fontWeight: 700,
            whiteSpace: "nowrap",
          }}>
            ✓ {bundleRecordCount} record{bundleRecordCount !== 1 ? "s" : ""}
          </span>
        </div>

        {/* Module grid */}
        <div className="module-grid">
          {bundleModules.map(({ activity, records, sectionName }) => {
            const count      = records.length;
            const fieldCount = activity.fields ? activity.fields.length : getHeaders(sectionName).length;
            return (
              <div
                key={activity.id}
                className="module-card"
                onClick={() => openModuleView(sectionName)}
                style={{ cursor: "pointer" }}
              >
                <div className="module-card-icon">{activity.icon}</div>
                <div className="module-card-body">
                  <div className="module-card-title">{activity.title}</div>
                  <div className="module-card-meta">
                    {count} record{count !== 1 ? "s" : ""} · {fieldCount} fields
                  </div>
                </div>
                {count > 0 && <div className="module-card-badge">{count}</div>}
                <div className="module-card-arrow" style={{ fontSize: "1.1rem", color: "var(--text-muted)", opacity: 0.5 }}>›</div>
              </div>
            );
          })}
        </div>

        {/* Export Bundle Picker Modal */}
        {showExportPicker && (
          <Modal onClose={() => setShowExportPicker(false)}>
            <h3>Export Bundle Data</h3>
            <p style={{ color: "var(--text-secondary)", marginBottom: "6px" }}>
              Exporting: <strong>{bundle.icon} {bundle.name}</strong>
            </p>
            <p style={{ color: "var(--text-secondary)", marginBottom: "1.5rem", fontSize: "0.85rem" }}>
              {bundleRecordCount} record{bundleRecordCount !== 1 ? "s" : ""} across {bundleModules.length} module{bundleModules.length !== 1 ? "s" : ""}.
              Only this bundle's data will be exported.
            </p>
            <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
              <button
                className="btn primary-btn"
                style={{ padding: "12px 24px", fontSize: "0.95rem" }}
                onClick={() => { setShowExportPicker(false); exportBundle("xlsx"); }}
              >
                📥 Download .xlsx
              </button>
              <button
                className="btn primary-btn"
                style={{ padding: "12px 24px", fontSize: "0.95rem", background: "#f59e0b", borderColor: "#f59e0b" }}
                onClick={() => { setShowExportPicker(false); exportBundle("csv"); }}
              >
                📥 Download .csv
              </button>
              <button
                className="btn primary-btn"
                style={{ padding: "12px 24px", fontSize: "0.95rem", background: "#10b981", borderColor: "#10b981" }}
                onClick={() => { setShowExportPicker(false); exportBundle("json"); }}
              >
                📥 Download .json
              </button>
            </div>
            <div className="modal-actions" style={{ marginTop: "1.5rem" }}>
              <button className="btn small-btn cancel-btn" onClick={() => setShowExportPicker(false)}>Cancel</button>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // LEVEL 1 — Data Manager (bundle list)
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="animate-fade-in">
      {/* Header */}
      <PageHeader
        icon="📊"
        title="Data Manager"
        subtitle="Select a bundle to view its saved modules and export data."
        accentColor="rgba(139,92,246,0.7)"
        accentGradient="linear-gradient(135deg, #8b5cf6, #a78bfa, #6366f1)"
      >
        <span style={{
          color: "var(--text-primary)", fontSize: "0.85rem",
          background: "rgba(99,102,241,0.08)", padding: "6px 14px",
          borderRadius: "20px", border: "1px solid rgba(99,102,241,0.15)", fontWeight: 600,
        }}>
          {totalRecords} total records
        </span>
        <button
          className="btn small-btn"
          onClick={() => { onRefresh(); loadDbRecords(); loadModules(); }}
          style={{
            background: "var(--bg-secondary)", border: "1px solid var(--surface-border)",
            color: "var(--text-secondary)", padding: "6px 14px",
            borderRadius: "var(--radius-sm)", fontSize: "0.85rem",
          }}
        >
          ↻ Refresh
        </button>
      </PageHeader>

      {/* Empty state */}
      {visibleModules.length === 0 && (
        <div style={{
          padding: "4rem 2rem", textAlign: "center",
          color: "var(--text-secondary)", background: "var(--bg-secondary)",
          borderRadius: "var(--radius-lg)", border: "1px dashed var(--surface-border)",
        }}>
          <div style={{ fontSize: "2.5rem", marginBottom: "1rem" }}>📭</div>
          <h3 style={{ marginBottom: "0.5rem", color: "var(--text-primary)" }}>No Data Yet</h3>
          <p style={{ fontSize: "0.9rem", maxWidth: "380px", margin: "0 auto" }}>
            You haven't submitted any records yet. Use <strong>Add New Module</strong> to fill and save data first.
          </p>
        </div>
      )}

      {/* Bundle cards */}
      {bundleGroups.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          {bundleGroups.map((group) => {
            const { bundle, modules: bundleModules } = group;
            const bundleRecordCount = bundleModules.reduce((sum, m) => sum + m.records.length, 0);

            return (
              <BundleCard
                key={bundle.id}
                icon={bundle.icon}
                title={bundle.name}
                subtitle={
                  bundle.subtitle ||
                  (bundle.isDefault ? "Default Modules" : "Custom Collection")
                }
                moduleCount={bundleModules.length}
                filledCount={bundleRecordCount}
                expanded={false}
                onClick={() => openBundleView(group)}
                accentGrad={bundle.accentGrad  || "linear-gradient(135deg, #6366f1, #8b5cf6)"}
                accentColor={bundle.accentColor || "#6366f1"}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ExcelManager;
