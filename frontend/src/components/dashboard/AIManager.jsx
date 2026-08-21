import React, { useRef, useState, useEffect, useCallback, Suspense, lazy } from "react";
import { uploadDocument, analyzeDocumentById, generateModulesBatch, checkAIStatus, testAIConnection, fetchKnowledgeStats, fetchModules, fetchDocuments } from "../../services/api";

const AIAnalysisScanner = lazy(() => import("./AIAnalysisScanner"));

/* ═══════════════════════════════════════════════════════════════════════════
   ICONS
═══════════════════════════════════════════════════════════════════════════ */
function UploadCloudIcon() {
  return (
    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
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

function CheckCircleIcon({ size = 56, color = "#10b981" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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

function SparkleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.912 5.813a2 2 0 001.275 1.275L21 12l-5.813 1.912a2 2 0 00-1.275 1.275L12 21l-1.912-5.813a2 2 0 00-1.275-1.275L3 12l5.813-1.912a2 2 0 001.275-1.275L12 3z" />
    </svg>
  );
}

function AlertTriangleIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   CONSTANTS
═══════════════════════════════════════════════════════════════════════════ */
const ACCEPTED_EXTENSIONS = [
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ods", ".txt", ".rtf", ".tsv",
  ".ppt", ".pptx", ".odt", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff",
];

const FIELD_TYPES = [
  "text", "textarea", "number", "email", "phone", "select", "checkbox", "radio",
  "date", "time", "signature", "file", "table", "section", "richtext", "month", "year", "url", "checklist",
];

const PROCESSING_STEPS = [
  { label: "Uploading document", icon: "📤" },
  { label: "Extracting text & structure", icon: "📖" },
  { label: "Mapping document structure", icon: "🗺️" },
  { label: "Extracting forms & fields", icon: "⚙️" },
  { label: "Validating & finalizing", icon: "✅" },
];

const GENERATION_STEPS = [
  { label: "Saving module", icon: "💾", duration: 600 },
  { label: "Synchronizing Data Manager", icon: "🔄", duration: 800 },
  { label: "Finalizing", icon: "🎉", duration: 400 },
];



/* ═══════════════════════════════════════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════════════════════════════════════ */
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
    options: Array.isArray(field.options) ? field.options
             : Array.isArray(field.inferredOptions) ? field.inferredOptions
             : [],
    // Phase 3: Preserve semantic enrichment from AI pipeline
    standardKey:     field.standardKey     || "",
    semanticRole:    field.semanticRole     || "descriptive",
    sourceRef:       field.sourceRef        || {},
    confidence:      typeof field.confidence === "number" ? field.confidence : 80,
    inferredOptions: Array.isArray(field.inferredOptions) ? field.inferredOptions : [],
  };
}

