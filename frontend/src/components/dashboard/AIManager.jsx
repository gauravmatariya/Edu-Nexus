import React, { useState, useRef, useCallback } from "react";
import * as XLSX from "xlsx";
import { createModule, analyzeDocumentAI } from "../../services/api";

// ── SVG Icons ──────────────────────────────────────────────────────────────
function UploadCloudIcon() {
  return (
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 16l-4-4-4 4"/><line x1="12" y1="12" x2="12" y2="21"/>
      <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>
      <polyline points="16 16 12 12 8 16"/>
    </svg>
  );
}
function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  );
}
function CheckCircleIcon() {
  return (
    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
    </svg>
  );
}
function TrashSmIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
    </svg>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** Guess field type from sample values */
function inferFieldType(values) {
  const samples = values.filter(v => v !== undefined && v !== null && String(v).trim() !== "").slice(0, 30);
  if (samples.length === 0) return "text";

  let dateCount = 0, numCount = 0, urlCount = 0, longCount = 0;
  for (const v of samples) {
    const s = String(v).trim();
    if (/^https?:\/\//i.test(s)) { urlCount++; continue; }
    if (!isNaN(Number(s)) && s !== "") { numCount++; continue; }
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s) || /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}/.test(s)) { dateCount++; continue; }
    if (s.length > 120) longCount++;
  }

  const total = samples.length;
  if (urlCount / total > 0.5) return "url";
  if (dateCount / total > 0.5) return "date";
  if (numCount / total > 0.6) return "number";
  if (longCount / total > 0.4) return "textarea";
  return "text";
}

/** Create a safe moduleId from a name */
function toModuleId(name) {
  return "ai_" + name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").substring(0, 40) + "_" + Date.now().toString(36);
}

/** Create a safe field name from a label */
function toFieldName(label) {
  return label.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").substring(0, 40) || "field";
}

/** Pick a relevant icon based on module name */
function pickIcon(name) {
  const n = name.toLowerCase();
  if (/grant|fund|money|budget|finance/.test(n)) return "💰";
  if (/research|paper|journal|publication/.test(n)) return "📄";
  if (/conference|seminar|workshop/.test(n)) return "🎤";
  if (/patent/.test(n)) return "📜";
  if (/award|achievement|recognition/.test(n)) return "🏆";
  if (/placement|company|recruit/.test(n)) return "🏢";
  if (/student|admission|enrollment/.test(n)) return "🎓";
  if (/faculty|teacher|staff/.test(n)) return "👨‍🏫";
  if (/course|program|curriculum/.test(n)) return "📚";
  if (/exam|test|assessment|result/.test(n)) return "📝";
  if (/event|sport|cultural/.test(n)) return "🏅";
  if (/collaboration|mou|partnership/.test(n)) return "🤝";
  if (/phd|doctoral|thesis/.test(n)) return "🎓";
  if (/training|fdp|development/.test(n)) return "📈";
  if (/feedback|survey|form/.test(n)) return "📋";
  if (/infrastructure|lab|equipment/.test(n)) return "🔬";
  if (/library|book/.test(n)) return "📚";
  return "📋";
}

// ── Pick gradient colors for the generated bundle ──
const BUNDLE_GRADIENTS = [
  { grad: "linear-gradient(135deg,#f59e0b,#ef4444)", color: "#f59e0b" },
  { grad: "linear-gradient(135deg,#10b981,#06b6d4)", color: "#10b981" },
  { grad: "linear-gradient(135deg,#8b5cf6,#ec4899)", color: "#8b5cf6" },
  { grad: "linear-gradient(135deg,#3b82f6,#6366f1)", color: "#3b82f6" },
  { grad: "linear-gradient(135deg,#14b8a6,#22d3ee)", color: "#14b8a6" },
];

// ═══════════════════════════════════════════════════════════════════════════
// DOCUMENT ANALYSIS ENGINE
// ═══════════════════════════════════════════════════════════════════════════

function analyzeSpreadsheet(workbook, fileName) {
  const modules = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const jsonData = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    if (jsonData.length === 0) continue;

    const headers = Object.keys(jsonData[0]);
    if (headers.length === 0) continue;

    const fields = headers.map(header => {
      const colValues = jsonData.map(row => row[header]);
      const type = inferFieldType(colValues);
      return {
        name: toFieldName(header),
        label: header,
        type,
        required: false,
      };
    });

    modules.push({
      name: sheetName,
      icon: pickIcon(sheetName),
      fields,
      recordCount: jsonData.length,
      _include: true,
    });
  }

  const bundleName = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "AI Generated Bundle";

  return { bundleName, modules };
}

