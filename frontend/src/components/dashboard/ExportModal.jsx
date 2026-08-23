/**
 * ExportModal.jsx
 *
 * Smart Export Modal — Three distinct flows:
 *
 *   Flow A — AI-Imported Module (module.hasTemplate === true, !isBundle):
 *     → Modal opens and immediately begins auto-export using the stored template.
 *     → No upload prompt is ever shown to the user.
 *     → A loading spinner is shown, then the download triggers automatically.
 *
 *   Flow B — Manually Created Module (!module.hasTemplate && !isBundle):
 *     → Modal shows the upload area so the user can supply a target schema.
 *     → After schema upload, user selects format (CSV/JSON) and clicks Export.
 *     → AI mapper aligns data to the uploaded schema.
 *
 *   Flow C — Bundle Export (isBundle === true):
 *     → Modal asks user to upload the master Excel template.
 *     → Backend aggregates all bundle module data and injects it.
 *
 * CRITICAL RULE (Flow A): The auto-export path calls the backend
 * POST /api/modules/:moduleId/export-saved-template which uses xlsx-populate
 * for value-only injection — zero style mutation, 100% formatting preserved.
 */

import React, { useState, useRef, useEffect } from "react";
import { smartExport } from "../../services/aiExportMapper";
import { changeModuleTemplate, exportBundleFull, exportSavedTemplate } from "../../services/api";
import "./ExportModal.css";

const DOWNLOAD_FORMATS = [
  { id: "csv",  label: "CSV (.csv)",  icon: "📄" },
  { id: "json", label: "JSON (.json)", icon: "🗃️" },
];

