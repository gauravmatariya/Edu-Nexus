import React, { useRef, useState } from "react";
import { createModule, analyzeDocumentAI } from "../../services/api";

function UploadCloudIcon() {
  return (
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 16l-4-4-4 4" /><line x1="12" y1="12" x2="12" y2="21" />
      <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" />
      <polyline points="16 16 12 12 8 16" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function CheckCircleIcon() {
  return (
    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" />
    </svg>
  );
}

function TrashSmIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

const STEPS = ["upload", "analyzing", "review", "generating", "done"];
const ACCEPTED_EXTENSIONS = [
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ods", ".txt", ".rtf", ".tsv",
  ".ppt", ".pptx", ".odt", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff",
];

const FIELD_TYPES = [
  "text", "textarea", "number", "email", "phone", "select", "checkbox", "radio",
  "date", "time", "signature", "file", "table", "section", "richtext", "month", "year", "url", "checklist",
];

const ANALYSIS_PHASES = [
  "Uploading Document",
  "Reading Document",
  "Extracting Structure",
  "Analyzing with AI",
  "Generating Module",
  "Creating Forms",
];

const GENERATION_PHASES = [
  "Saving Module",
  "Synchronizing Data Manager",
  "Completed",
];

const BUNDLE_GRADIENTS = [
  { grad: "linear-gradient(135deg,#f59e0b,#ef4444)", color: "#f59e0b" },
  { grad: "linear-gradient(135deg,#10b981,#06b6d4)", color: "#10b981" },
  { grad: "linear-gradient(135deg,#8b5cf6,#ec4899)", color: "#8b5cf6" },
  { grad: "linear-gradient(135deg,#3b82f6,#6366f1)", color: "#3b82f6" },
  { grad: "linear-gradient(135deg,#14b8a6,#22d3ee)", color: "#14b8a6" },
];

function cleanFileModuleName(fileName) {
  return fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "Uploaded Document";
}

function safeFieldName(label) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, "").substring(0, 40) || "field";
}

function normalizeField(field, index) {
  const label = String(field.label || field.name || `Field ${index + 1}`).trim();
  const type = FIELD_TYPES.includes(field.type) ? field.type : "text";
  return {
    name: field.name || safeFieldName(label),
    label,
    type,
    required: Boolean(field.required),
    options: Array.isArray(field.options) ? field.options : [],
  };
}