function analyzeTextDocument(text, fileName) {
  const lines = text.split(/\r?\n/);
  const sections = [];
  let currentSection = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Detect headings: ALL CAPS, numbered headings, lines ending with colon
    const isHeading =
      (line.length > 3 && line.length < 120 && line === line.toUpperCase() && /[A-Z]/.test(line)) ||
      /^(\d+\.?\d*\.?\d*)\s+[A-Z]/.test(line) ||
      /^(#{1,3})\s/.test(line) ||
      /^(Section|Part|Chapter|Table|Form|Module|Category|Criterion)\s/i.test(line);

    if (isHeading) {
      currentSection = {
        name: line.replace(/^[\d.#]+\s*/, "").replace(/:$/, "").trim(),
        fields: [],
        _include: true,
      };
      sections.push(currentSection);
      continue;
    }

    if (currentSection) {
      // Detect field patterns: "Label:" or "Label: ____" or "Label: value"
      const fieldMatch = line.match(/^([A-Za-z][A-Za-z0-9 /&().,-]{1,60})\s*[:]\s*(.*)/);
      if (fieldMatch) {
        const label = fieldMatch[1].trim();
        const sampleValue = fieldMatch[2].trim();
        let type = "text";
        if (/date|year|month|period/i.test(label)) type = "date";
        else if (/amount|cost|salary|number|count|no\.|qty|quantity|budget/i.test(label)) type = "number";
        else if (/link|url|website|weblink/i.test(label)) type = "url";
        else if (/details|description|remark|comment|note|summary|scope/i.test(label)) type = "textarea";
        else if (sampleValue.length > 100) type = "textarea";

        currentSection.fields.push({
          name: toFieldName(label),
          label,
          type,
          required: /required|\*|mandatory/i.test(line),
        });
      }
    }
  }

  // If no sections detected, create a single module with detected fields
  if (sections.length === 0) {
    const allFields = [];
    for (const line of lines) {
      const m = line.trim().match(/^([A-Za-z][A-Za-z0-9 /&().,-]{1,60})\s*[:]\s*/);
      if (m) {
        const label = m[1].trim();
        allFields.push({
          name: toFieldName(label),
          label,
          type: "text",
          required: false,
        });
      }
    }
    if (allFields.length > 0) {
      sections.push({ name: "Document Fields", icon: "📋", fields: allFields, _include: true });
    }
  }

  // Assign icons and filter empty sections
  const modules = sections
    .filter(s => s.fields.length > 0)
    .map(s => ({ ...s, icon: s.icon || pickIcon(s.name), recordCount: 0 }));

  const bundleName = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "AI Generated Bundle";
  return { bundleName, modules };
}

// ═══════════════════════════════════════════════════════════════════════════
// AI MANAGER COMPONENT
// ═══════════════════════════════════════════════════════════════════════════

const STEPS = ["upload", "analyzing", "review", "generating", "done"];
const ACCEPTED_EXTENSIONS = [".pdf",".doc",".docx",".xls",".xlsx",".csv",".ods",".txt",".rtf",".tsv",".ppt",".pptx",".odt"];
const SPREADSHEET_EXTENSIONS = [".xlsx",".xls",".csv",".ods",".tsv"];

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
  const [analysisResult, setAnalysisResult] = useState(null); // { bundleName, modules }
  const [bundleName, setBundleName] = useState("");
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);
  const progressRef = useRef(null);

  // ── File processing ──────────────────────────────────────────────────────

  const processFile = useCallback(async (file) => {
    if (!file) return;

    const ext = "." + file.name.split(".").pop().toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setError(`Unsupported file type: ${ext}. Accepted: ${ACCEPTED_EXTENSIONS.join(", ")}`);
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError("File too large. Maximum size is 50MB.");
      return;
    }

    setError("");
    setFileName(file.name);
    setStep("analyzing");
    setProgress(0);

    // Animate progress
    let p = 0;
    progressRef.current = setInterval(() => {
      p += Math.random() * 8 + 2;
      if (p > 85) p = 85;
      setProgress(p);
    }, 300);

    try {
      let result;
      // Get clean file name (without extension) for module naming
      const cleanFileName = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();

      // Strategy: Try backend AI first, fall back to client-side parsing
      try {
        console.log("[AI Manager] Attempting backend AI analysis...");
        const aiResult = await analyzeDocumentAI(file);

        if (aiResult.success && aiResult.modules && aiResult.modules.length > 0) {
          // Backend AI succeeded — map modules to include _include flag
          // If only 1 module, use the file name as the module name
          const modules = aiResult.modules.map((mod, idx) => ({
            ...mod,
            name: aiResult.modules.length === 1 ? cleanFileName : mod.name,
            _include: true,
            recordCount: 0,
          }));
          result = {
            bundleName: cleanFileName,
            modules,
            templateId: aiResult.templateId,
          };
          console.log("[AI Manager] Backend AI analysis succeeded: %d modules", result.modules.length);
        } else {
          throw new Error("No modules returned from AI");
        }
      } catch (aiErr) {
        // Backend AI unavailable or failed — fall back to client-side
        console.warn("[AI Manager] Backend AI unavailable, falling back to client-side:", aiErr.response?.data?.error || aiErr.message);

        if (SPREADSHEET_EXTENSIONS.includes(ext)) {
          const arrayBuffer = await file.arrayBuffer();
          const workbook = XLSX.read(arrayBuffer, { type: "array", cellDates: true });
          result = analyzeSpreadsheet(workbook, file.name);
        } else {
          const text = await file.text();
          result = analyzeTextDocument(text, file.name);
        }
        // Override module names with file name for client-side fallback too
        if (result.modules && result.modules.length === 1) {
          result.modules[0].name = cleanFileName;
        }
        result.bundleName = cleanFileName;
      }

      clearInterval(progressRef.current);
      setProgress(100);

      if (!result.modules || result.modules.length === 0) {
        setError("Could not detect any modules or structured data in this document. Try a spreadsheet or a well-structured text document.");
        setStep("upload");
        return;
      }

      // Small delay to show 100% before transitioning
      setTimeout(() => {
        setAnalysisResult(result);
        setBundleName(result.bundleName);
        setStep("review");
      }, 500);

    } catch (err) {
      clearInterval(progressRef.current);
      console.error("File analysis error:", err);
      setError("Failed to analyze the document. Please try a different file format.");
      setStep("upload");
    }
  }, []);

  // ── Drag & drop handlers ─────────────────────────────────────────────────

  const handleDrop = (e) => { e.preventDefault(); setIsDragging(false); processFile(e.dataTransfer.files[0]); };
  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = () => setIsDragging(false);
  const handleFileSelect = (e) => processFile(e.target.files[0]);

  // ── Toggle module inclusion ──────────────────────────────────────────────

  const toggleModule = (idx) => {
    setAnalysisResult(prev => {
      const modules = [...prev.modules];
      modules[idx] = { ...modules[idx], _include: !modules[idx]._include };
      return { ...prev, modules };
    });
  };

  const removeField = (modIdx, fieldIdx) => {
    setAnalysisResult(prev => {
      const modules = [...prev.modules];
      const fields = [...modules[modIdx].fields];
      fields.splice(fieldIdx, 1);
      modules[modIdx] = { ...modules[modIdx], fields };
      return { ...prev, modules };
    });
  };

  const toggleFieldRequired = (modIdx, fieldIdx) => {
    setAnalysisResult(prev => {
      const modules = [...prev.modules];
      const fields = [...modules[modIdx].fields];
      fields[fieldIdx] = { ...fields[fieldIdx], required: !fields[fieldIdx].required };
      modules[modIdx] = { ...modules[modIdx], fields };
      return { ...prev, modules };
    });
  };

  // ── Generate bundle + modules ────────────────────────────────────────────

  const handleGenerate = async () => {
    const includedModules = analysisResult.modules.filter(m => m._include && m.fields.length > 0);
    if (includedModules.length === 0) {
      showToast("No modules selected for generation", "error");
      return;
    }

    setStep("generating");
    setProgress(0);

    try {
      // 1. Create the bundle
      const gradPick = BUNDLE_GRADIENTS[Math.floor(Math.random() * BUNDLE_GRADIENTS.length)];
      const newBundleId = createBundle(
        bundleName || "AI Generated Bundle",
        "✨",
        `AI Generated · ${includedModules.length} modules`,
        gradPick.grad,
        gradPick.color
      );

      setProgress(15);

      // 2. Create each module via API and assign to bundle
      for (let i = 0; i < includedModules.length; i++) {
        const mod = includedModules[i];
        const moduleId = toModuleId(mod.name);

        const moduleData = {
          moduleId,
          name: mod.name,
          icon: mod.icon,
          sheetSection: mod.name,
          fields: mod.fields.map(f => ({
            name: f.name,
            label: f.label,
            type: f.type,
            required: f.required,
            options: f.options || [],
          })),
          isDefault: false,
          role_access: ["faculty", "student"],
        };

        if (analysisResult.templateId) {
          moduleData.templateId = analysisResult.templateId;
        }

        await createModule(moduleData);
        assignModuleToBundle(moduleId, newBundleId);

        setProgress(15 + ((i + 1) / includedModules.length) * 80);
      }

      setProgress(100);

      // Reload modules in ModuleManager
      if (onModulesCreated) onModulesCreated();

      setTimeout(() => setStep("done"), 400);

    } catch (err) {
      console.error("Bundle generation error:", err);
      showToast("Failed to generate bundle: " + (err.response?.data?.error || err.message), "error");
      setStep("review");
    }
  };

  // ── Render helpers ───────────────────────────────────────────────────────

  const includedCount = analysisResult ? analysisResult.modules.filter(m => m._include).length : 0;
  const totalFieldCount = analysisResult ? analysisResult.modules.filter(m => m._include).reduce((s, m) => s + m.fields.length, 0) : 0;

  return (
    <div className="aim-overlay" onClick={onClose}>
      <div className="aim-panel" onClick={e => e.stopPropagation()}>

        {/* ── Header ── */}
        <div className="aim-header">
          <div className="aim-header-left">
            <span className="aim-header-icon">🤖</span>
            <div>
              <h2 className="aim-title">AI Manager</h2>
              <p className="aim-subtitle">Document to Bundle Generator</p>
            </div>
          </div>
          <button className="aim-close-btn" onClick={onClose}><CloseIcon /></button>
        </div>

        {/* ── Step indicator ── */}
        <div className="aim-steps">
          {["Upload", "Analyze", "Review", "Generate", "Done"].map((label, i) => {
            const stepKey = STEPS[i];
            const currentIdx = STEPS.indexOf(step);
            const isActive = i === currentIdx;
            const isComplete = i < currentIdx;
            return (
              <div key={stepKey} className={`aim-step ${isActive ? "active" : ""} ${isComplete ? "complete" : ""}`}>
                <div className="aim-step-dot">{isComplete ? "✓" : i + 1}</div>
                <span className="aim-step-label">{label}</span>
              </div>
            );
          })}
        </div>

        {/* ── Content Area ── */}
        <div className="aim-content">

          {/* STEP: UPLOAD */}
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
                  {["XLSX","CSV","PDF","DOCX","PPTX","TXT","ODS","RTF","ODT"].map(f => (
                    <span key={f} className="aim-format-chip">{f}</span>
                  ))}
                </div>
                <p className="aim-dropzone-limit">Max 50MB · Academic & government formats supported</p>
              </div>

              {error && (
                <div className="aim-error animate-fade-in">
                  <span>⚠️</span> {error}
                </div>
              )}
            </div>
          )}

          {/* STEP: ANALYZING */}
          {step === "analyzing" && (
            <div className="aim-analyzing-section animate-fade-in">
              <div className="aim-analyzing-visual">
                <div className="aim-scan-ring">
                  <div className="aim-scan-ring-inner" />
                </div>
                <span className="aim-analyzing-icon">🧠</span>
              </div>
              <h3 className="aim-analyzing-title">Analyzing Document</h3>
              <p className="aim-analyzing-file">{fileName}</p>
              <div className="aim-progress-bar">
                <div className="aim-progress-fill" style={{ width: `${Math.round(progress)}%` }} />
              </div>
              <p className="aim-progress-text">{Math.round(progress)}% — Detecting structure, headings, fields…</p>
            </div>
          )}

          {/* STEP: REVIEW */}
          {step === "review" && analysisResult && (
            <div className="aim-review-section animate-fade-in">
              <div className="aim-review-header">
                <div className="aim-review-info">
                  <label className="aim-review-label">Bundle Name</label>
                  <input
                    className="aim-review-input"
                    value={bundleName}
                    onChange={e => setBundleName(e.target.value)}
                    placeholder="Enter bundle name"
                  />
                </div>
                <div className="aim-review-stats">
                  <span className="aim-stat">{includedCount} module{includedCount !== 1 ? "s" : ""}</span>
                  <span className="aim-stat-sep">·</span>
                  <span className="aim-stat">{totalFieldCount} fields</span>
                </div>
              </div>

              <div className="aim-modules-list">
                {analysisResult.modules.map((mod, modIdx) => (
                  <div key={modIdx} className={`aim-module-card ${!mod._include ? "excluded" : ""} animate-fade-in`} style={{ animationDelay: `${modIdx * 0.05}s` }}>
                    <div className="aim-module-header">
                      <label className="aim-module-toggle">
                        <input type="checkbox" checked={mod._include} onChange={() => toggleModule(modIdx)} />
                        <span className="aim-module-check" />
                      </label>
                      <span className="aim-module-icon">{mod.icon}</span>
                      <div className="aim-module-info">
                        <span className="aim-module-name">{mod.name}</span>
                        <span className="aim-module-meta">{mod.fields.length} fields{mod.recordCount > 0 ? ` · ${mod.recordCount} sample records` : ""}</span>
                      </div>
                    </div>
                    {mod._include && (
                      <div className="aim-fields-list">
                        {mod.fields.map((field, fIdx) => (
                          <div key={fIdx} className="aim-field-row">
                            <span className="aim-field-name">{field.label}</span>
                            <span className={`aim-field-type type-${field.type}`}>{field.type}</span>
                            <button
                              className={`aim-field-req ${field.required ? "active" : ""}`}
                              onClick={() => toggleFieldRequired(modIdx, fIdx)}
                              title={field.required ? "Required" : "Optional"}
                            >
                              {field.required ? "Required" : "Optional"}
                            </button>
                            <button className="aim-field-remove" onClick={() => removeField(modIdx, fIdx)} title="Remove field">
                              <TrashSmIcon />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="aim-review-actions">
                <button className="btn aim-back-btn" onClick={() => { setStep("upload"); setAnalysisResult(null); setError(""); }}>
                  ← Back
                </button>
                <button
                  className="btn primary-btn aim-generate-btn"
                  onClick={handleGenerate}
                  disabled={includedCount === 0}
                >
                  ✨ Generate Bundle ({includedCount} module{includedCount !== 1 ? "s" : ""})
                </button>
              </div>
            </div>
          )}

          {/* STEP: GENERATING */}
          {step === "generating" && (
            <div className="aim-generating-section animate-fade-in">
              <div className="aim-analyzing-visual">
                <div className="aim-scan-ring generating">
                  <div className="aim-scan-ring-inner" />
                </div>
                <span className="aim-analyzing-icon">⚡</span>
              </div>
              <h3 className="aim-analyzing-title">Generating Bundle</h3>
              <p className="aim-analyzing-file">Creating modules and forms…</p>
              <div className="aim-progress-bar">
                <div className="aim-progress-fill generating" style={{ width: `${Math.round(progress)}%` }} />
              </div>
              <p className="aim-progress-text">{Math.round(progress)}%</p>
            </div>
          )}

          {/* STEP: DONE */}
          {step === "done" && (
            <div className="aim-done-section animate-fade-in">
              <div className="aim-done-check"><CheckCircleIcon /></div>
              <h3 className="aim-done-title">Bundle Generated Successfully!</h3>
              <p className="aim-done-sub">
                <strong>"{bundleName}"</strong> with {includedCount} module{includedCount !== 1 ? "s" : ""} has been created and is now available in Add New Module.
              </p>
              <div className="aim-done-actions">
                <button className="btn primary-btn" onClick={onClose}>
                  📝 Go to Add New Module
                </button>
                <button className="btn aim-back-btn" onClick={() => {
                  setStep("upload");
                  setAnalysisResult(null);
                  setBundleName("");
                  setFileName("");
                  setError("");
                  setProgress(0);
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
