import React, { useState } from "react";
import Modal from "../common/Modal";
import PageHeader from "../common/PageHeader";
import BundleCard from "../common/BundleCard";
import { FORM_ACTIVITY_TYPES } from "../../utilities/activityTypes";
import { fetchRecords, fetchModules } from "../../services/api";
import * as XLSX from "xlsx";

/**
 * ExcelManager — "Data Manager" read-only module viewer.
 *
 * ONLY shows modules where the user has saved data via "Add New Module."
 * Clicking a module opens a full-screen read-only form view.
 * No edit/update/delete functionality — strictly read-only.
 * Export only includes visible (data-filled) modules.
 */

// ── Converts a raw DB field key to a human-readable label ─────────────────
// funding_agency         → "Funding Agency"
// principalInvestigator  → "Principal Investigator"
// name_of_the_scheme     → "Name Of The Scheme"
function formatFieldLabel(key) {
  if (!key || key.startsWith("_")) return null; // skip internal keys (_id, _createdAt)
  return key
    .replace(/_/g, " ")                         // snake_case → spaces
    .replace(/([a-z])([A-Z])/g, "$1 $2")        // camelCase → spaces
    .replace(/\b\w/g, (c) => c.toUpperCase());  // Title Case
}

// ── Section template headers ──────────────────────────────────────────────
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