export default function AIManager({
  onClose,
  createBundle,
  assignModuleToBundle,
  onModulesCreated,
  showToast,
}) {
  const [step, setStep] = useState("upload");
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState("");
  const [progress, setProgress] = useState(0);
  const [currentPhase, setCurrentPhase] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);
  const [bundleName, setBundleName] = useState("");
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);
  const progressRef = useRef(null);

  const stopProgress = () => {
    if (progressRef.current) {
      clearInterval(progressRef.current);
      progressRef.current = null;
    }
  };

  const startProgress = (phases, maxProgress) => {
    stopProgress();
    let phaseIndex = 0;
    let value = 0;
    setCurrentPhase(phases[0]);
    setProgress(0);
    progressRef.current = setInterval(() => {
      value = Math.min(maxProgress, value + 4 + Math.random() * 5);
      phaseIndex = Math.min(phases.length - 1, Math.floor((value / maxProgress) * phases.length));
      setProgress(value);
      setCurrentPhase(phases[phaseIndex]);
    }, 450);
  };

  const processFile = async (file) => {
    if (!file) return;

    const ext = `.${file.name.split(".").pop().toLowerCase()}`;
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setError(`Unsupported file type: ${ext}. Accepted: ${ACCEPTED_EXTENSIONS.join(", ")}`);
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError("File too large. Maximum size is 50MB.");
      return;
    }

    const cleanName = cleanFileModuleName(file.name);
    setError("");
    setFileName(file.name);
    setStep("analyzing");
    setAnalysisResult(null);
    setBundleName(cleanName);
    startProgress(ANALYSIS_PHASES, 88);

    try {
      const aiResult = await analyzeDocumentAI(file);
      stopProgress();

      if (!aiResult.success || !Array.isArray(aiResult.modules) || aiResult.modules.length === 0) {
        throw new Error("AI did not return any modules for this document.");
      }

      const modules = aiResult.modules
        .map((mod, moduleIndex) => ({
          ...mod,
          name: aiResult.modules.length === 1 ? cleanName : (mod.name || `${cleanName} ${moduleIndex + 1}`),
          fields: (mod.fields || []).map(normalizeField),
          _include: true,
          recordCount: 0,
        }))
        .filter((mod) => mod.fields.length > 0);

      if (modules.length === 0) {
        throw new Error("AI could not detect editable fields in this document.");
      }

      setCurrentPhase("Creating Forms");
      setProgress(100);
      setAnalysisResult({
        bundleName: cleanName,
        modules,
        templateId: aiResult.templateId,
      });
      setBundleName(cleanName);
      setTimeout(() => setStep("review"), 350);
    } catch (err) {
      stopProgress();
      const message = err.response?.data?.error || err.message || "Failed to analyze the document.";
      setError(message);
      setStep("upload");
      setProgress(0);
      setCurrentPhase("");
    }
  };

  const handleDrop = (e) => { e.preventDefault(); setIsDragging(false); processFile(e.dataTransfer.files[0]); };
  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = () => setIsDragging(false);
  const handleFileSelect = (e) => processFile(e.target.files[0]);

  const updateModuleAt = (idx, updater) => {
    setAnalysisResult((prev) => {
      const modules = [...prev.modules];
      modules[idx] = updater(modules[idx]);
      return { ...prev, modules };
    });
  };

  const toggleModule = (idx) => {
    updateModuleAt(idx, (mod) => ({ ...mod, _include: !mod._include }));
  };

  const updateField = (modIdx, fieldIdx, patch) => {
    updateModuleAt(modIdx, (mod) => {
      const fields = [...mod.fields];
      const nextField = { ...fields[fieldIdx], ...patch };
      if (patch.label) nextField.name = safeFieldName(patch.label);
      if (patch.options && typeof patch.options === 'string') {
        nextField.options = patch.options.split(',').map(s => s.trim()).filter(Boolean);
      }
      fields[fieldIdx] = nextField;
      return { ...mod, fields };
    });
  };

  const removeField = (modIdx, fieldIdx) => {
    updateModuleAt(modIdx, (mod) => ({
      ...mod,
      fields: mod.fields.filter((_, index) => index !== fieldIdx),
    }));
  };

  const addField = (modIdx) => {
    updateModuleAt(modIdx, (mod) => ({
      ...mod,
      fields: [...mod.fields, { name: "new_field", label: "New Field", type: "text", required: false, options: [] }],
    }));
  };

  const handleGenerate = async () => {
    const includedModules = analysisResult.modules.filter((mod) => mod._include && mod.fields.length > 0);
    if (includedModules.length === 0) {
      showToast?.("No modules selected for generation", "error");
      return;
    }

    setStep("generating");
    startProgress(GENERATION_PHASES, 92);

    try {
      const gradPick = BUNDLE_GRADIENTS[Math.floor(Math.random() * BUNDLE_GRADIENTS.length)];
      const newBundle = createBundle({
        name: bundleName || "AI Generated Bundle",
        icon: "AI",
        subtitle: `AI Generated - ${includedModules.length} module${includedModules.length !== 1 ? "s" : ""}`,
        accentGrad: gradPick.grad,
        accentColor: gradPick.color,
      });
      const newBundleId = newBundle?.id || newBundle;

      for (let i = 0; i < includedModules.length; i += 1) {
        const mod = includedModules[i];
        setCurrentPhase(i === 0 ? "Saving Module" : "Synchronizing Data Manager");

        const moduleData = {
          moduleId: mod.moduleId,
          name: mod.name,
          icon: mod.icon,
          sheetSection: mod.name,
          fields: mod.fields.map((field) => ({
            name: field.name,
            label: field.label,
            type: field.type,
            required: field.required,
            options: field.options || [],
          })),
          isDefault: false,
          role_access: ["faculty", "student"],
        };

        if (analysisResult.templateId) moduleData.templateId = analysisResult.templateId;

        const createdModule = await createModule(moduleData);
        assignModuleToBundle(createdModule.moduleId || moduleData.moduleId, newBundleId);
        setProgress(20 + ((i + 1) / includedModules.length) * 70);
      }

      stopProgress();
      setCurrentPhase("Completed");
      setProgress(100);
      window.dispatchEvent(new Event("records_changed"));
      onModulesCreated?.();
      setTimeout(() => setStep("done"), 300);
    } catch (err) {
      stopProgress();
      const message = err.response?.data?.error || err.message || "Failed to generate module.";
      showToast?.(`Failed to generate module: ${message}`, "error");
      setStep("review");
    }
  };

  const includedCount = analysisResult ? analysisResult.modules.filter((mod) => mod._include).length : 0;
  const totalFieldCount = analysisResult
    ? analysisResult.modules.filter((mod) => mod._include).reduce((sum, mod) => sum + mod.fields.length, 0)
    : 0;

  return (
    <div className="aim-overlay" onClick={onClose}>
      <div className="aim-panel" onClick={(e) => e.stopPropagation()}>
        <div className="aim-header">
          <div className="aim-header-left">
            <span className="aim-header-icon">AI</span>
            <div>
              <h2 className="aim-title">AI Manager</h2>
              <p className="aim-subtitle">Document to Module Generator</p>
            </div>
          </div>
          <button className="aim-close-btn" onClick={onClose}><CloseIcon /></button>
        </div>

        <div className="aim-steps">
          {["Upload", "Analyze", "Review", "Generate", "Done"].map((label, i) => {
            const stepKey = STEPS[i];
            const currentIdx = STEPS.indexOf(step);
            const isActive = i === currentIdx;
            const isComplete = i < currentIdx;
            return (
              <div key={stepKey} className={`aim-step ${isActive ? "active" : ""} ${isComplete ? "complete" : ""}`}>
                <div className="aim-step-dot">{isComplete ? "OK" : i + 1}</div>
                <span className="aim-step-label">{label}</span>
              </div>
            );
          })}
        </div>

        <div className="aim-content">
          {step === "upload" && (
            <div className="aim-upload-section animate-fade-in">
              <div
                className={`aim-dropzone ${isDragging ? "dragging" : ""}`}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_EXTENSIONS.join(",")}
                  onChange={handleFileSelect}
                  style={{ display: "none" }}
                />
                <div className="aim-dropzone-icon"><UploadCloudIcon /></div>
                <p className="aim-dropzone-title">Drop your document here</p>
                <p className="aim-dropzone-sub">or click to browse files</p>
                <div className="aim-dropzone-formats">
                  {["DOCX", "PDF", "XLSX", "CSV", "PPTX", "TXT", "IMAGE", "ODT"].map((format) => (
                    <span key={format} className="aim-format-chip">{format}</span>
                  ))}
                </div>
                <p className="aim-dropzone-limit">Max 50MB - OCR and AI extraction are handled automatically</p>
              </div>

              {error && (
                <div className="aim-error animate-fade-in" style={{display:"flex", flexDirection:"column", gap:"10px", alignItems:"center"}}>
                  <div><span>!</span> {error}</div>
                  <button className="btn small-btn" style={{background:"var(--surface-bg)", border:"1px solid var(--surface-border)", color:"var(--text-primary)"}} onClick={() => fileInputRef.current?.click()}>
                    Retry Upload
                  </button>
                </div>
              )}
            </div>
          )}

          {step === "analyzing" && (
            <div className="aim-analyzing-section animate-fade-in">
              <div className="aim-analyzing-visual">
                <div className="aim-scan-ring"><div className="aim-scan-ring-inner" /></div>
                <span className="aim-analyzing-icon">AI</span>
              </div>
              <h3 className="aim-analyzing-title">Analyzing Document</h3>
              <p className="aim-analyzing-file">{fileName}</p>
              <div className="aim-progress-bar">
                <div className="aim-progress-fill" style={{ width: `${Math.round(progress)}%` }} />
              </div>
              <p className="aim-progress-text">{Math.round(progress)}% - {currentPhase}</p>
            </div>
          )}

          {step === "review" && analysisResult && (
            <div className="aim-review-section animate-fade-in">
              <div className="aim-review-header">
                <div className="aim-review-info">
                  <label className="aim-review-label">Module Name</label>
                  <input
                    className="aim-review-input"
                    value={bundleName}
                    onChange={(e) => setBundleName(e.target.value)}
                    placeholder="Enter module name"
                  />
                </div>
                <div className="aim-review-stats">
                  <span className="aim-stat">{includedCount} module{includedCount !== 1 ? "s" : ""}</span>
                  <span className="aim-stat-sep">-</span>
                  <span className="aim-stat">{totalFieldCount} fields</span>
                </div>
              </div>

              <div className="aim-modules-list">
                {analysisResult.modules.map((mod, modIdx) => (
                  <div key={`${mod.name}-${modIdx}`} className={`aim-module-card ${!mod._include ? "excluded" : ""} animate-fade-in`} style={{ animationDelay: `${modIdx * 0.05}s` }}>
                    <div className="aim-module-header">
                      <label className="aim-module-toggle">
                        <input type="checkbox" checked={mod._include} onChange={() => toggleModule(modIdx)} />
                        <span className="aim-module-check" />
                      </label>
                      <span className="aim-module-icon">{mod.icon || "AI"}</span>
                      <div className="aim-module-info">
                        <span className="aim-module-name">{mod.name}</span>
                        <span className="aim-module-meta">{mod.fields.length} editable fields</span>
                      </div>
                    </div>
                    {mod._include && (
                      <div className="aim-fields-list">
                        {mod.fields.map((field, fieldIdx) => (
                          <div key={`${field.name}-${fieldIdx}`} className="aim-field-row">
                            <input
                              className="aim-field-name"
                              value={field.label}
                              onChange={(e) => updateField(modIdx, fieldIdx, { label: e.target.value })}
                              aria-label="Field label"
                              style={{ background: "transparent", border: "none", minWidth: 0 }}
                            />
                            <select
                              className={`aim-field-type type-${field.type}`}
                              value={field.type}
                              onChange={(e) => updateField(modIdx, fieldIdx, { type: e.target.value })}
                              aria-label="Field type"
                            >
                              {FIELD_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                            </select>
                            <button
                              type="button"
                              className={`aim-field-req ${field.required ? "active" : ""}`}
                              onClick={() => updateField(modIdx, fieldIdx, { required: !field.required })}
                              title={field.required ? "Required" : "Optional"}
                            >
                              {field.required ? "Required" : "Optional"}
                            </button>
                            <button type="button" className="aim-field-remove" onClick={() => removeField(modIdx, fieldIdx)} title="Remove field">
                              <TrashSmIcon />
                            </button>
                            {(field.type === "select" || field.type === "radio" || field.type === "checklist") && (
                              <div style={{width:"100%", gridColumn:"1/-1", marginTop:"4px"}}>
                                <input
                                  className="aim-field-name"
                                  value={Array.isArray(field.options) ? field.options.join(", ") : ""}
                                  onChange={(e) => updateField(modIdx, fieldIdx, { options: e.target.value })}
                                  placeholder="Options (comma separated)"
                                  style={{ background: "var(--bg-secondary)", fontSize: "0.8rem", padding: "4px 8px", width: "100%", borderRadius: "var(--radius-sm)", border: "1px solid var(--surface-border)" }}
                                />
                              </div>
                            )}
                          </div>
                        ))}
                        <button type="button" className="btn icon-btn" onClick={() => addField(modIdx)} style={{marginTop:"8px", fontSize:"0.8rem", padding:"4px 8px"}}>+ Add Field</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="aim-review-actions">
                <button className="btn aim-back-btn" onClick={() => { setStep("upload"); setAnalysisResult(null); setError(""); }}>
                  Back
                </button>
                <button
                  className="btn primary-btn aim-generate-btn"
                  onClick={handleGenerate}
                  disabled={includedCount === 0}
                >
                  Generate Module ({includedCount})
                </button>
              </div>
            </div>
          )}

          {step === "generating" && (
            <div className="aim-generating-section animate-fade-in">
              <div className="aim-analyzing-visual">
                <div className="aim-scan-ring generating"><div className="aim-scan-ring-inner" /></div>
                <span className="aim-analyzing-icon">AI</span>
              </div>
              <h3 className="aim-analyzing-title">Generating Module</h3>
              <p className="aim-analyzing-file">{currentPhase}</p>
              <div className="aim-progress-bar">
                <div className="aim-progress-fill generating" style={{ width: `${Math.round(progress)}%` }} />
              </div>
              <p className="aim-progress-text">{Math.round(progress)}%</p>
            </div>
          )}

          {step === "done" && (
            <div className="aim-done-section animate-fade-in">
              <div className="aim-done-check"><CheckCircleIcon /></div>
              <h3 className="aim-done-title">Module Generated Successfully</h3>
              <p className="aim-done-sub">
                <strong>{bundleName}</strong> with {includedCount} module{includedCount !== 1 ? "s" : ""} has been created and synchronized.
              </p>
              <div className="aim-done-actions">
                <button className="btn primary-btn" onClick={onClose}>Go to Add New Module</button>
                <button className="btn aim-back-btn" onClick={() => {
                  setStep("upload");
                  setAnalysisResult(null);
                  setBundleName("");
                  setFileName("");
                  setError("");
                  setProgress(0);
                  setCurrentPhase("");
                }}>
                  Upload Another Document
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
