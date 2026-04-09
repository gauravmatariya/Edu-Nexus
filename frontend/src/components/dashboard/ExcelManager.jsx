import React, { useState } from "react";
import Modal from "../common/Modal";
import { FORM_ACTIVITY_TYPES } from "../../constants/activityTypes";
import { fetchRecords, createRecord, updateRecord } from "../../lib/api";
import * as XLSX from "xlsx";
import { DynamicForm } from "./ModuleManager";

/**
 * ExcelManager — "Data Manager" module-based data viewer.
 *
 * Shows all default modules as cards. Clicking a card expands it to show
 * all stored records for that module in a read-only table.
 * No file-level grouping — all data across all files is merged per module.
 *
 * Props (from App.js):
 *  storedData      - { [fileName]: { [section]: rows[] } }
 *  activeFileName  - (unused, kept for compatibility)
 *  setActiveFileName - (unused, kept for compatibility)
 *  onOpenAddData   - (unused, kept for compatibility)
 *  onRefresh       - () => void   — refetch storedData
 *  showToast       - (msg, type?) => void
 */
// ── Section template headers (mirrors backend SECTION_TEMPLATE) ──────────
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

const FULL_SECTION_TEMPLATE = {
  "Research Grant": ["Sr. No.","Institute Name","Department Name","Country","Funding Agency","Name of the Scheme","Principal Investigator / Co-Investigator","Project Title","Duration","Project Sanction Date","Funding Agency Type","Details of Collaboration (if any)","Details of the research project","Proof Document"],
  "Conference Participation by Faculty / Students": ["Sr. No.","Institute Name","Department Name","Country","Name of the author / Co-author","Title of the paper","Conference Details","National / International","Organizers Details","Dates of the conference","Venue","Proof Document"],
  "Seed Money": ["Sr. No.","Project Code","Faculty Name","Name of Sub Department","Name of the Scheme","Principal Investigator / Co-investigator","Project Title","Duration","Project Sanction Date","Project Start Date","Project Completion Date","Total Project Cost","Funding Agency Type","Details of Collaboration","Details of the Research Project","Amount Utilized in Rs","Status of Project","Month & Year","Proof Document"],
  "Research Paper / Conference Paper Publication": ["Sr. No.","Institute Name","Department Name","Country","Name of the author(s)","Title of the Research Article","Name of the Journal","Volume","Issue","Page No.","Month of Publication","Year of Publication","ISSN / ISBN number","Name of Publisher","Indexed in","Published article WebLink","Proof Document"],
  "Book/Book Chapters": ["Sr. No.","Institute Name","Department Name","Country","Name of the author(s)","Title of the book chapter","Name of the book","Volume","Issue","Page No.","Year of Publication","ISSN / ISBN number","Name of Publisher","Published chapter WebLink","Proof Document"],
  "Consultancy": ["Sr. No.","Institute Name","Department Name","Country","Sponsoring agency / Name of the Industry","Names of Principal investigator / Co-investigator","Project title","Duration","Project Start date","Project Completion date","Total Project cost","Sponsoring agency Type","Details of Collaboration","Details of the consultancy project","Proof Document"],
  "Patent Details": ["Sr. No.","Institute Name","Department Name","Country","Inventor(s) name","Applicant name","Title of the patent","Country of filing the patent","Patent Application Number","Patent Application Date","Publication number","Publication date","Patent number","Date of patent","Details of Inventions","Proof Document"],
  "E-Content Developed": ["Sr. No.","Institute Name","Department Name","Country","Teacher's Name","Name of Module developed","Platform","Content Launching Date","Link to the content","Month & Year","Proof Document"],
  "Workshops / Seminar / Symposium / FDP / STTP Organized by the Institute": ["Sr. No.","Institute Name","Department Name","Country","Year","Details of Workshops / Seminar","Number of Participants","Date(s)","Convenor name","Organizing committee details","Sponsoring agency details","Amount Received (INR)","Mode of event","Proof Document"],
  "Fellowships": ["Sr. No.","Institute Name","Department Name","Country","Name of Research fellow","Type of the fellowship","Fellowship Amount (INR)","Year of enrolment","Sponsoring agency","Duration of fellowship","Qualifying exam","Remarks","Proof Document"],
  "Award/Recognitions won by Faculty / Students": ["Sr. No.","Institute Name","Department Name","Country","Name of the Awardee","Name of the Awarding Agency","Date of Award","Award / Recognition Details","Category","Award in the field of","Remarks","Proof Document"],
  "Career Counseling & Guidance": ["Sr. No.","Institute Name","Department Name","Country","Details of program","Date","Activity Conducted","No of students attended / participated","Remarks","Month & Year","Link of Report","Proof Document"],
  "Capacity & Skill Development Programs for Students": ["Sr. No.","Institute Name","Department Name","Country","Details of program","Date","Activity Conducted","No of students attended / participated","Sponsoring Agency","Remarks","Month & Year","Link of Report","Proof Document"],
  "Sports / Events / Competitions / Cultural Programs organized by Department": ["Sr. No.","Institute Name","Department Name","Country","Name of the Event","Type of event","From Date","To Date","No of participants","Online / Offline","Venue","Link of Report","Proof Document"],
  "Professional Development / Administrative Training": ["Sr. No.","Institute Name","Department Name","Country","Employee Code","Name of Teaching / Non Teaching Staff","Teaching / Non Teaching","Name of the Training","Details of training","From","To","No. of participants","Online / Offline","Venue","Proof Document"],
  "Students Qualifying Exams": ["Sr. No.","Institute Name","Department Name","Country","Student Name","Exam (NET/GATE/etc.)","Rank/Score","Proof Document"],
  "Students Undergoing Online Courses": ["Sr. No.","Institute Name","Department Name","Country","Student Roll No","Name of Program","Title of Course","Platform Name","Registration No","From","To","Completed","Credits Transferred","No of students offered Online Courses","Link","Proof Document"],
  "Faculty Development Program Attended by Faculty": ["Sr. No.","Institute Name","Department Name","Country","Name of Faculty who attended","Title of Program","From","To","National / International","Organizer Details","Dates of Conference","Online / Offline","Venue","Proof Document"],
  "Collaboration / MoU": ["Sr. No.","Institute Name","Department Name","Country","Details of Collaborating Organization","Name of Institution / Industry","Date of Signing MoU","Duration of MoU","Scope of MoU","Beneficiary Details","Remarks","Proof Document"],
  "PhD Award": ["Sr. No.","Institute Name","Department Name","Country","Name of the PhD scholar","Name of Guide / Co-Guide","Title of Thesis","Year of Registration","Year of Award of PhD","Subject Areas","Remarks","Proof Document"],
  "Placement Details": ["Sr. No.","Institute Name","Department Name","Country","Batch Size","No of Students Applied","Name of the Company","Academic Year","Number of Students Placed","Maximum Salary Offered","Minimum Salary Offered","Median Salary Offered","Proof Document"],
};

