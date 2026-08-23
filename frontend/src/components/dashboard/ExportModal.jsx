/**
 * ExportModal.jsx
 *
 * Smart Export Modal — handles both AI-imported and manually created modules.
 *
 * Scenario A: Module has `hasTemplate: true` (AI-imported)
 *   → Uses the module's own fields as the target schema.
 *   → Runs AI mapper to align current values then generates the file.
 *
 * Scenario B: Module was manually created (no original template)
 *   → User uploads a target schema file.
 *   → Backend parses it and returns schema fields via changeModuleTemplate (read-only mode).
 *   → AI mapper aligns + strict filter applied.
 */

import React, { useState, useRef } from "react";
import { smartExport } from "../../services/aiExportMapper";
import { changeModuleTemplate, exportBundleFull } from "../../services/api";
import "./ExportModal.css";

const DOWNLOAD_FORMATS = [
  { id: "csv",  label: "CSV (.csv)",  icon: "📄" },
  { id: "json", label: "JSON (.json)", icon: "🗃️" },
];

export default function ExportModal({ module, currentValues, onClose, showToast }) {
  const [step, setStep]               = useState("choose");   // "choose" | "mapping" | "done"
  const [format, setFormat]           = useState("csv");
  const [schemaSource, setSchemaSource] = useState(
    module.hasTemplate ? "original" : "upload"
  );
  const [uploadedFields, setUploadedFields] = useState(null);
  const [uploadedBundleFile, setUploadedBundleFile] = useState(null); // New state for bundle template file
  const [uploading, setUploading]     = useState(false);
  const [exporting, setExporting]     = useState(false);
  const [aiStatus, setAiStatus]       = useState("");
  const fileInputRef = useRef(null);

  const isBundle = !!module.bundleId;

  // ── Determine active schema fields ──────────────────────────────────────
  const activeFields = schemaSource === "original"
    ? (module.fields || [])
    : (uploadedFields || []);

  // ── Handle schema file upload ────────────────────────────────────────────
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
      // Use changeModuleTemplate in READ-ONLY probe mode:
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

  // ── Run export pipeline ──────────────────────────────────────────────────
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
        showToast?.(`✅ Bundle exported successfully`, "success");
      } catch (err) {
        setAiStatus("❌ Export failed: " + (err.message || "Unknown error"));
        showToast?.(err.message || "Export failed", "error");
        setStep("choose");
      } finally {
        setExporting(false);
      }
      return;
    }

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

      // Trigger browser download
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

  // ── Render ───────────────────────────────────────────────────────────────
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

        {step === "choose" && (
          <>
            {/* Schema Source Section */}
            <div className="export-section">
              <p className="export-section-label">Export Schema</p>

              {module.hasTemplate && !isBundle ? (
                <div className="export-schema-badge original">
                  <span>✅</span>
                  <div>
                    <strong>Original AI-Imported Format</strong>
                    <p>Using the exact schema from the original template ({module.fields?.length || 0} fields). Your data will be mapped to this format automatically.</p>
                  </div>
                </div>
              ) : (
                <div className="export-schema-upload-area">
                  <div className="export-schema-badge manual">
                    <span>📋</span>
                    <div>
                      {isBundle ? (
                        <>
                          <strong>Strict 1:1 Excel Clone</strong>
                          <p>Upload your Excel template. The system will compile data from all modules in this collection and strictly inject it into your template, preserving 100% of the original styling.</p>
                        </>
                      ) : (
                        <>
                          <strong>Custom Export Format</strong>
                          <p>Upload a target format file to define the export schema. Only fields in that schema will appear in the export.</p>
                        </>
                      )}
                    </div>
                  </div>
                  {(uploadedFields || uploadedBundleFile) && (
                    <div className="export-schema-loaded">
                      <span className="export-schema-loaded-dot" />
                      <strong>{isBundle ? "Template Loaded" : `${uploadedFields?.length} schema fields loaded`}</strong>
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
                  {!(uploadedFields || uploadedBundleFile) && (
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
            </div>

            {/* Strict Exclusion Rule Callout */}
            {!isBundle && (
              <div className="export-exclusion-rule">
                <span>🔒</span>
                <p><strong>Strict Schema Mode:</strong> Only fields defined in the selected schema will appear in the export. All other data fields are automatically excluded.</p>
              </div>
            )}

            {/* Format Selection */}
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

            {/* Schema Preview */}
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

            {/* Action Footer */}
            <div className="export-modal-footer">
              <button className="export-cancel-btn" onClick={onClose}>Cancel</button>
              <button
                className="export-run-btn"
                onClick={handleExport}
                disabled={(isBundle ? !uploadedBundleFile : activeFields.length === 0) || uploading}
              >
                {(isBundle ? !uploadedBundleFile : activeFields.length === 0)
                  ? "Upload Schema to Continue"
                  : `🚀 Export Data`}
              </button>
            </div>
          </>
        )}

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

        {step === "done" && (
          <div className="export-done-view">
            <div className="export-done-icon">✅</div>
            <h3>Export Complete!</h3>
            <p>Your file has been generated and downloaded using the <strong>strict schema format</strong>. Only the target schema fields were included.</p>
            <button className="export-run-btn" onClick={onClose}>Close</button>
          </div>
        )}
      </div>
    </div>
  );
}