function ExcelManager({ storedData, onRefresh, showToast }) {
  const [expandedModule, setExpandedModule] = useState(null);
  const [showExportPicker, setShowExportPicker] = useState(false);
  const [dbRecords, setDbRecords] = useState([]);
  const [allModules, setAllModules] = useState([]);
  const [expandedBundles, setExpandedBundles] = useState(new Set());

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

  // Initial load
  React.useEffect(() => {
    loadDbRecords();
    loadModules();
  }, [loadDbRecords, loadModules]);

  // Stable listener — registered once, survives storedData changes
  React.useEffect(() => {
    const handleRecordsChanged = () => {
      loadDbRecords();
      loadModules();
    };
    window.addEventListener("records_changed", handleRecordsChanged);
    return () => window.removeEventListener("records_changed", handleRecordsChanged);
  }, [loadDbRecords, loadModules]);

  // ── Build records grouped by module ────────────────────────────────────
  // ONLY uses dbRecords (actual database-saved records from activityrecords collection).
  // storedData (file-based activityStore) is intentionally excluded so that
  // Data Manager shows ONLY modules the user has explicitly saved via
  // "Add New Module → Save Module Data".

  const recordsByModule = React.useMemo(() => {
    const map = {};

    // Group dbRecords (form-saved records) — the SOLE data source
    dbRecords.forEach(r => {
      const section = r.sheetSection || r.moduleName || "Unknown Module";
      if (!map[section]) map[section] = [];
      const dataFields = r.formFields || r.fields || {};

      // Skip records with no actual field data (empty formFields)
      const fieldKeys = Object.keys(dataFields).filter(k => !k.startsWith("_"));
      if (fieldKeys.length === 0) return;

      // Only include if at least one field has a non-empty value
      const hasValue = fieldKeys.some(k => {
        const v = dataFields[k];
        return v !== null && v !== undefined && String(v).trim() !== "";
      });
      if (!hasValue) return;

      map[section].push({ ...dataFields, _id: r._id, _createdAt: r.createdAt });
    });

    // Enforce strictly one (latest) record per module
    Object.keys(map).forEach(section => {
      if (map[section].length > 1) {
        // Sort by createdAt ensuring we pick the most recent
        map[section].sort((a, b) => new Date(a._createdAt || 0) - new Date(b._createdAt || 0));
        map[section] = [map[section][map[section].length - 1]];
      }
    });

    return map;
  }, [dbRecords]);

  // ── Only modules with data ──────────────────────────────────────────────

  const visibleModules = React.useMemo(() => {
    const result = [];
    const seen = new Set();

    // Go through all sections that have records
    Object.keys(recordsByModule).forEach((sectionName) => {
      const records = recordsByModule[sectionName] || [];
      if (records.length === 0) return; // Skip empty modules

      if (seen.has(sectionName)) return;
      seen.add(sectionName);

      let activity = FORM_ACTIVITY_TYPES.find(a => a.sheetSection === sectionName);
      if (!activity) {
        // If it's a custom module or unknown, create a placeholder activity
        const fieldCount = records[0] ? Object.keys(records[0]).filter(k => k !== '_id').length : 0;
        activity = {
          id: sectionName,
          sheetSection: sectionName,
          title: sectionName,
          name: sectionName,
          icon: "📋",
          fields: Array(fieldCount).fill({ name: "", label: "" }),
        };
      }

      result.push({ activity, records, sectionName });
    });

    return result;
  }, [recordsByModule]);

  const totalRecords = React.useMemo(() => {
    return visibleModules.reduce((sum, m) => sum + m.records.length, 0);
  }, [visibleModules]);

  // ── Bundle-grouped structure ────────────────────────────────────────────
  // Reads bundle definitions + module→bundle map from localStorage,
  // uses allModules (from fetchModules) to bridge moduleName→moduleId→bundleId,
  // and groups visibleModules by bundle. Empty bundles are excluded.
  const bundleGroups = React.useMemo(() => {
    // 1. Read bundle definitions from localStorage
    const savedBundles = JSON.parse(localStorage.getItem("edunexus_bundles") || "[]");
    // 2. Read module→bundle mapping (moduleId → bundleId)
    const moduleBundleMap = JSON.parse(localStorage.getItem("edunexus_module_bundle_map") || "{}");

    // 3. Build moduleName → moduleId lookup from fetched modules
    const nameToModuleId = {};
    allModules.forEach(m => {
      if (m.moduleId && m.name) {
        nameToModuleId[m.name] = m.moduleId;
      }
    });

    // 4. Group visibleModules by bundleId
    const grouped = {};   // bundleId → [visibleModule, ...]
    const ungrouped = []; // modules not in any bundle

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

    // 5. Build ordered result — only bundles that contain saved data
    const result = [];
    savedBundles.forEach(bundle => {
      const items = grouped[bundle.id];
      if (items && items.length > 0) {
        result.push({ bundle, modules: items });
      }
    });

    // 6. Append ungrouped modules as "Other Modules" if any exist
    if (ungrouped.length > 0) {
      result.push({
        bundle: {
          id: "__ungrouped__",
          name: "Other Modules",
          icon: "📋",
          subtitle: "Modules not in a collection",
          accentGrad: "linear-gradient(135deg, #94a3b8, #64748b)",
          accentColor: "#94a3b8",
        },
        modules: ungrouped,
      });
    }

    return result;
  }, [visibleModules, allModules]);

  // ── Auto-expand all bundles that have data ──────────────────────────────
  React.useEffect(() => {
    if (bundleGroups.length > 0 && expandedBundles.size === 0) {
      setExpandedBundles(new Set(bundleGroups.map(bg => bg.bundle.id)));
    }
  }, [bundleGroups, expandedBundles.size]);

  const toggleBundle = React.useCallback((bundleId) => {
    setExpandedBundles(prev => {
      const next = new Set(prev);
      if (next.has(bundleId)) next.delete(bundleId);
      else next.add(bundleId);
      return next;
    });
  }, []);

  const getHeaders = React.useCallback((sectionName) => {
    const records = recordsByModule[sectionName] || [];
    const firstRecord = records[0];

    // 1. If we have an actual saved record, derive keys from it.
    //    Then try to match each key to a FORM_ACTIVITY_TYPES field for a nice label,
    //    otherwise format the key itself.
    if (firstRecord && typeof firstRecord === "object") {
      const actualKeys = Object.keys(firstRecord).filter(k => !k.startsWith("_"));
      if (actualKeys.length > 0) {
        // Build a key→label map from FORM_ACTIVITY_TYPES for this section
        const activity = FORM_ACTIVITY_TYPES.find(a => a.sheetSection === sectionName);
        const labelMap = {};
        if (activity && activity.fields) {
          activity.fields.forEach(f => { labelMap[f.name] = f.label; });
        }
        return actualKeys.map(k => ({
          key: k,
          label: labelMap[k] || formatFieldLabel(k) || k,
        }));
      }
    }

    // 2. Fallback: use static FORM_ACTIVITY_TYPES schema
    const activity = FORM_ACTIVITY_TYPES.find(a => a.sheetSection === sectionName);
    if (activity && activity.fields && activity.fields.length > 0) {
      return activity.fields.map(f => ({ key: f.name, label: f.label }));
    }

    return [];
  }, [recordsByModule]);

  // ── Export (only visible modules with data) ────────────────────────────

  const generateFullExport = (format = "xlsx") => {
    if (format === "json") {
      const exportData = [];
      visibleModules.forEach(({ sectionName, records }) => {
        if (records.length > 0) {
          exportData.push({ moduleName: sectionName, data: records.map(r => { const { _id, ...rest } = r; return rest; }) });
        }
      });
      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Data_Manager_Export.json`;
      link.click();
      URL.revokeObjectURL(url);
      showToast("✅ Exported all data as JSON");
      return;
    }

    const wb = XLSX.utils.book_new();
    const rows = [];

    visibleModules.forEach(({ sectionName, records }) => {
      if (records.length === 0) return;

      if (rows.length > 0) rows.push([]);
      rows.push([sectionName]);
      const actualHeaders = getHeaders(sectionName);
      rows.push(["Sr. No.", ...actualHeaders.map(h => h.label)]);

      records.forEach((record, idx) => {
        const rowVals = actualHeaders.map(h => record[h.key] !== undefined ? record[h.key] : "");
        rows.push([idx + 1, ...rowVals]);
      });
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);

    const colWidths = [];
    rows.forEach((row) => {
      (row || []).forEach((cell, ci) => {
        const len = cell ? cell.toString().length : 10;
        colWidths[ci] = Math.max(colWidths[ci] || 10, len + 4);
      });
    });
    ws["!cols"] = colWidths.map((w) => ({ wch: Math.min(w, 60) }));

    XLSX.utils.book_append_sheet(wb, ws, "All Data");

    const safeFileName = "Data_Manager_Export";
    if (format === "csv") {
      XLSX.writeFile(wb, `${safeFileName}.csv`, { bookType: "csv" });
      showToast("✅ Exported all data as CSV");
    } else {
      XLSX.writeFile(wb, `${safeFileName}.xlsx`);
      showToast("✅ Exported all data as XLSX");
    }
  };

  const handleExportClick = () => {
    if (totalRecords === 0) {
      showToast("No data to export", "error");
      return;
    }
    setShowExportPicker(true);
  };

  const exportSingleModule = (format = "xlsx") => {
    if (!expandedModule) return;
    const moduleData = visibleModules.find(m => m.sectionName === expandedModule);
    if (!moduleData || moduleData.records.length === 0) {
      showToast("No data to export", "error");
      return;
    }

    const { records, sectionName } = moduleData;
    
    if (format === "json") {
      const exportData = [{
        moduleName: sectionName,
        data: records.map(r => { const { _id, _createdAt, ...rest } = r; return rest; })
      }];
      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${sectionName.replace(/\s+/g, "_")}_Export.json`;
      link.click();
      URL.revokeObjectURL(url);
      showToast("✅ Exported module as JSON");
      return;
    }

    const actualHeaders = getHeaders(sectionName);
    const rows = [
      [sectionName],
      ["Sr. No.", ...actualHeaders.map(h => h.label)]
    ];
    
    records.forEach((record, idx) => {
      const rowVals = actualHeaders.map(h => record[h.key] !== undefined ? record[h.key] : "");
      rows.push([idx + 1, ...rowVals]);
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);

    const colWidths = [];
    rows.forEach((row) => {
      (row || []).forEach((cell, ci) => {
        const len = cell ? cell.toString().length : 10;
        colWidths[ci] = Math.max(colWidths[ci] || 10, len + 4);
      });
    });
    ws["!cols"] = colWidths.map((w) => ({ wch: Math.min(w, 60) }));

    XLSX.utils.book_append_sheet(wb, ws, "Module Data");

    const safeFileName = `${sectionName.replace(/\s+/g, "_")}_Export`;
    if (format === "csv") {
      XLSX.writeFile(wb, `${safeFileName}.csv`, { bookType: "csv" });
      showToast(`✅ Exported ${sectionName} as CSV`);
    } else {
      XLSX.writeFile(wb, `${safeFileName}.xlsx`);
      showToast(`✅ Exported ${sectionName} as XLSX`);
    }
  };

  // ── Expanded module: full-screen read-only form view ───────────────────

  if (expandedModule) {
    const moduleData = visibleModules.find(m => m.sectionName === expandedModule);
    if (!moduleData) {
      setExpandedModule(null);
      return null;
    }
    const { activity, records, sectionName } = moduleData;
    const headers = getHeaders(sectionName);

    return (
      <div className="dm-fullscreen-view animate-fade-in">
        {/* Header */}
        <div className="form-header-bar" style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center" }}>
          <div style={{ justifySelf: "start" }}>
            <button
              type="button"
              className="btn small-btn"
              onClick={() => setExpandedModule(null)}
              style={{
                background: "var(--bg-secondary)",
                border: "1px solid var(--surface-border)",
                color: "var(--text-secondary)",
                padding: "8px 16px",
                borderRadius: "var(--radius-sm)",
                fontSize: "0.88rem",
              }}
            >
              ← Back to Modules
            </button>
          </div>
          <h2 style={{ justifySelf: "center", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            {activity.icon} {activity.title}
          </h2>
          <div style={{ justifySelf: "end", display: "flex", gap: "12px", alignItems: "center" }}>
            <span className="module-record-badge" style={{ padding: "4px 10px", background: "rgba(99,102,241,0.1)", color: "var(--primary-color)", borderRadius: "12px", fontSize: "0.85rem", fontWeight: 600 }}>
              {headers.length} fields
            </span>
            <button 
              className="btn primary-btn small-btn" 
              onClick={() => exportSingleModule("xlsx")}
              style={{ display: "flex", alignItems: "center", gap: "6px", boxShadow: "0 2px 8px rgba(99,102,241,0.2)" }}
            >
              📤 Export Data
            </button>
          </div>
        </div>

        {/* Read-only form container */}
        {records.map((record, ri) => (
          <div key={ri} className="glass-form module-form animate-slide-up" style={{ marginTop: "16px", position: "relative" }}>
            <div className="module-form-header">
              <h3 className="section-title">
                <span className="module-form-icon">{activity.icon}</span> {activity.title}
              </h3>
              <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                <span className="module-record-badge">{headers.length} fields</span>
              </div>
            </div>

                    {/* Read-only fields grid */}
            <div className="input-grid">
              {headers.map((hdr, fi) => {
                // Exact key lookup ensures ALL fields present in DB map dynamically to the UI.
                const rawRecord = records[ri] || {};
                let value = rawRecord[hdr.key];

                const displayValue = value !== undefined && value !== null ? String(value) : "";
                const isLongText = displayValue.length > 100;

                return (
                  <div className="input-field" key={fi}>
                    <label>{hdr.label}</label>
                    {isLongText ? (
                      <textarea
                        readOnly
                        value={displayValue}
                        rows={3}
                        className="mm-textarea"
                        style={{ cursor: "default", opacity: 0.95, resize: "none" }}
                      />
                    ) : (
                      <input
                        readOnly
                        type="text"
                        value={displayValue}
                        style={{ cursor: "default", opacity: 0.95 }}
                      />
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

  // ── Main module grid view ──────────────────────────────────────────────

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <PageHeader
        icon="📊"
        title="Data Manager"
        subtitle="View stored records across all modules. Data reflects the latest admin changes."
        accentColor="rgba(139,92,246,0.7)"
        accentGradient="linear-gradient(135deg, #8b5cf6, #a78bfa, #6366f1)"
      >
        <span
          style={{
            color: "var(--text-primary)",
            fontSize: "0.85rem",
            background: "rgba(99,102,241,0.08)",
            padding: "6px 14px",
            borderRadius: "20px",
            border: "1px solid rgba(99,102,241,0.15)",
            fontWeight: 600,
          }}
        >
          {totalRecords} total records
        </span>
        <button
          className="btn small-btn"
          onClick={() => { onRefresh(); loadDbRecords(); }}
          style={{
            background: "var(--bg-secondary)",
            border: "1px solid var(--surface-border)",
            color: "var(--text-secondary)",
            padding: "6px 14px",
            borderRadius: "var(--radius-sm)",
            fontSize: "0.85rem",
          }}
        >
          ↻ Refresh
        </button>
        <button className="btn primary-btn small-btn" onClick={handleExportClick}>
          📤 Export Full Data
        </button>
      </PageHeader>

      {/* Module Cards — Bundle-Grouped View */}
      {visibleModules.length === 0 && (
        <div style={{ padding: "3rem", textAlign: "center", color: "var(--text-secondary)", background: "var(--bg-secondary)", borderRadius: "var(--radius-lg)", border: "1px dashed var(--surface-border)" }}>
          <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>📭</div>
          <h3 style={{ marginBottom: "0.5rem" }}>No Data Yet</h3>
          <p>You haven't submitted any records. Use "Add New Module" to fill and save data first.</p>
        </div>
      )}

      {bundleGroups.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {bundleGroups.map((group) => {
            const { bundle, modules: bundleModules } = group;
            const isExpanded = expandedBundles.has(bundle.id);

            return (
              <BundleCard
                key={bundle.id}
                icon={bundle.icon}
                title={bundle.name}
                subtitle={bundle.subtitle || (bundle.isDefault ? "Default Modules" : "Custom Collection")}
                moduleCount={bundleModules.length}
                expanded={isExpanded}
                onToggle={() => toggleBundle(bundle.id)}
                accentGrad={bundle.accentGrad || "linear-gradient(135deg, #6366f1, #8b5cf6)"}
                accentColor={bundle.accentColor || "#6366f1"}
              >
                <div className="module-grid">
                  {bundleModules.map(({ activity, records, sectionName }) => {
                    const count = records.length;
                    const fieldCount = activity.fields ? activity.fields.length : getHeaders(sectionName).length;

                    return (
                      <div
                        key={activity.id}
                        className="module-card"
                        onClick={() => setExpandedModule(sectionName)}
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
                        <div className="module-card-arrow">—</div>
                      </div>
                    );
                  })}
                </div>
              </BundleCard>
            );
          })}
        </div>
      )}

      {/* ── Export Format Picker Modal ───────────────────────────────────── */}
      {showExportPicker && (
        <Modal onClose={() => setShowExportPicker(false)}>
          <h3>Export All Data</h3>
          <p style={{ color: "var(--text-secondary)", marginBottom: "1.5rem" }}>
            This will export the complete dataset ({totalRecords} records) across {visibleModules.length} module{visibleModules.length !== 1 ? "s" : ""} into a single file.
          </p>
          <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
            <button
              className="btn primary-btn"
              style={{ padding: "12px 28px", fontSize: "1rem" }}
              onClick={() => { setShowExportPicker(false); generateFullExport("xlsx"); }}
            >
              📥 Download .xlsx
            </button>
            <button
              className="btn primary-btn"
              style={{ padding: "12px 28px", fontSize: "1rem", background: "#f59e0b", borderColor: "#f59e0b" }}
              onClick={() => { setShowExportPicker(false); generateFullExport("csv"); }}
            >
              📥 Download .csv
            </button>
            <button
              className="btn primary-btn"
              style={{ padding: "12px 28px", fontSize: "1rem", background: "#10b981", borderColor: "#10b981" }}
              onClick={() => { setShowExportPicker(false); generateFullExport("json"); }}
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

export default ExcelManager;