function ExcelManager({ storedData, onRefresh, showToast }) {
  const [expandedModule, setExpandedModule] = useState(null); // sheetSection string or null
  const [showExportPicker, setShowExportPicker] = useState(false);
  const [dbRecords, setDbRecords] = useState([]);

  const role = localStorage.getItem("auth_role");
  const isSuperAdmin = role === "super_admin";

  const loadDbRecords = () => {
    fetchRecords().then(setDbRecords).catch(console.error);
  };

  React.useEffect(() => {
    loadDbRecords();
    window.addEventListener("records_changed", loadDbRecords);
    return () => window.removeEventListener("records_changed", loadDbRecords);
  }, [storedData]);

  // ── Helpers ───────────────────────────────────────────────────────────────

  const recordsByModule = React.useMemo(() => {
    const map = {};
    FORM_ACTIVITY_TYPES.forEach(a => {
      map[a.sheetSection] = [];
    });
    
    // Group storedData
    Object.values(storedData || {}).forEach((fileSections) => {
      Object.entries(fileSections || {}).forEach(([section, rows]) => {
         if(!map[section]) map[section] = [];
         map[section].push(...(rows || []));
      });
    });
    
    // Group dbRecords
    dbRecords.forEach(r => {
      const section = r.sheetSection;
      if (!map[section]) map[section] = [];
      const headers = SECTION_HEADERS[section] || [];
      const dataFields = r.formFields || r.fields || {};
      const row = headers.map(h => dataFields[h] !== undefined ? String(dataFields[h]) : "");
      map[section].push(row);
    });
    
    return map;
  }, [storedData, dbRecords]);

  const getModuleRecords = React.useCallback((sheetSection) => {
    return recordsByModule[sheetSection] || [];
  }, [recordsByModule]);

  /** Total record count across ALL modules and files + DB records. */
  const totalRecords = React.useMemo(() => {
    let sum = 0;
    Object.values(recordsByModule).forEach(arr => sum += arr.length);
    return sum;
  }, [recordsByModule]);

  // (SECTION_HEADERS moved to outer scope)

  /** Get display headers for a section. The stored rows don't include
   *  "Sr. No." / "Institute Name" / "Department Name" / "Country" —
   *  those are the fixed columns prepended by the backend template.
   *  The actual user-entered data starts AFTER those 4 fixed columns.
   *  So the headers we use here should match the data the user entered. */
  const getHeaders = React.useCallback((sheetSection) => {
    return SECTION_HEADERS[sheetSection] || [];
  }, []);

  const truncate = (str, max = 40) =>
    str && str.length > max ? str.slice(0, max) + "…" : str || "";

  // ── Export ────────────────────────────────────────────────────────────────

  // (FULL_SECTION_TEMPLATE moved to outer scope)

  const SECTION_ORDER = FORM_ACTIVITY_TYPES.map((a) => a.sheetSection);

  const generateFullExport = (format = "xlsx") => {
    const wb = XLSX.utils.book_new();
    const rows = [];

    SECTION_ORDER.forEach((sectionName) => {
      if (rows.length > 0) rows.push([]);
      rows.push([sectionName]);
      const headers = FULL_SECTION_TEMPLATE[sectionName] || ["Sr. No.", "Data"];
      rows.push(headers);

      const records = getModuleRecords(sectionName);
      if (records.length > 0) {
        records.forEach((record, idx) => rows.push([idx + 1, ...record]));
      } else {
        rows.push([]);
      }
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);

    // Auto fit columns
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

  // ── Toggle expanded module ────────────────────────────────────────────────

  const toggleModule = (sheetSection) => {
    setExpandedModule((prev) => (prev === sheetSection ? null : sheetSection));
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginTop: "4px" }}>
            View stored records across all modules. Data reflects the latest admin changes.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <span
            style={{
              color: "var(--text-light)",
              fontSize: "0.85rem",
              background: "var(--bg-secondary)",
              padding: "4px 12px",
              borderRadius: "20px",
              border: "1px solid var(--surface-border)",
            }}
          >
            {totalRecords} total records
          </span>
          <button
            className="btn small-btn"
            onClick={() => onRefresh()}
            style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)" }}
          >
            ↻ Refresh
          </button>
          <button className="btn primary-btn small-btn" onClick={handleExportClick}>
            📤 Export Full Data
          </button>
        </div>
      </div>

      {/* Module Cards Grid */}
      <div className="module-grid">
        {FORM_ACTIVITY_TYPES.map((activity) => {
          const records = getModuleRecords(activity.sheetSection);
          const count = records.length;
          const isExpanded = expandedModule === activity.sheetSection;
          const headers = getHeaders(activity.sheetSection);

          return (
            <div key={activity.id} style={{ gridColumn: isExpanded ? "1 / -1" : undefined }}>
              {/* Card */}
              <div
                className="module-card"
                onClick={() => toggleModule(activity.sheetSection)}
                style={{
                  cursor: "pointer",
                  borderLeft: isExpanded ? "3px solid var(--primary-color)" : undefined,
                  background: isExpanded ? "var(--bg-secondary)" : undefined,
                }}
              >
                <div className="module-card-icon">{activity.icon}</div>
                <div className="module-card-body">
                  <div className="module-card-title">{activity.title}</div>
                  <div className="module-card-meta">
                    {count} record{count !== 1 ? "s" : ""} · {activity.fields.length} fields
                  </div>
                </div>
                {count > 0 && <div className="module-card-badge">{count}</div>}
                <div className="module-card-arrow" style={{ transform: isExpanded ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}>
                  →
                </div>
              </div>

              {/* Expanded Data Table */}
              {isExpanded && (
                <div style={{ marginTop: "0.5rem", marginBottom: "1rem" }}>
                  <DynamicForm
                    module={{...activity, name: activity.title || activity.name}}
                    role={role}
                    isSuperAdmin={isSuperAdmin}
                    onCancel={() => setExpandedModule(null)}
                    onSave={async (values, fields, editingId) => {
                      if (editingId) {
                        await updateRecord(editingId, { formFields: values });
                        showToast(`✅ ${activity.title} updated successfully`);
                        window.dispatchEvent(new Event("records_changed"));
                        return editingId;
                      } else {
                        const res = await createRecord({
                          moduleName: activity.name || activity.title,
                          sheetSection: activity.sheetSection,
                          formFields: values
                        });
                        console.log("Saved data from Data Manager:", res);
                        showToast(`✅ ${activity.title} saved successfully`);
                        window.dispatchEvent(new Event("records_changed"));
                        return res.record?._id;
                      }
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Export Format Picker Modal ───────────────────────────────────── */}
      {showExportPicker && (
        <Modal onClose={() => setShowExportPicker(false)}>
          <h3>Export All Data</h3>
          <p style={{ color: "var(--text-secondary)", marginBottom: "1.5rem" }}>
            This will export the complete dataset ({totalRecords} records) across all modules into a single file.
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