export default function ExportModal({ module, currentValues, onClose, showToast }) {
  const isBundle = !!module.bundleId;
  // Flow A: module has a saved template from AI Manager — skip upload entirely
  const hasSavedFormat = !isBundle && !!module.hasTemplate;

  const [step, setStep]               = useState(hasSavedFormat ? "auto-exporting" : "choose");
  const [format, setFormat]           = useState("csv");
  const [schemaSource, setSchemaSource] = useState(
    module.hasTemplate ? "original" : "upload"
  );
  const [uploadedFields, setUploadedFields] = useState(null);
  const [uploadedBundleFile, setUploadedBundleFile] = useState(null);
  const [uploading, setUploading]     = useState(false);
  const [exporting, setExporting]     = useState(false);
  const [aiStatus, setAiStatus]       = useState("");
  const [exportError, setExportError] = useState(null);
  const fileInputRef = useRef(null);

  // ── Active schema fields ──────────────────────────────────────────────────
  const activeFields = schemaSource === "original"
    ? (module.fields || [])
    : (uploadedFields || []);

  // ── Flow A: Auto-export on mount when module has saved template ───────────
  useEffect(() => {
    if (!hasSavedFormat) return;

    let cancelled = false;

    async function runAutoExport() {
      setExporting(true);
      setAiStatus("📂 Loading your saved template…");
      try {
        const response = await exportSavedTemplate(module.moduleId);

        if (cancelled) return;

        // Determine filename from Content-Disposition header or fall back
        let fileName = `${module.name}_Export.xlsx`;
        const cd = response.headers?.["content-disposition"] || "";
        const match = cd.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
        if (match?.[1]) fileName = decodeURIComponent(match[1].replace(/['"]/g, ""));

        const blob = new Blob([response.data], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const dlUrl = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(dlUrl);
        a.remove();

        setAiStatus("✅ Export complete! Your file has been downloaded.");
        setStep("done");
        showToast?.(`✅ Exported: ${fileName}`, "success");
      } catch (err) {
        if (cancelled) return;
        const msg =
          err.response?.data?.error ||
          err.response?.data?.details ||
          err.message ||
          "Export failed.";
        setExportError(msg);
        setAiStatus(`❌ ${msg}`);
        setStep("error");
        showToast?.(msg, "error");
      } finally {
        if (!cancelled) setExporting(false);
      }
    }

    runAutoExport();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Handle schema file upload (Flow B & C) ────────────────────────────────
  const handleSchemaUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (isBundle) {
      setUploadedBundleFile(file);
      setAiStatus(`✅ Template loaded: ${file.name}`);
      return;
    }

    setUploading(true);
    setAiStatus("📡 Analyzing uploaded schema…");
    try {
      const formData = new FormData();
      formData.append("document", file);
      const res = await changeModuleTemplate(`probe_${module.moduleId || module.name}`, formData);
      if (res.newFields && res.newFields.length > 0) {
        setUploadedFields(res.newFields.map(f => ({ ...f, options: Array.isArray(f.options) ? f.options : [] })));
        setSchemaSource("upload");
        setAiStatus(`✅ Schema detected — ${res.newFields.length} fields found`);
        showToast?.(`Schema loaded: ${res.newFields.length} fields`, "success");
      } else {
        throw new Error("No fields detected in the uploaded schema file.");
      }
    } catch (err) {
      setAiStatus("❌ Failed to parse schema");
      showToast?.(err.response?.data?.error || err.message || "Failed to parse schema file", "error");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = null;
    }
  };

  // ── Run export pipeline (Flow B & C) ─────────────────────────────────────
  const handleExport = async () => {
    if (isBundle) {
      if (!uploadedBundleFile) {
        showToast?.("Please upload a template file first.", "error");
        return;
      }
      setExporting(true);
      setStep("mapping");
      try {
        setAiStatus("🤖 Compiling bundle data and injecting into template…");
        const response = await exportBundleFull(module.bundleId, uploadedBundleFile);
        const blob = new Blob([response.data], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const dlUrl = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `Bundle_Export_${module.name}.xlsx`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(dlUrl);
        a.remove();
        setStep("done");
        showToast?.("✅ Bundle exported successfully", "success");
      } catch (err) {
        setAiStatus("❌ Export failed: " + (err.message || "Unknown error"));
        showToast?.(err.message || "Export failed", "error");
        setStep("choose");
      } finally {
        setExporting(false);
      }
      return;
    }

    // Flow B: manual module with uploaded schema
    if (activeFields.length === 0) {
      showToast?.("Please select or upload a target schema first.", "error");
      return;
    }
    setExporting(true);
    setStep("mapping");
    try {
      setAiStatus("🤖 AI is mapping your data to the target schema…");
      const { blob, filename } = await smartExport(
        currentValues,
        activeFields,
        format,
        module.name
      );
      setAiStatus("✅ Mapping complete! Preparing download…");
      const url  = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href     = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setStep("done");
      showToast?.(`✅ Exported as ${filename}`, "success");
    } catch (err) {
      setAiStatus("❌ Export failed: " + (err.message || "Unknown error"));
      showToast?.(err.message || "Export failed", "error");
      setStep("choose");
    } finally {
      setExporting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="export-modal-overlay" onClick={onClose}>
      <div className="export-modal-box" onClick={(e) => e.stopPropagation()}>

        {/* Header */}
        <div className="export-modal-header">
          <div className="export-modal-title">
            <span className="export-modal-icon">📤</span>
            <div>
              <h3>Smart Export</h3>
              <span className="export-modal-subtitle">{module.icon} {module.name}</span>
            </div>
          </div>
          <button className="export-modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        {/* ── Flow A: Auto-exporting ── */}
        {step === "auto-exporting" && (
          <div className="export-mapping-view">
            <div className="export-mapping-animation">
              <div className="export-mapping-orb" />
              <div className="export-mapping-ring r1" />
              <div className="export-mapping-ring r2" />
            </div>
            <p className="export-mapping-title">Preparing Your Export</p>
            <p className="export-ai-status">
              {aiStatus || "📂 Loading saved template and injecting your data…"}
            </p>
            <p style={{ fontSize: "12px", color: "var(--text-muted, #888)", marginTop: "8px" }}>
              Using the original AI-imported format. 100% styling preserved.
            </p>
          </div>
        )}

        {/* ── Flow B / C: Choose step ── */}
        {step === "choose" && (
          <>
            {/* Schema Source Section */}
            <div className="export-section">
              <p className="export-section-label">Export Schema</p>

              {/* Flow B: manual module — show upload area */}
              {!isBundle && (
                <div className="export-schema-upload-area">
                  <div className="export-schema-badge manual">
                    <span>📋</span>
                    <div>
                      <strong>Custom Export Format</strong>
                      <p>Upload a target format file to define the export schema. Only fields in that schema will appear in the export.</p>
                    </div>
                  </div>
                  {uploadedFields && (
                    <div className="export-schema-loaded">
                      <span className="export-schema-loaded-dot" />
                      <strong>{uploadedFields.length} schema fields loaded</strong>
                      <button
                        className="export-schema-change-btn"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading}
                      >
                        Change File
                      </button>
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    style={{ display: "none" }}
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ods,.txt,.rtf,.ppt,.pptx"
                    onChange={handleSchemaUpload}
                  />
                  {!uploadedFields && (
                    <button
                      className="export-upload-btn"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                    >
                      {uploading ? (
                        <><span className="export-spinner" /> Analyzing…</>
                      ) : (
                        <>📎 Upload Target Format File</>
                      )}
                    </button>
                  )}
                  {aiStatus && <p className="export-ai-status">{aiStatus}</p>}
                </div>
              )}

              {/* Flow C: bundle — upload master template */}
              {isBundle && (
                <div className="export-schema-upload-area">
                  <div className="export-schema-badge manual">
                    <span>📋</span>
                    <div>
                      <strong>Strict 1:1 Excel Clone</strong>
                      <p>Upload your Excel template. The system will compile data from all modules in this collection and strictly inject it into your template, preserving 100% of the original styling.</p>
                    </div>
                  </div>
                  {uploadedBundleFile && (
                    <div className="export-schema-loaded">
                      <span className="export-schema-loaded-dot" />
                      <strong>Template Loaded</strong>
                      <button
                        className="export-schema-change-btn"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading}
                      >
                        Change File
                      </button>
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    style={{ display: "none" }}
                    accept=".xls,.xlsx"
                    onChange={handleSchemaUpload}
                  />
                  {!uploadedBundleFile && (
                    <button
                      className="export-upload-btn"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                    >
                      <>📎 Upload Master Excel Template</>
                    </button>
                  )}
                  {aiStatus && <p className="export-ai-status">{aiStatus}</p>}
                </div>
              )}
            </div>

            {/* Strict Schema Rule callout (Flow B only) */}
            {!isBundle && (
              <div className="export-exclusion-rule">
                <span>🔒</span>
                <p><strong>Strict Schema Mode:</strong> Only fields defined in the selected schema will appear in the export. All other data fields are automatically excluded.</p>
              </div>
            )}

            {/* Format picker (Flow B only) */}
            {!isBundle && (
              <div className="export-section">
                <p className="export-section-label">Output Format</p>
                <div className="export-format-grid">
                  {DOWNLOAD_FORMATS.map((f) => (
                    <button
                      key={f.id}
                      className={`export-format-btn ${format === f.id ? "active" : ""}`}
                      onClick={() => setFormat(f.id)}
                    >
                      <span className="export-format-icon">{f.icon}</span>
                      {f.label}
                      {format === f.id && <span className="export-format-check">✓</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Schema preview (Flow B only) */}
            {!isBundle && activeFields.length > 0 && (
              <div className="export-section">
                <p className="export-section-label">
                  Schema Preview
                  <span className="export-field-count">{activeFields.length} fields</span>
                </p>
                <div className="export-schema-fields">
                  {activeFields.slice(0, 8).map((f) => (
                    <span key={f.name} className="export-field-chip">{f.label || f.name}</span>
                  ))}
                  {activeFields.length > 8 && (
                    <span className="export-field-chip more">+{activeFields.length - 8} more</span>
                  )}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="export-modal-footer">
              <button className="export-cancel-btn" onClick={onClose}>Cancel</button>
              <button
                className="export-run-btn"
                onClick={handleExport}
                disabled={(isBundle ? !uploadedBundleFile : activeFields.length === 0) || uploading || exporting}
              >
                {(isBundle ? !uploadedBundleFile : activeFields.length === 0)
                  ? "Upload Schema to Continue"
                  : "🚀 Export Data"}
              </button>
            </div>
          </>
        )}

        {/* ── Mapping / processing animation ── */}
        {step === "mapping" && (
          <div className="export-mapping-view">
            <div className="export-mapping-animation">
              <div className="export-mapping-orb" />
              <div className="export-mapping-ring r1" />
              <div className="export-mapping-ring r2" />
            </div>
            <p className="export-mapping-title">AI Mapping in Progress</p>
            <p className="export-ai-status">{aiStatus}</p>
          </div>
        )}

        {/* ── Done ── */}
        {step === "done" && (
          <div className="export-done-view">
            <div className="export-done-icon">✅</div>
            <h3>Export Complete!</h3>
            {hasSavedFormat ? (
              <p>Your file has been generated using the <strong>original AI-imported template</strong>. All formatting, colors, and merged cells are preserved exactly as in the original.</p>
            ) : (
              <p>Your file has been generated and downloaded using the <strong>strict schema format</strong>. Only the target schema fields were included.</p>
            )}
            <button className="export-run-btn" onClick={onClose}>Close</button>
          </div>
        )}

        {/* ── Error (Flow A fallback) ── */}
        {step === "error" && (
          <div className="export-done-view">
            <div className="export-done-icon" style={{ fontSize: "2.5rem" }}>❌</div>
            <h3>Export Failed</h3>
            <p style={{ color: "var(--danger, #e53e3e)", marginBottom: "16px" }}>{exportError}</p>
            <p style={{ fontSize: "13px", color: "var(--text-muted, #888)" }}>
              The saved template may be missing or corrupt. Try re-importing this module via AI Manager.
            </p>
            <button className="export-cancel-btn" onClick={onClose} style={{ marginTop: "16px" }}>Close</button>
          </div>
        )}

      </div>
    </div>
  );
}
