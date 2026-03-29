import React, { useState, useRef } from "react";
import Modal from "../common/Modal";
import ModuleDetail from "./ModuleDetail";
import StoredDataTable from "./StoredDataTable";
import { importExcel, submitBulkActivity } from "../../lib/api";
import { FORM_ACTIVITY_TYPES } from "../../constants/activityTypes";
import * as XLSX from "xlsx";

/**
 * ExcelManager — main dashboard view.
 *
 * Three sub-states managed internally:
 *  1. Module grid (default)   — shows all activity type cards + stored data table
 *  2. Module detail           — shows form + records for one selected activity
 *  3. Parsed Excel review     — shown after importing an Excel file
 *
 * Props:
 *  storedData     - { [fileName]: { [section]: rows[] } }
 *  activeFileName - string
 *  setActiveFileName - (name) => void
 *  onOpenAddData  - () => void   navigate to bulk add-data form
 *  onRefresh      - () => void   refetch storedData
 *  showToast      - (msg, type?) => void
 */
function ExcelManager({
  storedData,
  activeFileName,
  setActiveFileName,
  onOpenAddData,
  onRefresh,
  showToast,
}) {
  const [activeModule,    setActiveModule]    = useState(null);  // activity object | null
  const [parsedExcelData, setParsedExcelData] = useState(null);  // { fileName, sections }
  const [isImporting,     setIsImporting]     = useState(false);
  const [isSubmitting,    setIsSubmitting]    = useState(false);
  const [showExportPicker,setShowExportPicker]= useState(false);

  const excelInputRef = useRef(null);

  // ---------------------------------------------------------------------------
  // Derived values
  // ---------------------------------------------------------------------------
  const fileNames = Object.keys(storedData);

  const totalRecords = fileNames.reduce((sum, fn) => {
    return (
      sum +
      Object.values(storedData[fn] || {}).reduce(
        (s, rows) => s + (rows || []).length,
        0
      )
    );
  }, 0);

  const getSectionRecordCount = (sectionName) => {
    return fileNames.reduce((sum, fn) => {
      return sum + ((storedData[fn]?.[sectionName] || []).length);
    }, 0);
  };

  // Flatten storedData for the StoredDataTable component
  const flatSections = fileNames.flatMap((fn) =>
    Object.entries(storedData[fn] || {})
      .filter(([, rows]) => (rows || []).length > 0)
      .flatMap(([sec, rows]) =>
        rows.map((row, idx) => ({ fileName: fn, section: sec, index: idx, row }))
      )
  );

  // ---------------------------------------------------------------------------
  // Import
  // ---------------------------------------------------------------------------
  const handleImportExcel = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setIsImporting(true);
    try {
      const data = await importExcel(file);
      showToast(data.message || "File parsed successfully");
      if (data.fileName) setActiveFileName(data.fileName);
      setParsedExcelData({ fileName: data.fileName, sections: data.parsedData });
    } catch (err) {
      showToast(
        "Import failed: " + (err.response?.data?.error || err.message),
        "error"
      );
    } finally {
      setIsImporting(false);
      if (excelInputRef.current) excelInputRef.current.value = "";
    }
  };

  // ---------------------------------------------------------------------------
  // Export — client-side XLSX generation from storedData already in state
  // ---------------------------------------------------------------------------

  // Section column headers (mirrors SECTION_TEMPLATE on the backend)
  const SECTION_TEMPLATE = {
    "Research Grant": ["Sr. No.","Institute Name","Department Name","Country","Funding Agency","Name of the Scheme","Principal Investigator / Co-Investigator","Project Title","Duration","Project Sanction Date","Funding Agency Type","Details of Collaboration (if any)","Details of the research project","Proof Document"],
    "Conference Participation by Faculty / Students": ["Sr. No.","Institute Name","Department Name","Country","Name of the author / Co-author","Title of the paper","Conference Details","National / International","Organizers Details","Dates of the conference","Venue","Proof Document"],
    "Seed Money": ["Sr. No.","Project Code","Faculty Name","Name of Sub Department","Name of the Scheme","Principal Investigator / Co-investigator","Project Title","Duration","Project Sanction Date","Project Start Date","Project Completion Date","Total Project Cost","Funding Agency Type","Details of Collaboration","Details of the Research Project","Amount Utilized in Rs","Status of Project","Month & Year","Proof Document"],
    "Research Paper / Conference Paper Publication": ["Sr. No.","Institute Name","Department Name","Country","Name of the author(s)","Title of the Research Article","Name of the Journal","Volume","Issue","Page No.","Month of Publication","Year of Publication","ISSN / ISBN number","Name of Publisher","Indexed in","Published article WebLink","Proof Document"],
    "Book/Book Chapters": ["Sr. No.","Institute Name","Department Name","Country","Name of the author(s)","Title of the book chapter","Name of the book","Volume","Issue","Page No.","Year of Publication","ISSN / ISBN number","Name of Publisher","Published chapter WebLink","Proof Document"],
  };
  const SECTION_ORDER = FORM_ACTIVITY_TYPES.map((a) => a.sheetSection);

  const generateAndDownloadExcel = (fileName) => {
    const fileData = storedData[fileName] || {};
    const wb       = XLSX.utils.book_new();
    const rows     = [];

    SECTION_ORDER.forEach((sectionName) => {
      if (rows.length > 0) rows.push([]);
      rows.push([sectionName]);
      const headers = SECTION_TEMPLATE[sectionName] || ["Sr. No.", "Data"];
      rows.push(headers);

      const records = fileData[sectionName] || [];
      if (records.length > 0) {
        records.forEach((record, idx) => rows.push([idx + 1, ...record]));
      } else {
        rows.push([]);
      }
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);

    // Auto column widths
    const colWidths = [];
    rows.forEach((row) => {
      (row || []).forEach((cell, ci) => {
        const len = cell ? cell.toString().length : 10;
        colWidths[ci] = Math.max(colWidths[ci] || 10, len + 4);
      });
    });
    ws["!cols"] = colWidths.map((w) => ({ wch: Math.min(w, 60) }));

    XLSX.utils.book_append_sheet(wb, ws, "UFAMS Activity Data");

    const safeFileName = fileName.replace(/[^a-zA-Z0-9_-]/g, "_");
    XLSX.writeFile(wb, `${safeFileName}.xlsx`);
    showToast(`✅ Exported "${fileName}"`);
  };

  const handleExportClick = () => {
    if (fileNames.length === 0) {
      showToast("No data to export", "error");
      return;
    }
    if (fileNames.length === 1) {
      generateAndDownloadExcel(fileNames[0]);
      return;
    }
    setShowExportPicker(true);
  };

  // ---------------------------------------------------------------------------
  // Save parsed Excel
  // ---------------------------------------------------------------------------
  const handleSaveParsedExcel = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await submitBulkActivity(parsedExcelData.fileName, parsedExcelData.sections);
      showToast("Records saved successfully");
      setParsedExcelData(null);
      if (excelInputRef.current) excelInputRef.current.value = "";
      onRefresh();
    } catch (err) {
      showToast(
        "Save failed: " + (err.response?.data?.error || err.message),
        "error"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Navigation helpers
  // ---------------------------------------------------------------------------
  const openModule = (activity) => {
    setActiveModule(activity);
    if (!activeFileName) setActiveFileName("Default");
  };

  const backToGrid = () => setActiveModule(null);

  // ---------------------------------------------------------------------------
  // Page title for the header bar
  // ---------------------------------------------------------------------------
  const pageTitle = activeModule
    ? `${activeModule.icon} ${activeModule.title}`
    : "📋 Excel Manager";

  const backLabel = activeModule ? "Back to Modules" : "Back to Dashboard";

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="dashboard-view animate-fade-in">
      {/* ── Header bar ── */}
      <div className="form-header-bar">
        <button
          type="button"
          className="btn icon-btn"
          onClick={() => {
            if (activeModule) backToGrid();
            else onRefresh();
          }}
        >
          ← {backLabel}
        </button>
        <h2>{pageTitle}</h2>
        <div style={{ width: 44 }} />
      </div>

      {/* ══════════════════════════════════════════════════
          Sub-view 1: Parsed Excel Review
         ══════════════════════════════════════════════════ */}
      {parsedExcelData ? (
        <div className="parsed-excel-data">
          {/* Toolbar */}
          <div
            className="glass-form"
            style={{
              marginBottom: "2rem",
              padding: "1.5rem",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <h3 style={{ margin: 0, color: "#0f172a" }}>
              Review & Edit Data ({parsedExcelData.fileName})
            </h3>
            <div style={{ display: "flex", gap: "10px" }}>
              <button
                className="btn small-btn cancel-btn"
                onClick={() => {
                  setParsedExcelData(null);
                  if (excelInputRef.current) excelInputRef.current.value = "";
                }}
              >
                Cancel
              </button>
              <button
                className="btn primary-btn small-btn"
                disabled={isSubmitting}
                onClick={handleSaveParsedExcel}
              >
                {isSubmitting ? <span className="spinner" /> : "Submit Data"}
              </button>
              <button
                className="btn primary-btn small-btn manage-btn"
                onClick={() => generateAndDownloadExcel(parsedExcelData.fileName)}
              >
                Export
              </button>
            </div>
          </div>

          {/* Sections */}
          {(parsedExcelData.sections || []).length === 0 ? (
            <p style={{ textAlign: "center", color: "var(--text-light)" }}>
              No recognisable sections found.
            </p>
          ) : (
            parsedExcelData.sections.map((sec, sIdx) => (
              <div
                key={sec.section}
                className="glass-form"
                style={{ marginBottom: "2rem", padding: "1.5rem" }}
              >
                <h4
                  className="section-title"
                  style={{
                    fontSize: "1.1rem",
                    marginBottom: "1rem",
                    color: "var(--primary-color)",
                  }}
                >
                  {sec.section}
                </h4>
                {(sec.rows || []).map((row, rIdx) => (
                  <div
                    key={rIdx}
                    className="input-grid"
                    style={{
                      marginBottom: "1.5rem",
                      paddingBottom: "1.5rem",
                      borderBottom:
                        rIdx < (sec.rows || []).length - 1
                          ? "1px solid var(--border-color)"
                          : "none",
                    }}
                  >
                    {(sec.headers || []).map((hdr, cIdx) => (
                      <div key={cIdx} className="input-field">
                        <label>{hdr}</label>
                        <input
                          className="modal-input"
                          style={{
                            background: "#fff",
                            border: "1px solid var(--border-color)",
                            padding: "0.6rem",
                          }}
                          value={row[cIdx] || ""}
                          onChange={(e) => {
                            const updated = { ...parsedExcelData };
                            updated.sections[sIdx].rows[rIdx][cIdx] = e.target.value;
                            setParsedExcelData(updated);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

      /* ══════════════════════════════════════════════════
          Sub-view 2: Module Detail (single activity)
         ══════════════════════════════════════════════════ */
      ) : activeModule ? (
        <ModuleDetail
          activity={activeModule}
          storedData={storedData}
          activeFileName={activeFileName}
          onBack={backToGrid}
          onRefresh={onRefresh}
          showToast={showToast}
        />

      /* ══════════════════════════════════════════════════
          Sub-view 3: Module Grid (default)
         ══════════════════════════════════════════════════ */
      ) : (
        <div className="module-grid-container">
          {/* Toolbar */}
          <div className="module-toolbar">
            <div className="module-toolbar-left">
              {/* Import — hidden file input, styled div acts as the trigger */}
              <div
                className="file-upload-box excel-drop module-import-box"
                onClick={() => !isImporting && excelInputRef.current?.click()}
                style={{ cursor: isImporting ? "default" : "pointer" }}
              >
                <input
                  type="file"
                  ref={excelInputRef}
                  accept=".xlsx,.xls"
                  onChange={handleImportExcel}
                  style={{ display: "none" }}
                />
                <div className="drop-label">
                  {isImporting ? (
                    <><span className="spinner" /> Importing…</>
                  ) : (
                    <>📥 Import Excel</>
                  )}
                </div>
              </div>
              {/* Export */}
              <button
                className="btn primary-btn action-btn"
                style={{ fontSize: "0.9rem", padding: "0.6rem 1.5rem" }}
                onClick={handleExportClick}
              >
                📤 Export Data
              </button>
            </div>
            <div className="module-toolbar-right">
              <span className="record-count">{totalRecords} total records</span>
            </div>
          </div>

          {/* Activity Module Cards */}
          <div className="module-grid">
            {FORM_ACTIVITY_TYPES.map((activity) => {
              const count = getSectionRecordCount(activity.sheetSection);
              return (
                <div
                  key={activity.id}
                  className="module-card"
                  onClick={() => openModule(activity)}
                >
                  <div className="module-card-icon">{activity.icon}</div>
                  <div className="module-card-body">
                    <div className="module-card-title">{activity.title}</div>
                    <div className="module-card-meta">
                      {activity.fields.length} fields
                    </div>
                  </div>
                  {count > 0 && (
                    <div className="module-card-badge">{count}</div>
                  )}
                  <div className="module-card-arrow">→</div>
                </div>
              );
            })}
          </div>

          {/* Stored Data */}
          <div
            className="stored-data-container glass-form"
            style={{ marginTop: "2rem" }}
          >
            <div className="stored-data-header">
              <h3>📊 Stored Data</h3>
              <div className="stored-data-controls">
                <span className="record-count">
                  {totalRecords} record{totalRecords !== 1 ? "s" : ""}
                </span>
              </div>
            </div>
            <div className="data-sections">
              <div className="data-section-block">
                <StoredDataTable
                  flatSections={flatSections}
                  onRefresh={onRefresh}
                  showToast={showToast}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Export File Picker Modal */}
      {showExportPicker && (
        <Modal onClose={() => setShowExportPicker(false)}>
          <h3>Which file do you want to export?</h3>
          <div className="file-picker-list">
            {fileNames.map((fn) => (
              <button
                key={fn}
                className="file-picker-item"
                onClick={() => {
                  setShowExportPicker(false);
                  generateAndDownloadExcel(fn);
                }}
              >
                <span className="file-picker-name">{fn}</span>
                <span className="file-picker-count">
                  <p className="card-value">
                    {Object.values(storedData[fn] || {}).reduce(
                      (s, rows) => s + (rows || []).length,
                      0
                    )}{" "}
                    records
                  </p>
                </span>
              </button>
            ))}
          </div>
          <div className="modal-actions">
            <button
              className="btn small-btn cancel-btn"
              onClick={() => setShowExportPicker(false)}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default ExcelManager;