function formatTimeRemaining(seconds) {
  if (seconds <= 0) return "Almost done...";
  if (seconds < 60) return `~${Math.ceil(seconds)}s remaining`;
  return `~${Math.ceil(seconds / 60)}m remaining`;
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN COMPONENT
═══════════════════════════════════════════════════════════════════════════ */
export default function AIManager({
  onClose,
  onModulesCreated,
  showToast,
}) {
  // ── View states: "idle" | "processing" | "review" | "generating" | "done" | "error"
  const [view, setView] = useState("idle");
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState("");
  const [bundleName, setBundleName] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);
  const [error, setError] = useState(null); // { type, message, details }
  const [processingMode, setProcessingMode] = useState("auto"); // "auto" | "manual"

  // ── AI Status
  const [aiStatus, setAiStatus] = useState(null); // { configured, model, ... }
  const [aiStatusLoading, setAiStatusLoading] = useState(true);
  const [testingConnection, setTestingConnection] = useState(false);

  // ── Knowledge Status
  const [knowledgeStats, setKnowledgeStats] = useState(null);

  // ── Recent Activity
  const [recentModules, setRecentModules] = useState([]);

  // ── Processing Animation
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [overallProgress, setOverallProgress] = useState(0);
  const [estimatedRemaining, setEstimatedRemaining] = useState(0);
  const [completedSteps, setCompletedSteps] = useState([]);

  // ── Review UI
  const [collapsedModules, setCollapsedModules] = useState(new Set());
  const [allExpanded, setAllExpanded] = useState(true);

  // ── Document History (persisted from backend — Phase 1)
  const [, setDocumentHistory] = useState([]);

  // ── Phase 3: Quality and Cross-Reference metadata
  const [reviewFlags, setReviewFlags] = useState([]);           // Low-confidence section warnings
  const [crossModuleRels, setCrossModuleRels] = useState([]);   // Shared field relationships
  const [, setQualityReport] = useState(null);     // Overall QA summary
  const [failedModules, setFailedModules] = useState([]);       // Modules excluded by QA

  // ── Duplicate Module Confirmation Dialog
  // { show, conflictingModules: [{name, recordCount}], pendingModules: [...] }
  const [dupConfirm, setDupConfirm] = useState(null);

  const fileInputRef = useRef(null);
  const processingTimerRef = useRef(null);
  const processingStartRef = useRef(null);

  // ── Pre-flight: Check AI status on mount
  useEffect(() => {
    let cancelled = false;

    async function checkStatus() {
      setAiStatusLoading(true);
      try {
        const status = await checkAIStatus();
        if (!cancelled) setAiStatus(status);
      } catch {
        if (!cancelled) setAiStatus({ configured: false, model: null });
      }
      if (!cancelled) setAiStatusLoading(false);
    }
    checkStatus();

    // Load knowledge stats
    fetchKnowledgeStats()
      .then((stats) => { if (!cancelled) setKnowledgeStats(stats); })
      .catch(() => {});

    // Load recent modules
    fetchModules()
      .then((data) => {
        if (!cancelled) {
          const mods = Array.isArray(data) ? data : (data.modules || []);
          setRecentModules(mods.slice(-5).reverse());
        }
      })
      .catch(() => {});

    // Phase 1: Load document history from backend (persistent across sessions)
    fetchDocuments(10)
      .then((data) => {
        if (!cancelled) {
          setDocumentHistory(data.documents || []);
        }
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, []);

  // Phase 1: Keep document history in sync after module generation
  useEffect(() => {
    const handleModulesCreated = () => {
      fetchDocuments(10)
        .then((data) => setDocumentHistory(data.documents || []))
        .catch(() => {});
    };
    window.addEventListener("modules_created", handleModulesCreated);
    return () => window.removeEventListener("modules_created", handleModulesCreated);
  }, []);

  // ── Processing animation driver
  const startProcessingAnimation = useCallback(() => {
    processingStartRef.current = Date.now();
    setCompletedSteps([]);
    setCurrentStepIdx(0);
    setOverallProgress(0);

    // Step 0: Upload — show immediately
    // Steps 1-4 will be driven by time + API completion
    let stepIdx = 0;

    const tick = () => {
      const elapsed = Date.now() - processingStartRef.current;

      // Time-based stage progression (smooth feel while waiting for API)
      // Step 0: Upload (0-2s)
      // Step 1: Extracting (2-8s)
      // Step 2: Mapping (8-20s)
      // Step 3: Extracting forms (20-90s) — the long one
      // Step 4: Validating (90-120s)
      let newStep = 0;
      let progress = 0;

      if (elapsed < 2000) {
        newStep = 0;
        progress = (elapsed / 2000) * 10;
      } else if (elapsed < 8000) {
        newStep = 1;
        progress = 10 + ((elapsed - 2000) / 6000) * 15;
      } else if (elapsed < 20000) {
        newStep = 2;
        progress = 25 + ((elapsed - 8000) / 12000) * 15;
      } else if (elapsed < 90000) {
        newStep = 3;
        progress = 40 + ((elapsed - 20000) / 70000) * 40;
      } else {
        newStep = 4;
        progress = 80 + Math.min(12, ((elapsed - 90000) / 30000) * 12);
      }

      if (newStep > stepIdx) {
        const completed = [];
        for (let i = 0; i < newStep; i++) completed.push(i);
        setCompletedSteps(completed);
        stepIdx = newStep;
      }

      setCurrentStepIdx(newStep);
      setOverallProgress(Math.min(92, progress));

      const remaining = Math.max(0, (120000 - elapsed) / 1000);
      setEstimatedRemaining(remaining);

      if (progress < 92) {
        processingTimerRef.current = requestAnimationFrame(tick);
      }
    };

    processingTimerRef.current = requestAnimationFrame(tick);
  }, []);

  const stopProcessingAnimation = useCallback(() => {
    if (processingTimerRef.current) {
      cancelAnimationFrame(processingTimerRef.current);
      processingTimerRef.current = null;
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => stopProcessingAnimation();
  }, [stopProcessingAnimation]);

  // ── Handle file processing
  const processFile = async (file) => {
    if (!file) return;

    const ext = `.${file.name.split(".").pop().toLowerCase()}`;
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setError({ type: "file", message: `Unsupported file type: ${ext}`, details: `Accepted formats: ${ACCEPTED_EXTENSIONS.join(", ")}` });
      setView("error");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError({ type: "file", message: "File too large", details: "Maximum file size is 50MB. Try splitting the document." });
      setView("error");
      return;
    }

    // Check AI readiness
    if (!aiStatus?.configured) {
      setError({
        type: "config",
        message: "AI service is not configured",
        details: "Administrator action required.\n\nMissing: OPENROUTER_API_KEY",
      });
      setView("error");
      return;
    }

    const cleanName = cleanFileModuleName(file.name);
    setFileName(file.name);
    setBundleName(cleanName);
    setAnalysisResult(null);
    setView("processing");
    setCollapsedModules(new Set());
    setAllExpanded(true);
    startProcessingAnimation();

    try {
      // Step 1: Upload Document
      const uploadResult = await uploadDocument(file);
      const documentId = uploadResult.documentId;
      console.log(`[AI Manager] Uploaded successfully: ${documentId}`);
      
      // Step 2: Analyze Document
      const aiResponse = await analyzeDocumentById(documentId);
      const aiResult = aiResponse.aiResult;
      
      stopProcessingAnimation();

      // Log the full API response for debugging
      console.log("[AI Manager] API response:", {
        success: aiResult.success,
        modulesCount: aiResult.modules?.length,
        bundleName: aiResult.bundleName,
        processingStats: aiResult.processingStats,
      });

      if (!aiResult.success) {
        throw new Error(aiResult.error || "AI processing failed. Check backend logs for details.");
      }

      if (!Array.isArray(aiResult.modules)) {
        throw new Error(`Invalid response format: 'modules' is ${typeof aiResult.modules}, expected array.`);
      }

      if (aiResult.modules.length === 0) {
        const stats = aiResult.processingStats || {};
        const tier = stats.tier || "unknown";
        const pctCode = stats.percentByCode || 0;
        throw new Error(
          `No forms detected in this document. ` +
          `Processing tier: ${tier}, Code: ${Math.round(pctCode)}%. ` +
          `The document may be scanned, image-based, or in an unsupported layout.`
        );
      }

      const modules = aiResult.modules
        .map((mod, moduleIndex) => {
          const modName = aiResult.modules.length === 1
            ? cleanName
            : (mod.name || `${cleanName} ${moduleIndex + 1}`);
          const modFields = (mod.fields || []).map(normalizeField);
          return {
            ...mod,
            moduleId: mod.id || safeFieldName(modName) + "_" + Date.now().toString(36) + "_" + moduleIndex,
            name: modName,
            fields: modFields,
            _include: modFields.length > 0,
            _emptyWarning: modFields.length === 0,
            recordCount: 0,
          };
        });

      const hasAnyFields = modules.some((mod) => mod.fields.length > 0);
      if (!hasAnyFields) {
        throw new Error("AI could not detect editable fields in this document.");
      }

      // Complete all processing steps
      setCompletedSteps(PROCESSING_STEPS.map((_, i) => i));
      setCurrentStepIdx(PROCESSING_STEPS.length - 1);
      setOverallProgress(100);
      setEstimatedRemaining(0);

      setAnalysisResult({
        documentId,
        bundleName: cleanName,
        modules,
        processingStats: aiResult.processingStats || null,
        // Phase 3: carry through Quality and Cross-Reference metadata
        reviewFlags:             aiResult.reviewFlags             || [],
        crossModuleRelationships: aiResult.crossModuleRelationships || [],
        qualityReport:           aiResult.qualityReport           || null,
        failedModules:           aiResult.failedModules           || [],
      });

      // Phase 3: store in separate state for banner rendering
      setReviewFlags(aiResult.reviewFlags || []);
      setCrossModuleRels(aiResult.crossModuleRelationships || []);
      setQualityReport(aiResult.qualityReport || null);
      setFailedModules(aiResult.failedModules || []);

      setTimeout(() => setView("review"), 2500);
    } catch (err) {
      stopProcessingAnimation();
      // Phase 1: Read structured error shape { code, stage, message, details } from backend
      const errData = err.response?.data?.error;
      const message = (typeof errData === "object" ? errData.message : null)
        || err.response?.data?.message
        || err.message
        || "Failed to analyze the document.";

      let type = "unknown";
      if (message.includes("OPENROUTER_API_KEY") || message.includes("not configured")) type = "config";
      else if (message.includes("authentication") || message.includes("API key") || errData?.code === "AI_AUTH_FAILED") type = "auth";
      else if (message.includes("timeout") || message.includes("timed out") || errData?.code === "AI_TIMEOUT") type = "timeout";
      else if (message.includes("rate limit") || message.includes("Rate limit") || errData?.code === "AI_RATE_LIMIT") type = "rate_limit";
      else if (message.includes("network") || message.includes("ECONNREFUSED") || errData?.code === "AI_UNAVAILABLE") type = "network";

      const details = typeof errData === "object" ? (errData.details ? String(errData.details) : null) : null;
      setError({ type, message, details });
      setView("error");
    }
  };

  // ── Drag & Drop handlers
  const handleDrop = (e) => { e.preventDefault(); setIsDragging(false); processFile(e.dataTransfer.files[0]); };
  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = () => setIsDragging(false);
  const handleFileSelect = (e) => processFile(e.target.files[0]);

  // ── Review helpers
  const updateModuleAt = (idx, updater) => {
    setAnalysisResult((prev) => {
      const modules = [...prev.modules];
      modules[idx] = updater(modules[idx]);
      return { ...prev, modules };
    });
  };

  const toggleModule = (idx) => updateModuleAt(idx, (mod) => ({ ...mod, _include: !mod._include }));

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

  // ── Core generation executor (called after any duplicate confirmation)
  const executeGenerate = async (includedModules, duplicateActions = {}) => {
    setView("generating");
    startProcessingAnimation(GENERATION_STEPS);

    try {
      const moduleDefinitions = includedModules.map(mod => ({
        moduleId: mod.moduleId,
        name: mod.name,
        icon: mod.icon || "📋",
        // Phase 3: Semantic classification
        category: mod.category || "unknown",
        roleAccess: mod.roleAccess || ["faculty", "student"],
        semanticTags: mod.semanticTags || [],
        sourceRef: mod.sourceRef || {},
        confidence: mod.confidence,
        qualityScore: mod.qualityScore,
        metadata: mod.metadata || {},
        // Smart Data Preservation: pass imported record rows through
        importedRecords: Array.isArray(mod.importedRecords) ? mod.importedRecords : [],
        hasImportedData: Boolean(mod.hasImportedData) || (Array.isArray(mod.importedRecords) && mod.importedRecords.length > 0),
        fields: mod.fields.map((field) => ({
          name: field.name,
          label: field.label,
          type: field.type,
          required: field.required,
          options: field.options || [],
          // Phase 3: Preserve semantic enrichment
          standardKey:     field.standardKey     || "",
          semanticRole:    field.semanticRole     || "descriptive",
          sourceRef:       field.sourceRef        || {},
          confidence:      field.confidence       || 80,
          inferredOptions: field.inferredOptions  || [],
          // Smart Data Preservation: actual cell values from imported file
          sampleValues:    Array.isArray(field.sampleValues) ? field.sampleValues : [],
        })),
      }));

      // Phase 3: Pass cross-module relationships for embedding
      const result = await generateModulesBatch(
        analysisResult.documentId,
        moduleDefinitions,
        bundleName || "AI Generated Bundle",
        analysisResult.crossModuleRelationships || [],
        duplicateActions,
      );

      const createdModuleIds = result.createdModuleIds || [];
      console.log(`[AI Manager] Batch generated ${createdModuleIds.length} modules for Document: ${analysisResult.documentId}`);

      // Global event triggers Bundle reload in ModuleManager
      window.dispatchEvent(new Event("modules_created"));

      stopProcessingAnimation();
      setCompletedSteps(GENERATION_STEPS.map((_, i) => i));
      setOverallProgress(100);

      // Force refresh module list so bundles display the correct count
      window.dispatchEvent(new Event("records_changed"));
      onModulesCreated?.();

      setTimeout(() => setView("done"), 400);
    } catch (err) {
      stopProcessingAnimation();
      const message = err?.response?.data?.error || err?.message || "Failed to generate module.";
      showToast?.(`Failed to generate modules: ${message}`, "error");
      setView("review");
    }
  };

  const handleGenerate = async () => {
    // Phase 3: Deterministic Module Generation — DO NOT drop modules with 0 fields silently
    const includedModules = analysisResult.modules.filter((mod) => mod._include);
    if (includedModules.length === 0) {
      showToast?.("No modules selected for generation", "error");
      return;
    }

    // ── Check for existing modules with the same name that have records ──
    // recentModules is already loaded from the backend
    const conflicting = includedModules
      .map((mod) => {
        const existing = recentModules.find(
          (rm) => rm.name?.trim().toLowerCase() === mod.name?.trim().toLowerCase()
        );
        return existing ? { name: mod.name, recordCount: existing.recordCount || 0, existing } : null;
      })
      .filter(Boolean);

    // If any conflicting module has records (filled data), ask the user
    const conflictsWithData = conflicting.filter((c) => c.recordCount > 0);
    if (conflictsWithData.length > 0) {
      setDupConfirm({ show: true, conflictingModules: conflictsWithData, pendingModules: includedModules });
      return;
    }

    await executeGenerate(includedModules);
  };

  // ── Handlers for duplicate confirmation choices ──────────────────────────
  const handleDupChoiceBlank = async () => {
    // User wants fresh blank modules — generate normally (creates new module entries)
    const pendingModules = dupConfirm.pendingModules;
    setDupConfirm(null);
    await executeGenerate(pendingModules);
  };

  const handleDupChoiceKeepData = async () => {
    // User wants to keep existing data — skip conflicting modules, only generate new ones
    const conflictNames = new Set(dupConfirm.conflictingModules.map((c) => c.name.trim().toLowerCase()));
    const pendingModules = dupConfirm.pendingModules.filter(
      (mod) => !conflictNames.has(mod.name?.trim().toLowerCase())
    );
    setDupConfirm(null);

    if (pendingModules.length === 0) {
      showToast?.("All selected modules already have existing data. Nothing was generated.", "info");
      setView("review");
      return;
    }
    await executeGenerate(pendingModules);
  };

  // ── Test Connection handler
  const handleTestConnection = async () => {
    setTestingConnection(true);
    try {
      const result = await testAIConnection();
      if (result.success) {
        showToast?.("AI connection successful!", "success");
        setAiStatus((prev) => ({ ...prev, configured: true }));
        setView("idle");
        setError(null);
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.message || "Connection test failed.";
      showToast?.(msg, "error");
    }
    setTestingConnection(false);
  };

  // ── Reset to idle
  const resetToIdle = () => {
    setView("idle");
    setAnalysisResult(null);
    setBundleName("");
    setFileName("");
    setError(null);
    setOverallProgress(0);
    setCurrentStepIdx(0);
    setCompletedSteps([]);
    setEstimatedRemaining(0);
    setCollapsedModules(new Set());
    setAllExpanded(true);
    stopProcessingAnimation();
    // Phase 3: clear quality/cross-ref state
    setReviewFlags([]);
    setCrossModuleRels([]);
    setQualityReport(null);
    setFailedModules([]);
  };

  const includedCount = analysisResult ? analysisResult.modules.filter((mod) => mod._include).length : 0;
  const totalFieldCount = analysisResult
    ? analysisResult.modules.filter((mod) => mod._include).reduce((sum, mod) => sum + mod.fields.length, 0)
    : 0;

  const toggleCollapseModule = (idx) => {
    setCollapsedModules((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (allExpanded) {
      const allIdxs = new Set(analysisResult?.modules?.map((_, i) => i) || []);
      setCollapsedModules(allIdxs);
    } else {
      setCollapsedModules(new Set());
    }
    setAllExpanded(!allExpanded);
  };

  // ── Knowledge helpers
  const kbReady = knowledgeStats && (knowledgeStats.totalRecords > 0 || knowledgeStats.totalProfiles > 0);
  const kbRecordCount = knowledgeStats?.totalRecords || 0;
  const kbProfileCount = knowledgeStats?.totalProfiles || 0;

  /* ═══════════════════════════════════════════════════════════════════════
     RENDER
  ═══════════════════════════════════════════════════════════════════════ */
  return (
    <div className="aim-overlay" onClick={onClose}>
      <div className="aim-panel" onClick={(e) => e.stopPropagation()}>

        {/* ══════════════════════════════════════════════════════
            DUPLICATE MODULE CONFIRMATION DIALOG
        ══════════════════════════════════════════════════════ */}
        {dupConfirm?.show && (
          <div className="aim-dup-overlay" onClick={() => setDupConfirm(null)}>
            <div className="aim-dup-dialog" onClick={(e) => e.stopPropagation()}>
              <div className="aim-dup-icon">⚠️</div>
              <h3 className="aim-dup-title">Module Already Has Data</h3>
              <p className="aim-dup-desc">
                The following module{dupConfirm.conflictingModules.length > 1 ? "s" : ""} already{" "}
                {dupConfirm.conflictingModules.length > 1 ? "have" : "has"} filled records:
              </p>
              <ul className="aim-dup-list">
                {dupConfirm.conflictingModules.map((c) => (
                  <li key={c.name} className="aim-dup-list-item">
                    <span className="aim-dup-mod-name">📋 {c.name}</span>
                    <span className="aim-dup-mod-count">{c.recordCount} record{c.recordCount !== 1 ? "s" : ""}</span>
                  </li>
                ))}
              </ul>
              <p className="aim-dup-question">What would you like to do?</p>
              <div className="aim-dup-actions">
                <button
                  className="aim-dup-btn aim-dup-btn-blank"
                  onClick={handleDupChoiceBlank}
                  title="Generate a fresh new module without any existing data"
                >
                  <span className="aim-dup-btn-icon">🆕</span>
                  <span className="aim-dup-btn-text">
                    <strong>Generate as Blank</strong>
                    <small>Create a fresh module, ignoring existing data</small>
                  </span>
                </button>
                <button
                  className="aim-dup-btn aim-dup-btn-keep"
                  onClick={handleDupChoiceKeepData}
                  title="Keep the existing module and its records exactly as they are"
                >
                  <span className="aim-dup-btn-icon">🔒</span>
                  <span className="aim-dup-btn-text">
                    <strong>Keep Existing Data</strong>
                    <small>Don't touch — preserve all filled records</small>
                  </span>
                </button>
              </div>
              <button className="aim-dup-cancel" onClick={() => setDupConfirm(null)}>Cancel</button>
            </div>
          </div>
        )}

        {/* ── Header ── */}
        <div className="aim-header">
          <div className="aim-header-left">
            <div className="aim-header-icon-wrap">
              <SparkleIcon />
            </div>
            <div>
              <h2 className="aim-title">AI Manager</h2>
              <p className="aim-subtitle">Intelligent Document Processing</p>
            </div>
          </div>
          <div className="aim-header-right">
            <div className={`aim-status-dot ${aiStatusLoading ? "loading" : aiStatus?.configured ? "ready" : "offline"}`} title={aiStatus?.configured ? `Connected — ${aiStatus.model || aiStatus.selectedModel || "AI Engine"}` : "Not configured"}>
              <span className="aim-status-dot-inner" />
              <span className="aim-status-label">{aiStatusLoading ? "Checking..." : aiStatus?.configured ? "AI Ready" : "Offline"}</span>
            </div>
            <button className="aim-close-btn" onClick={onClose}><CloseIcon /></button>
          </div>
        </div>

        {/* ── Content ── */}
        <div className="aim-content">

          {/* ═══ IDLE VIEW ═══ */}
          {view === "idle" && (
            <div className="aim-idle-layout animate-fade-in">
              {/* Main upload area */}
              <div className="aim-main-col">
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
                    {["DOC", "DOCX", "PDF", "XLS", "XLSX", "CSV", "PPT", "PPTX", "TXT", "RTF", "ODT", "ODS", "IMAGE"].map((f) => (
                      <span key={f} className="aim-format-chip">{f}</span>
                    ))}
                  </div>
                  <p className="aim-dropzone-limit">Max 50MB · OCR and AI extraction handled automatically</p>
                </div>

                {/* Processing Mode */}
                <div className="aim-mode-selector">
                  <span className="aim-mode-label">Processing Mode</span>
                  <div className="aim-mode-options">
                    <button className={`aim-mode-btn ${processingMode === "auto" ? "active" : ""}`} onClick={() => setProcessingMode("auto")}>
                      <span className="aim-mode-icon">✨</span>
                      <span>AI Auto Fill</span>
                      {processingMode === "auto" && <span className="aim-mode-badge">Recommended</span>}
                    </button>
                    <button className={`aim-mode-btn ${processingMode === "manual" ? "active" : ""}`} onClick={() => setProcessingMode("manual")}>
                      <span className="aim-mode-icon">✏️</span>
                      <span>Manual Fill</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Sidebar */}
              <div className="aim-sidebar-col">
                {/* Knowledge Status */}
                <div className="aim-sidebar-card">
                  <h4 className="aim-sidebar-title">Knowledge Status</h4>
                  <div className="aim-kb-status">
                    <div className={`aim-kb-indicator ${kbReady ? "ready" : "empty"}`}>
                      <span className="aim-kb-dot" />
                      <span>{kbReady ? "Knowledge Ready" : "No Knowledge Yet"}</span>
                    </div>
                    {kbReady && (
                      <div className="aim-kb-details">
                        <div className="aim-kb-item"><span className="aim-kb-count">{kbProfileCount}</span> Faculty Profiles</div>
                        <div className="aim-kb-item"><span className="aim-kb-count">{kbRecordCount}</span> Records Stored</div>
                        <div className="aim-kb-item"><span className="aim-kb-count">{recentModules.length}</span> Previous Modules</div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Recent AI Activity */}
                <div className="aim-sidebar-card">
                  <h4 className="aim-sidebar-title">Recent AI Activity</h4>
                  {recentModules.length > 0 ? (
                    <div className="aim-recent-list">
                      {recentModules.map((mod, i) => (
                        <div key={mod.moduleId || i} className="aim-recent-item">
                          <span className="aim-recent-icon">{mod.icon || "📋"}</span>
                          <div className="aim-recent-info">
                            <span className="aim-recent-name">{mod.name}</span>
                            <span className="aim-recent-meta">{mod.fields?.length || 0} fields</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="aim-sidebar-empty">No recent activity</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ═══ PROCESSING VIEW ═══ */}
          {view === "processing" && (
            <div className="aim-processing-view animate-fade-in">
              <Suspense fallback={<div style={{ height: "230px" }} />}>
                <AIAnalysisScanner 
                  isComplete={overallProgress >= 100} 
                  fileName={fileName} 
                />
              </Suspense>

              <div className="aim-processing-progress">
                <div className="aim-progress-bar-wrap">
                  <div className="aim-progress-bar-fill" style={{ width: `${Math.round(overallProgress)}%` }} />
                </div>
                <div className="aim-progress-meta">
                  <span className="aim-progress-pct">{Math.round(overallProgress)}%</span>
                  <span className="aim-progress-eta">{formatTimeRemaining(estimatedRemaining)}</span>
                </div>
              </div>

              <div className="aim-step-list">
                {PROCESSING_STEPS.map((step, i) => {
                  const isComplete = completedSteps.includes(i);
                  const isCurrent = i === currentStepIdx && !isComplete;
                  const isPending = !isComplete && !isCurrent;
                  return (
                    <div key={i} className={`aim-step-item ${isComplete ? "complete" : ""} ${isCurrent ? "current" : ""} ${isPending ? "pending" : ""}`}>
                      <span className="aim-step-check">
                        {isComplete ? <CheckCircleIcon size={16} color="#10b981" /> : isCurrent ? <span className="aim-step-spinner" /> : <span className="aim-step-circle" />}
                      </span>
                      <span className="aim-step-icon">{step.icon}</span>
                      <span className="aim-step-text">{step.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ═══ ERROR VIEW ═══ */}
          {view === "error" && error && (
            <div className="aim-error-view animate-fade-in">
              <div className="aim-error-icon-wrap">
                <AlertTriangleIcon />
              </div>
              <h3 className="aim-error-title">{error.message}</h3>
              {error.details && <pre className="aim-error-details">{error.details}</pre>}

              <div className="aim-error-actions">
                {error.type === "config" && (
                  <>
                    <button className="btn aim-error-btn" onClick={handleTestConnection} disabled={testingConnection}>
                      {testingConnection ? "Testing..." : "🔌 Test Connection"}
                    </button>
                    <button className="btn aim-error-btn" onClick={() => showToast?.("Open your backend .env file and set OPENROUTER_API_KEY", "info")}>
                      ⚙️ Open AI Settings
                    </button>
                  </>
                )}
                {error.type === "auth" && (
                  <button className="btn aim-error-btn" onClick={handleTestConnection} disabled={testingConnection}>
                    {testingConnection ? "Testing..." : "🔑 Check API Key"}
                  </button>
                )}
                {(error.type === "timeout" || error.type === "rate_limit" || error.type === "network") && (
                  <button className="btn aim-error-btn" onClick={handleTestConnection} disabled={testingConnection}>
                    {testingConnection ? "Checking..." : "📡 Check Configuration"}
                  </button>
                )}
                <button className="btn aim-error-btn primary" onClick={resetToIdle}>
                  🔄 Retry
                </button>
              </div>
            </div>
          )}

          {/* ═══ REVIEW VIEW ═══ */}
          {view === "review" && analysisResult && (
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
                  <span className="aim-stat aim-stat-badge">{includedCount} form{includedCount !== 1 ? "s" : ""}</span>
                  <span className="aim-stat-sep">·</span>
                  <span className="aim-stat aim-stat-badge">{totalFieldCount} fields</span>
                  {analysisResult.processingStats && (
                    <>
                      <span className="aim-stat-sep">·</span>
                      <span className="aim-stat aim-stat-code" title="Processed by deterministic code">
                        🔧 {Math.round(analysisResult.processingStats.percentByCode || 100)}% Code
                      </span>
                      {(analysisResult.processingStats.percentByML || 0) > 0 && (
                        <>
                          <span className="aim-stat-sep">·</span>
                          <span className="aim-stat aim-stat-ml" title="Processed by ML classification">
                            🧠 {Math.round(analysisResult.processingStats.percentByML)}% ML
                          </span>
                        </>
                      )}
                      {(analysisResult.processingStats.percentByLLM || 0) > 0 && (
                        <>
                          <span className="aim-stat-sep">·</span>
                          <span className="aim-stat aim-stat-llm" title="Processed by LLM fallback">
                            🤖 {Math.round(analysisResult.processingStats.percentByLLM)}% LLM
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Toolbar */}
              <div className="aim-review-toolbar">
                <button type="button" className="btn aim-toolbar-btn" onClick={toggleExpandAll}>
                  {allExpanded ? "▼ Collapse All" : "▶ Expand All"}
                </button>
                <span className="aim-review-toolbar-info">
                  {analysisResult.modules.length} form{analysisResult.modules.length !== 1 ? "s" : ""} detected
                </span>
              </div>

              {/* Phase 3: Review Flags Banner */}
              {reviewFlags && reviewFlags.length > 0 && (
                <div className="aim-p3-banner aim-p3-banner--warn">
                  <span className="aim-p3-banner-icon">⚠️</span>
                  <div className="aim-p3-banner-body">
                    <strong>{reviewFlags.length} low-confidence section{reviewFlags.length !== 1 ? "s" : ""} detected</strong>
                    <span className="aim-p3-banner-sub"> — Review highlighted fields before publishing.</span>
                  </div>
                </div>
              )}

              {/* Phase 3: Failed Modules Alert */}
              {failedModules && failedModules.length > 0 && (
                <div className="aim-p3-banner aim-p3-banner--error">
                  <span className="aim-p3-banner-icon">❌</span>
                  <div className="aim-p3-banner-body">
                    <strong>{failedModules.length} module{failedModules.length !== 1 ? "s" : ""} excluded by Quality Gate:</strong>
                    <span className="aim-p3-banner-sub"> {failedModules.map(m => m.name).join(", ")}</span>
                  </div>
                </div>
              )}

              {/* Phase 3: Cross-Module Relationships Info */}
              {crossModuleRels && crossModuleRels.filter(r => r.type === "shared_entity").length > 0 && (
                <div className="aim-p3-banner aim-p3-banner--info">
                  <span className="aim-p3-banner-icon">🔗</span>
                  <div className="aim-p3-banner-body">
                    <strong>{crossModuleRels.filter(r => r.type === "shared_entity").length} shared institutional fields</strong>
                    <span className="aim-p3-banner-sub"> — These fields will be linked across modules for autofill.</span>
                  </div>
                </div>
              )}

              {/* Smart Data Preservation: show banner when imported data detected */}
              {analysisResult.modules.some(m => Array.isArray(m.importedRecords) && m.importedRecords.length > 0) && (
                <div className="aim-p3-banner aim-p3-banner--success" style={{borderColor: "rgba(16,185,129,0.3)", backgroundColor: "rgba(16,185,129,0.08)"}}>
                  <span className="aim-p3-banner-icon">✦</span>
                  <div className="aim-p3-banner-body">
                    <strong style={{color: "#10b981"}}>Data Detected in File</strong>
                    <span className="aim-p3-banner-sub"> — Your original data has been extracted and will be preserved. Records will appear in Data Manager after generation.</span>
                  </div>
                </div>
              )}

              <div className="aim-modules-list">
                {analysisResult.modules.map((mod, modIdx) => {
                  const isCollapsed = collapsedModules.has(modIdx);
                  return (
                  <div key={`${mod.name}-${modIdx}`} className={`aim-module-card ${!mod._include ? "excluded" : ""} animate-fade-in`} style={{ animationDelay: `${modIdx * 0.03}s` }}>
                    <div className="aim-module-header" onClick={() => toggleCollapseModule(modIdx)} style={{ cursor: "pointer" }}>
                      <label className="aim-module-toggle" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={mod._include} onChange={() => toggleModule(modIdx)} />
                        <span className="aim-module-check" />
                      </label>
                      <span className="aim-module-icon">{mod.icon || "AI"}</span>
                      <div className="aim-module-info">
                        <span className="aim-module-name">
                          {mod.name}
                          {mod._emptyWarning && (
                            <span className="aim-badge aim-badge-warning" style={{marginLeft: "8px", fontSize: "10px", padding: "2px 6px", borderRadius: "4px", backgroundColor: "rgba(255, 179, 71, 0.2)", color: "#ffb347"}}>
                              0 Fields Detected
                            </span>
                          )}
                          {(mod.hasImportedData || (Array.isArray(mod.importedRecords) && mod.importedRecords.length > 0)) && (
                            <span className="aim-badge aim-badge-data" style={{marginLeft: "8px", fontSize: "10px", padding: "2px 7px", borderRadius: "4px", backgroundColor: "rgba(16, 185, 129, 0.15)", color: "#10b981", border: "1px solid rgba(16, 185, 129, 0.3)", fontWeight: 600}}>
                              ✦ {(mod.importedRecords || []).length} Data Rows
                            </span>
                          )}
                        </span>
                        <span className="aim-module-meta">{mod.fields.length} field{mod.fields.length !== 1 ? "s" : ""}</span>
                      </div>
                      <span className={`aim-module-chevron ${isCollapsed ? "collapsed" : ""}`}>▼</span>
                    </div>
                    {mod._include && !isCollapsed && mod.fields.length > 0 && (
                      <div className="aim-fields-list">
                        {mod.fields.map((field, fieldIdx) => {
                          const conf = field.confidence || 0;
                          const confLevel = conf >= 0.8 ? "high" : conf >= 0.5 ? "medium" : "low";
                          const resolvedBy = field.resolvedBy || "code";
                          return (
                          <div key={`${field.name}-${fieldIdx}`} className="aim-field-row">
                            <span
                              className={`aim-conf-dot aim-conf-${confLevel}`}
                              title={`Confidence: ${Math.round(conf * 100)}% (${resolvedBy})`}
                            />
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
                          );
                        })}
                        <button type="button" className="btn icon-btn" onClick={() => addField(modIdx)} style={{marginTop:"8px", fontSize:"0.8rem", padding:"4px 8px"}}>+ Add Field</button>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>

              <div className="aim-review-actions">
                <button className="btn aim-back-btn" onClick={resetToIdle}>Back</button>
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

          {/* ═══ GENERATING VIEW ═══ */}
          {view === "generating" && (
            <div className="aim-processing-view animate-fade-in">
              <div className="aim-processing-hero">
                <div className="aim-processing-ring generating">
                  <div className="aim-ring-outer" />
                  <div className="aim-ring-inner" />
                  <span className="aim-ring-icon">⚙️</span>
                </div>
                <h3 className="aim-processing-title">Generating Module</h3>
                <p className="aim-processing-file">{bundleName}</p>
              </div>

              <div className="aim-processing-progress">
                <div className="aim-progress-bar-wrap generating">
                  <div className="aim-progress-bar-fill generating" style={{ width: `${Math.round(overallProgress)}%` }} />
                </div>
                <div className="aim-progress-meta">
                  <span className="aim-progress-pct">{Math.round(overallProgress)}%</span>
                </div>
              </div>

              <div className="aim-step-list compact">
                {GENERATION_STEPS.map((step, i) => {
                  const isComplete = completedSteps.includes(i);
                  const isCurrent = i === currentStepIdx && !isComplete;
                  return (
                    <div key={i} className={`aim-step-item ${isComplete ? "complete" : ""} ${isCurrent ? "current" : ""}`}>
                      <span className="aim-step-check">
                        {isComplete ? <CheckCircleIcon size={16} color="#10b981" /> : isCurrent ? <span className="aim-step-spinner" /> : <span className="aim-step-circle" />}
                      </span>
                      <span className="aim-step-icon">{step.icon}</span>
                      <span className="aim-step-text">{step.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ═══ DONE VIEW ═══ */}
          {view === "done" && (
            <div className="aim-done-section animate-fade-in">
              <div className="aim-done-check"><CheckCircleIcon size={64} /></div>
              <h3 className="aim-done-title">Module Generated Successfully</h3>
              <p className="aim-done-sub">
                <strong>{bundleName}</strong> with {includedCount} module{includedCount !== 1 ? "s" : ""} and {totalFieldCount} fields has been created and synchronized.
              </p>
              <div className="aim-done-actions">
                <button className="btn primary-btn" onClick={onClose}>Go to Data Manager</button>
                <button className="btn aim-back-btn" onClick={resetToIdle}>Upload Another Document</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
