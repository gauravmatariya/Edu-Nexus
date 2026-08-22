import React, { useState, useEffect } from "react";
import Modal from "../common/Modal";
import PageHeader from "../common/PageHeader";
import { FORM_ACTIVITY_TYPES } from "../../utilities/activityTypes";
import { fetchRecords, fetchModules, fetchBundles, fetchBin, restoreFromBin, permanentlyDeleteFromBin, fetchBinModules, restoreSingleModuleFromBin, fetchRecordKnowledge, fetchFieldHistory, approveRecord, rejectRecord, getAuditTrail } from "../../services/api";
import { useSSE } from "../../hooks/useSSE";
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
const VIEW_BIN     = "bin";     // Level 1b — Recycle Bin

function ExcelManager({ onRefresh, showToast }) {
  // ── Navigation state ─────────────────────────────────────────────────────
  const [view,           setView]           = useState(VIEW_LIST);
  const [openBundle,     setOpenBundle]     = useState(null);   // { bundle, modules }
  const [expandedModule, setExpandedModule] = useState(null);   // sectionName string
  const [showExportPicker, setShowExportPicker] = useState(false);

  const [selectedBundleId, setSelectedBundleId] = useState(null);
  const [selectedModuleId, setSelectedModuleId] = useState(null);
  // ── Recycle Bin state ─────────────────────────────────────────────────────
  const [binEntries,     setBinEntries]     = useState([]);
  const [binLoading,     setBinLoading]     = useState(false);
  // Track which bin entries are expanded to show individual forms
  const [expandedBinIds, setExpandedBinIds] = useState(new Set());
  // Cache of moduleId lists fetched per binId: { [binId]: { loading, data } }
  const [binModuleCache, setBinModuleCache] = useState({});

  // ── Phase 4 Stability: Request generation counter ──────────────────────────
  // Prevents stale/out-of-order API responses from overwriting newer valid data.
  // Each call to loadDbRecords captures the current generation; the .then()
  // only commits state if the generation hasn't changed (i.e., no newer request
  // was started in the meantime).
  const recordsLoadGenRef = React.useRef(0);

  // ── Phase 4 Stability: Initial load tracking ───────────────────────────────
  // Distinguishes the very first data load from background refreshes.
  // Background refreshes must NEVER show a blank loading screen or clear
  // valid state if the new response is empty.
  const initialLoadDoneRef = React.useRef(false);

  useEffect(() => {
    const handleGlobalClick = (e) => {
      if (e.target.closest(".mm-collection-card") || e.target.closest(".mm-card")) {
        return;
      }
      setSelectedBundleId(null);
      setSelectedModuleId(null);
    };

    const handleGlobalKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelectedBundleId(null);
        setSelectedModuleId(null);
      }
    };

    window.addEventListener("click", handleGlobalClick);
    window.addEventListener("keydown", handleGlobalKeyDown);

    return () => {
      window.removeEventListener("click", handleGlobalClick);
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, []);

  const [dbRecords,   setDbRecords]   = useState([]);
  const [allModules,  setAllModules]  = useState([]);
  const [apiBundles,  setApiBundles]  = useState([]);
  const [dataLoading, setDataLoading] = useState(true);

  // Phase 4: Enterprise filtering state
  const [searchQuery,   setSearchQuery]   = useState("");
  const [statusFilter,  setStatusFilter]  = useState("All");
  const [dateFrom,      setDateFrom]      = useState("");
  const [dateTo,        setDateTo]        = useState("");
  const [totalRecords,  setTotalRecords]  = useState(0);
  const [statusFacets,  setStatusFacets]  = useState({});
  const [rejectModal,   setRejectModal]   = useState(null);
  const [auditModal,    setAuditModal]    = useState(null);
  const [historyModal,  setHistoryModal]  = useState(null); // revision history

  // Phase 4: SSE real-time sync
  const { isConnected: sseConnected } = useSSE();

  // ── Data loading ─────────────────────────────────────────────────────────
  //
  // PHASE 4 STABILITY: loadDbRecords uses a generation counter to prevent
  // stale responses from overwriting newer valid data (race-condition guard).
  // The counter is incremented on every call; the .then() callback only
  // commits state if its captured generation is still current.
  const loadDbRecords = React.useCallback((filters = {}) => {
    const myGen = ++recordsLoadGenRef.current;
    const params = {};
    if (filters.status && filters.status !== "All") params.status = filters.status;
    if (filters.search)   params.search   = filters.search;
    if (filters.dateFrom) params.dateFrom = filters.dateFrom;
    if (filters.dateTo)   params.dateTo   = filters.dateTo;
    return fetchRecords(params)
      .then((result) => {
        // Stale-response guard: discard if a newer request has already resolved
        if (myGen !== recordsLoadGenRef.current) {
          console.debug(`[DataManager] Discarding stale records response (gen ${myGen}, current ${recordsLoadGenRef.current})`);
          return;
        }
        // Phase 4: handle both old array response and new paginated envelope
        const records = Array.isArray(result) ? result : (result.data || []);
        const facets  = result.facets?.statusCounts || {};
        const total   = typeof result.total === "number" ? result.total : records.length;
        setDbRecords(records);
        setStatusFacets(facets);
        setTotalRecords(total);
      })
      .catch((err) => {
        // Only log and toast — NEVER clear dbRecords on error.
        // A failed refresh must not erase data that was previously valid.
        console.error("Data Manager fetch error:", err);
        showToast?.("Failed to load data records", "error");
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToast]); // recordsLoadGenRef is a ref — stable, doesn't need to be a dep

  // PHASE 4 STABILITY: loadModules guards against empty responses on background
  // refreshes. If fetchModules() returns [] (slow DB, transient error), and we
  // already have valid modules, we keep the current data.
  const loadModules = React.useCallback(() => {
    return fetchModules()
      .then((result) => {
        const modules = Array.isArray(result) ? result : [];
        if (modules.length > 0) {
          // Always accept non-empty responses
          setAllModules(modules);
        } else if (!initialLoadDoneRef.current) {
          // On the very first load, accept empty (no modules created yet)
          setAllModules([]);
        }
        // On background refreshes: if modules === [], KEEP current allModules.
        // Empty background response is treated as a transient non-authoritative signal.
      })
      .catch((err) => {
        // NEVER clear allModules on error — preserve currently displayed data
        console.error("Data Manager modules fetch error:", err);
        // Do NOT call showToast here — modules refresh in the background silently
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally no showToast dep — module errors are silent background ops

  // Phase 1: Load bundles from API (replaces localStorage reads)
  // PHASE 4 STABILITY: guards against empty/error responses replacing valid bundles
  const loadBundles = React.useCallback(() => {
    return fetchBundles()
      .then((data) => {
        const bundles = Array.isArray(data) ? data : (data.bundles || data.data || []);
        if (bundles.length > 0) {
          // Always accept non-empty bundle responses
          setApiBundles(bundles);
        } else if (!initialLoadDoneRef.current) {
          // On the very first load, accept empty (no bundles yet)
          setApiBundles([]);
        }
        // On background refreshes: if bundles === [], KEEP current apiBundles.
      })
      .catch((err) => {
        // NEVER call setApiBundles([]) on error — that destroys bundle groupings
        // and causes the openBundle sync effect to navigate away from the current view.
        console.error("Data Manager bundles fetch error:", err);
        // Silently degrade — existing bundle data stays visible
      });
  }, []);

  const debounceRef = React.useRef(null);

  // ── INITIAL LOAD ───────────────────────────────────────────────────────────
  // This effect runs ONCE on mount (because loadDbRecords, loadModules, loadBundles
  // are stable useCallback references with empty or [showToast] deps).
  // setDataLoading(true) is ONLY called here — background refreshes must never
  // replace visible data with a loading spinner.
  React.useEffect(() => {
    setDataLoading(true);
    Promise.all([loadDbRecords(), loadModules(), loadBundles()])
      .finally(() => {
        setDataLoading(false);
        initialLoadDoneRef.current = true; // Mark initial load complete
      });
  }, [loadDbRecords, loadModules, loadBundles]);

  // Phase 4 / Component 11: Debounced search
  // Only reloads RECORDS — modules and bundles do not change on search.
  React.useEffect(() => {
    if (!initialLoadDoneRef.current) return; // Skip during initial load
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      loadDbRecords({ status: statusFilter, search: searchQuery, dateFrom, dateTo });
    }, 400);
    return () => clearTimeout(debounceRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  // Phase 4: Re-fetch records when non-search filters change
  // Only reloads RECORDS — modules and bundles are structural, not filter-dependent.
  React.useEffect(() => {
    if (!initialLoadDoneRef.current) return; // Skip during initial load
    loadDbRecords({ status: statusFilter, search: searchQuery, dateFrom, dateTo });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, dateFrom, dateTo]);

  // Sync on save / clear events from Add New Module or AI Manager generation
  // PHASE 4 STABILITY FIX: records_changed and sse:record_workflow_transition
  // should ONLY reload records. They must NOT reload modules or bundles —
  // a record save does not change module/bundle structure. Loading modules/bundles
  // here was the primary cause of transient empty states erasing visible data.
  React.useEffect(() => {
    const handleRecordsChanged = () => {
      loadDbRecords({ status: statusFilter, search: searchQuery, dateFrom, dateTo });
    };
    // modules_created IS a structural event — reload modules + bundles
    const handleModulesCreated = () => {
      loadDbRecords({ status: statusFilter, search: searchQuery, dateFrom, dateTo });
      loadModules();
      loadBundles();
    };
    window.addEventListener("records_changed",              handleRecordsChanged);
    window.addEventListener("modules_created",              handleModulesCreated);
    // SSE record workflow events only affect record status — not structure
    window.addEventListener("sse:record_workflow_transition", handleRecordsChanged);
    return () => {
      window.removeEventListener("records_changed",              handleRecordsChanged);
      window.removeEventListener("modules_created",              handleModulesCreated);
      window.removeEventListener("sse:record_workflow_transition", handleRecordsChanged);
    };
  }, [loadDbRecords, loadModules, loadBundles, statusFilter, searchQuery, dateFrom, dateTo]);

  // ── Real-time sync: SSE events from the server ───────────────────────────
  // The backend now emits SSE events for every bundle and module mutation.
  // These are the authoritative sync channel — they work across tabs, devices,
  // and any scenario where ModuleManager is not currently mounted.
  //
  // Event → action mapping:
  //   bundle_created → reload bundles + modules (new collection appeared)
  //   bundle_updated → reload bundles          (name or default changed)
  //   bundle_deleted → reload bundles + modules (collection + its modules gone)
  //   module_created → reload modules          (form count changed)
  //   module_deleted → reload modules          (form count changed)
  //   module_updated → reload modules          (form metadata changed)
  React.useEffect(() => {
    const reloadBundlesAndModules = () => { loadBundles(); loadModules(); };
    const reloadBundlesOnly       = () => { loadBundles(); };
    const reloadModulesOnly       = () => { loadModules(); };

    window.addEventListener("sse:bundle_created", reloadBundlesAndModules);
    window.addEventListener("sse:bundle_updated", reloadBundlesOnly);
    window.addEventListener("sse:bundle_deleted", reloadBundlesAndModules);
    window.addEventListener("sse:module_created", reloadModulesOnly);
    window.addEventListener("sse:module_deleted", reloadBundlesAndModules); // may also drop empty bundle
    window.addEventListener("sse:module_updated", reloadModulesOnly);

    return () => {
      window.removeEventListener("sse:bundle_created", reloadBundlesAndModules);
      window.removeEventListener("sse:bundle_updated", reloadBundlesOnly);
      window.removeEventListener("sse:bundle_deleted", reloadBundlesAndModules);
      window.removeEventListener("sse:module_created", reloadModulesOnly);
      window.removeEventListener("sse:module_deleted", reloadBundlesAndModules);
      window.removeEventListener("sse:module_updated", reloadModulesOnly);
    };
  }, [loadBundles, loadModules]);

  // ── Fast-path: same-browser window events from ModuleManager ─────────────
  // ModuleManager dispatches "bundles_changed" after every local mutation.
  // This fires immediately (before the SSE round-trip) for a snappier UI.
  // The SSE listener above handles cross-tab / cross-device cases.
  React.useEffect(() => {
    const handleBundlesChanged = () => { loadBundles(); loadModules(); };
    window.addEventListener("bundles_changed", handleBundlesChanged);
    return () => window.removeEventListener("bundles_changed", handleBundlesChanged);
  }, [loadBundles, loadModules]);

  // ── Phase 4 Critical Fix: Show ALL modules, not just those with records ──────────
  // Previously, modules that had no submissions were invisible in Data Manager.
  // Now we start from allModules as the source of truth and attach records.
  // ALSO: if allModules is empty but records exist (race condition), build
  // synthetic modules from the record data so we never show a false empty state.
  const visibleModules = React.useMemo(() => {
    const result = [];

    // Build record map by strict moduleId
    const recordMap = {};
    dbRecords.forEach(r => {
      const key = r.moduleId || "NO_MODULE_ID";
      if (!recordMap[key]) recordMap[key] = [];
      const dataFields = r.formFields || r.fields || {};
      recordMap[key].push({
        ...dataFields,
        _id:              r._id,
        _createdAt:       r.createdAt,
        _status:          r.status,
        _version:         r.version,
        _workflowHistory: r.workflowHistory,
        _submittedAt:     r.submittedAt,
        _approvedAt:      r.approvedAt,
        _rejectedAt:      r.rejectedAt,
      });
    });

    // Start from allModules — every module appears regardless of submission count
    const seenIds = new Set();
    for (const mod of allModules) {
      if (!mod.moduleId) continue;
      const key = mod.moduleId;
      if (seenIds.has(key)) continue;
      seenIds.add(key);

      // Skip Archived/Deprecated modules from the display
      if (mod.lifecycleStatus === "Archived" || mod.lifecycleStatus === "Deprecated") continue;

      const allRecords = recordMap[key] || [];
      const filteredRecords = statusFilter !== "All"
        ? allRecords.filter(r => r._status === statusFilter)
        : allRecords;

      const activity = {
        id:              mod.moduleId,
        sheetSection:    mod.sheetSection || mod.name,
        title:           mod.name,
        name:            mod.name,
        icon:            mod.icon || "📋",
        fields:          mod.fields || [],
        moduleId:        mod.moduleId,
        bundleId:        mod.bundleId,
        lifecycleStatus: mod.lifecycleStatus || "Active",
        _mongoId:        mod._id,
      };
      result.push({ activity, records: filteredRecords, sectionName: mod.name, totalRecords: allRecords.length, moduleId: mod.moduleId, bundleId: mod.bundleId });
    }

    // Fallback: if modules haven't loaded yet but records exist,
    // synthesize module entries from record metadata so Data Manager isn't empty
    if (allModules.length === 0 && dbRecords.length > 0) {
      const syntheticSeen = new Set();
      dbRecords.forEach(r => {
        const key = r.moduleId || "NO_MODULE_ID";
        if (syntheticSeen.has(key)) return;
        syntheticSeen.add(key);
        const moduleName = r.moduleName || r.moduleId || "Unknown Module";
        const allRecords = recordMap[key] || [];
        const filteredRecords = statusFilter !== "All"
          ? allRecords.filter(rec => rec._status === statusFilter)
          : allRecords;
        result.push({
          activity: { id: key, title: moduleName, name: moduleName, icon: "📋", fields: [], moduleId: key, bundleId: r.bundleId },
          records: filteredRecords,
          sectionName: moduleName,
          totalRecords: allRecords.length,
          moduleId: key,
          bundleId: r.bundleId || null,
        });
      });
    }

    return result;
  }, [dbRecords, allModules, statusFilter]);

  // ── Bundle groups ────────────────────────────────────────────────────────────────────────────────────
  // Phase 1: Uses apiBundles from backend instead of localStorage.
  // This makes Data Manager consistent across sessions, devices, and
  // after AI Manager generates new modules.
  const bundleGroups = React.useMemo(() => {
    // Build moduleId → bundleId map from the API bundles
    const moduleBundleMap = {};
    apiBundles.forEach(bundle => {
      const ids = bundle.moduleIds || bundle.modules || [];
      ids.forEach(id => { moduleBundleMap[String(id)] = String(bundle._id || bundle.id); });
    });

    // Also build moduleId from Module.bundleId field for modules created via generate-modules
    allModules.forEach(m => {
      if (m.bundleId && m.moduleId) {
        moduleBundleMap[m.moduleId] = String(m.bundleId);
      }
    });

    // Group visibleModules by bundleId strictly using ID
    const grouped   = {};
    const ungrouped = [];
    visibleModules.forEach(vm => {
      const bundleId = vm.bundleId ? String(vm.bundleId) : (moduleBundleMap[vm.moduleId] || null);
      if (bundleId) {
        if (!grouped[bundleId]) grouped[bundleId] = [];
        grouped[bundleId].push(vm);
      } else {
        ungrouped.push(vm);
      }
    });

    // Build ordered result — only non-empty bundles
    const result = [];
    apiBundles.forEach(bundle => {
      const bundleId = String(bundle._id || bundle.id);
      const items = grouped[bundleId];
      if (items && items.length > 0) {
        result.push({
          bundle: {
            id: bundleId,
            name: bundle.name,
            icon: bundle.icon || "📋",
            subtitle: bundle.subtitle || "",
            accentGrad: bundle.accentGrad || "linear-gradient(135deg, #3b82f6, #6366f1)",
            accentColor: bundle.accentColor || "#3b82f6",
          },
          modules: items,
        });
      }
    });

    // Show ungrouped modules (including those not assigned to any bundle)
    if (ungrouped.length > 0) {
      result.push({
        bundle: {
          id: "__ungrouped__",
          name: "All Modules",
          icon: "📋",
          subtitle: "Modules not assigned to a collection",
          accentGrad: "linear-gradient(135deg, #94a3b8, #64748b)",
          accentColor: "#94a3b8",
        },
        modules: ungrouped,
      });
    }
    return result;
  }, [visibleModules, allModules, apiBundles]);

  // Keep openBundle in sync when records refresh while viewing a bundle
  //
  // PHASE 4 STABILITY FIX: This effect previously navigated back to LIST any time
  // bundleGroups didn't contain the current openBundle — including during transient
  // empty states where allModules or apiBundles temporarily returned [].
  //
  // The fix: only navigate away if the initial load is done AND modules/bundles
  // are non-empty (confirming the data is authoritative). If either is still empty,
  // treat it as a transient state and keep the current view.
  React.useEffect(() => {
    if (openBundle && view === VIEW_BUNDLE) {
      const refreshed = bundleGroups.find(g => g.bundle.id === openBundle.bundle.id);
      if (refreshed) {
        // Update the openBundle reference with the freshest data
        setOpenBundle(refreshed);
      } else {
        // Only navigate away if we are CERTAIN data is fully loaded and authoritative:
        // - Initial load must have completed (initialLoadDoneRef.current === true)
        // - We must have some modules OR bundles (not a transient empty state)
        // If modules/bundles are both empty, this is likely a background refresh
        // that returned empty — keep the current view to preserve the user's context.
        const dataIsAuthoritative = initialLoadDoneRef.current &&
          (allModules.length > 0 || apiBundles.length > 0);
        if (dataIsAuthoritative) {
          // Bundle is genuinely gone (deleted/moved) — go back to list
          console.debug(`[DataManager] Bundle ${openBundle.bundle.id} not found in authoritative data — returning to list`);
          setView(VIEW_LIST);
          setOpenBundle(null);
        }
        // else: transient empty state — stay in current view, data will refresh
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundleGroups, allModules.length, apiBundles.length]);

  // ── getHeaders helper ─────────────────────────────────────────────────
  const getHeaders = React.useCallback((sectionName) => {
    // 1. Check hardcoded modules
    const activity = FORM_ACTIVITY_TYPES.find(a => a.sheetSection === sectionName);
    if (activity && activity.fields && activity.fields.length > 0) {
      return activity.fields.map(f => ({ key: f.name, label: f.label }));
    }
    
    // 2. Check dynamic custom modules
    const customModule = allModules.find(m => m.name === sectionName);
    if (customModule && customModule.fields && customModule.fields.length > 0) {
      return customModule.fields.map(f => ({ key: f.name, label: f.label }));
    }
    
    // 3. Fallback to DB record keys
    const mod = visibleModules.find(m => m.sectionName === sectionName);
    const records = mod ? mod.records : [];
    const firstRecord = records[0];
    if (firstRecord && typeof firstRecord === "object") {
      const actualKeys = Object.keys(firstRecord).filter(k => !k.startsWith("_"));
      if (actualKeys.length > 0) {
        return actualKeys.map(k => ({ key: k, label: formatFieldLabel(k) || k }));
      }
    }
    return [];
  }, [visibleModules, allModules]);

  // ── Export helpers ────────────────────────────────────────────────────
  // Exports ONLY the modules belonging to the currently open bundle
  const exportBundle = React.useCallback((format = "xlsx") => {
    if (!openBundle) return;
    const bundleModules = openBundle.modules;

    if (format === "json") {
      const exportData = bundleModules.map(({ sectionName, records }) => ({
        moduleName: sectionName,
        data: records.map(r => { 
          const { _id, _createdAt, formFields, ...rest } = r; 
          // Flatten formFields into the rest of the object
          return { ...rest, ...(formFields || {}) };
        }),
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
        rows.push([idx + 1, ...headers.map(h => {
          const val = record.formFields && record.formFields[h.key] !== undefined ? record.formFields[h.key] : record[h.key];
          return val !== undefined && val !== null ? val : "";
        })]);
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

    if (format === "pdf" || format === "docx") {
      let htmlContent = `<html><head><title>${safeFileName}</title><style>
        body { font-family: sans-serif; margin: 20px; }
        h1 { text-align: center; color: #333; }
        h2 { border-bottom: 2px solid #ccc; padding-bottom: 5px; margin-top: 30px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px; }
        th, td { border: 1px solid #aaa; padding: 8px; text-align: left; }
        th { background-color: #f3f4f6; }
      </style></head><body>`;
      
      htmlContent += `<h1>${openBundle.bundle.name}</h1>`;
      
      bundleModules.forEach(({ sectionName, records }) => {
        if (records.length === 0) return;
        htmlContent += `<h2>${sectionName}</h2>`;
        htmlContent += `<table><thead><tr><th>Sr. No.</th>`;
        const headers = getHeaders(sectionName);
        headers.forEach(h => { htmlContent += `<th>${h.label}</th>`; });
        htmlContent += `</tr></thead><tbody>`;
        
        records.forEach((record, idx) => {
          htmlContent += `<tr><td>${idx + 1}</td>`;
          headers.forEach(h => {
            let val = record.formFields && record.formFields[h.key] !== undefined ? record.formFields[h.key] : record[h.key];
            if (val === undefined || val === null) val = "";
            htmlContent += `<td>${String(val).replace(/</g, "&lt;").replace(/>/g, "&gt;")}</td>`;
          });
          htmlContent += `</tr>`;
        });
        htmlContent += `</tbody></table>`;
      });
      htmlContent += `</body></html>`;

      if (format === "pdf") {
        const printWindow = window.open("", "_blank");
        printWindow.document.write(htmlContent);
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => {
          printWindow.print();
          printWindow.close();
          showToast(`✅ PDF generated for "${openBundle.bundle.name}"`);
        }, 500);
      } else if (format === "docx") {
        // Create a blob with the HTML content and tell the browser it's a docx
        const blob = new Blob(['\ufeff', htmlContent], {
            type: 'application/msword'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeFileName}.doc`; // .doc is more compatible with simple HTML structure
        a.click();
        URL.revokeObjectURL(url);
        showToast(`✅ Exported "${openBundle.bundle.name}" as DOC Document`);
      }
      return;
    }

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
  // ── Recycle Bin handlers ──────────────────────────────────────────────────
  const openBinView = async () => {
    setView(VIEW_BIN);
    setBinLoading(true);
    try {
      const res = await fetchBin();
      setBinEntries(res.data || []);
    } catch (err) {
      console.error("Bin fetch error:", err);
      showToast?.("Failed to load Recycle Bin", "error");
    } finally {
      setBinLoading(false);
    }
  };

  const handleRestoreFromBin = async (binId, name) => {
    try {
      await restoreFromBin(binId);
      showToast?.(`✅ "${name}" restored to Data Manager`, "success");
      setBinEntries(prev => prev.filter(e => e.binId !== binId));
      // Clear any cached form list for this entry
      setBinModuleCache(prev => { const next = { ...prev }; delete next[binId]; return next; });
      setExpandedBinIds(prev => { const next = new Set(prev); next.delete(binId); return next; });
      loadBundles();
      loadModules();
    } catch (err) {
      console.error("Restore error:", err);
      showToast?.("Failed to restore collection", "error");
    }
  };

  const handlePurgeFromBin = async (binId, name) => {
    if (!window.confirm(`Permanently delete "${name}"? This cannot be undone.`)) return;
    try {
      await permanentlyDeleteFromBin(binId, false);
      showToast?.(`🗑 "${name}" permanently deleted`, "success");
      setBinEntries(prev => prev.filter(e => e.binId !== binId));
      setBinModuleCache(prev => { const next = { ...prev }; delete next[binId]; return next; });
      setExpandedBinIds(prev => { const next = new Set(prev); next.delete(binId); return next; });
    } catch (err) {
      console.error("Purge error:", err);
      showToast?.("Failed to permanently delete collection", "error");
    }
  };

  // ── Toggle bin entry expansion (load forms on first expand) ───────────────
  const toggleBinExpansion = async (binId) => {
    const next = new Set(expandedBinIds);
    if (next.has(binId)) {
      next.delete(binId);
      setExpandedBinIds(next);
      return;
    }
    next.add(binId);
    setExpandedBinIds(next);
    // Fetch form list if not yet cached
    if (!binModuleCache[binId]) {
      setBinModuleCache(prev => ({ ...prev, [binId]: { loading: true, data: [] } }));
      try {
        const res = await fetchBinModules(binId);
        setBinModuleCache(prev => ({ ...prev, [binId]: { loading: false, data: res.data || [] } }));
      } catch (err) {
        console.error("Bin modules fetch error:", err);
        setBinModuleCache(prev => ({ ...prev, [binId]: { loading: false, data: [] } }));
        showToast?.("Failed to load forms in this bin entry", "error");
      }
    }
  };

  // ── Restore a single form from a bin entry ────────────────────────────────
  const handleRestoreSingleModule = async (binId, moduleId, moduleName) => {
    try {
      const res = await restoreSingleModuleFromBin(binId, moduleId);
      showToast?.(`✅ "${moduleName}" restored to "${res.restoredToBundle?.name || 'active collection'}".`, "success");
      // Remove the restored module from the cache
      setBinModuleCache(prev => ({
        ...prev,
        [binId]: {
          ...prev[binId],
          data: (prev[binId]?.data || []).filter(m => m.moduleId !== moduleId),
        },
      }));
      // If the whole bin entry was marked RESTORED, remove it from the list
      if (res.binEntryStatus === "RESTORED") {
        setBinEntries(prev => prev.filter(e => e.binId !== binId));
        setBinModuleCache(prev => { const next = { ...prev }; delete next[binId]; return next; });
        setExpandedBinIds(prev => { const next = new Set(prev); next.delete(binId); return next; });
      } else {
        // Decrement moduleCount in the UI
        setBinEntries(prev => prev.map(e =>
          e.binId === binId ? { ...e, moduleCount: Math.max(0, (e.moduleCount || 1) - 1) } : e
        ));
      }
      loadBundles();
      loadModules();
    } catch (err) {
      console.error("Single module restore error:", err);
      showToast?.(err.response?.data?.error || "Failed to restore form", "error");
    }
  };


  // ── Knowledge History state ──────────────────────────────────────────────
  const [knowledgeData,   setKnowledgeData]   = useState(null);   // knowledge records for current record
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);

  // Load knowledge for a record
  const loadKnowledge = React.useCallback(async (recordId) => {
    if (!recordId) return;
    setKnowledgeLoading(true);
    try {
      const res = await fetchRecordKnowledge(String(recordId));
      if (res.success) setKnowledgeData(res.records || []);
    } catch (err) {
      console.error("Knowledge load error:", err);
      showToast?.("Failed to load knowledge data", "error");
    } finally {
      setKnowledgeLoading(false);
    }
  }, [showToast]);

  // Load field version history
  const loadFieldHistory = async (moduleId, fieldName, fieldLabel, userId) => {
    try {
      const res = await fetchFieldHistory(moduleId, fieldName, userId);
      if (res.success) {
        setHistoryModal({ fieldName, fieldLabel, history: res.history || [] });
      }
    } catch (err) {
      console.error("Field history load error:", err);
      showToast("Failed to load history", "error");
    }
  };

  const currentRecordIdForHooks = React.useMemo(() => {
    if (view === VIEW_MODULE && expandedModule) {
      const moduleData = visibleModules.find(m => m.sectionName === expandedModule);
      if (moduleData && moduleData.records && moduleData.records.length > 0) {
        return moduleData.records[0]?._id;
      }
    }
    return null;
  }, [view, expandedModule, visibleModules]);

  React.useEffect(() => {
    if (currentRecordIdForHooks) {
      loadKnowledge(currentRecordIdForHooks);
    }
  }, [currentRecordIdForHooks, loadKnowledge]);

  // ─────────────────────────────────────────────────────────────────────────
  // LEVEL 3 — Module Form View (read-only)
  // ─────────────────────────────────────────────────────────────────────────
  if (view === VIEW_MODULE && expandedModule) {
    const moduleData = visibleModules.find(m => m.sectionName === expandedModule);
    if (!moduleData) {
      // Module data no longer available (may have been filtered out or removed)
      // Go back to bundle view and show a helpful message
      backToBundle();
      showToast?.("Module data is no longer available", "warning");
      return null;
    }
    const { activity, records, sectionName } = moduleData;
    const headers = getHeaders(sectionName);

    // Auto-load knowledge when module view opens handled by top-level hook

    // Build a map of field knowledge for quick lookups
    const knowledgeMap = {};
    if (knowledgeData) {
      knowledgeData.forEach(kr => {
        if (kr.status === "active") {
          knowledgeMap[kr.fieldName] = kr;
        }
      });
    }

    return (
      <div className="dm-fullscreen-view animate-fade-in">
        {/* Breadcrumb + header */}
        <div className="form-header-bar" style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center" }}>
          <div style={{ justifySelf: "start", display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              className="btn small-btn"
              onClick={() => { backToBundle(); setKnowledgeData(null); }}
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
          <div style={{ justifySelf: "end", display: "flex", gap: "8px", alignItems: "center" }}>
            <span className="module-record-badge">{headers.length} fields</span>
            {knowledgeData && knowledgeData.length > 0 && (
              <span className="module-record-badge" style={{ background: "rgba(16,185,129,0.1)", color: "#10b981", border: "1px solid rgba(16,185,129,0.2)" }}>
                🧠 {knowledgeData.filter(k => k.status === "active").length} knowledge entries
              </span>
            )}
          </div>
        </div>

        {/* Knowledge status bar */}
        {knowledgeLoading && (
          <div style={{ padding: "8px 16px", background: "rgba(99,102,241,0.06)", borderRadius: "var(--radius-sm)", marginTop: "12px", fontSize: "0.82rem", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "8px" }}>
            <span className="spinner" style={{ width: 14, height: 14 }} /> Loading knowledge data...
          </div>
        )}

        {/* Phase 4 — Enterprise Filters */}
        <div style={{ display: "flex", gap: "10px", marginTop: "16px", padding: "12px 14px", background: "var(--bg-secondary)", borderRadius: "var(--radius-md)", border: "1px solid var(--surface-border)", flexWrap: "wrap", alignItems: "center" }}>
          {/* Search */}
          <input
            type="text"
            placeholder="🔍  Search records…"
            className="input-field"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: "1 1 180px", padding: "7px 12px", minWidth: 140 }}
          />
          {/* Status */}
          <select
            className="input-field"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ width: 180, padding: "7px 10px", flexShrink: 0 }}
          >
            <option value="All">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Under Review">Under Review</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Approved">Approved</option>
            <option value="Published">Published</option>
            <option value="Rejected">Rejected</option>
            <option value="Archived">Archived</option>
          </select>
          {/* Date range */}
          <input
            type="date"
            className="input-field"
            title="From date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            style={{ width: 150, padding: "7px 10px", flexShrink: 0 }}
          />
          <input
            type="date"
            className="input-field"
            title="To date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            style={{ width: 150, padding: "7px 10px", flexShrink: 0 }}
          />
          {/* Clear filters */}
          {(searchQuery || statusFilter !== "All" || dateFrom || dateTo) && (
            <button
              onClick={() => { setSearchQuery(""); setStatusFilter("All"); setDateFrom(""); setDateTo(""); }}
              style={{ padding: "6px 12px", borderRadius: 7, border: "1px solid rgba(148,163,184,0.2)", background: "transparent", color: "#94a3b8", fontSize: 12, cursor: "pointer" }}
            >
              Clear
            </button>
          )}
          {/* SSE live indicator */}
          <div title={sseConnected ? "Live — real-time sync active" : "Offline"} style={{ display: "flex", alignItems: "center", gap: 5, marginLeft: "auto", flexShrink: 0 }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: sseConnected ? "#34d399" : "#64748b", animation: sseConnected ? "pulse 2s infinite" : "none" }} />
            <span style={{ fontSize: 11, color: sseConnected ? "#34d399" : "#64748b" }}>{sseConnected ? "Live" : "Offline"}</span>
          </div>
        </div>

        {/* Read-only records */}
        {(() => {
          const filteredRecords = records.filter(r => {
            if (statusFilter !== "All" && (r._status || "Draft") !== statusFilter) return false;
            if (searchQuery) {
              const query = searchQuery.toLowerCase();
              return headers.some(h => {
                const val = r[h.key];
                return val && String(val).toLowerCase().includes(query);
              });
            }
            return true;
          });

          if (filteredRecords.length === 0) {
            return <div style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>No records match your filters.</div>;
          }

          return filteredRecords.map((record, ri) => (
          <div key={ri} className="glass-form module-form animate-slide-up" style={{ marginTop: "16px" }}>
            <div className="module-form-header">
              <h3 className="section-title">
                <span className="module-form-icon">{activity.icon}</span> {activity.title}
              </h3>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <span className={`module-record-badge status-badge ${record._status ? record._status.toLowerCase().replace(' ', '-') : 'draft'}`}>
                  {record._status || "Draft"}
                </span>
                <span className="module-record-badge">{headers.length} fields</span>
                <button
                  type="button"
                  className="btn small-btn outline"
                  style={{ padding: "4px 10px", fontSize: "0.8rem", height: "auto" }}
                  onClick={async () => {
                    try {
                      const res = await getAuditTrail(record._id);
                      if (res.success) setAuditModal({ logs: res.logs, workflowHistory: res.workflowHistory });
                    } catch (e) {
                      showToast?.("Failed to fetch audit trail", "error");
                    }
                  }}
                >
                  📜 Audit Trail
                </button>
                {localStorage.getItem("auth_role") === "institute_admin" && record._status === "Under Review" && (
                  <>
                    <button 
                      type="button" 
                      className="btn primary-btn small-btn" 
                      style={{ padding: "4px 10px", fontSize: "0.8rem", height: "auto" }}
                      onClick={async () => {
                        try {
                          await approveRecord(record._id);
                          showToast?.("✅ Record approved successfully.");
                          loadDbRecords();
                        } catch(e) {
                          showToast?.(e.response?.data?.message || "Failed to approve record.", "error");
                        }
                      }}
                    >
                      ✓ Approve
                    </button>
                    <button 
                      type="button" 
                      className="btn outline small-btn" 
                      style={{ padding: "4px 10px", fontSize: "0.8rem", height: "auto", borderColor: "#ef4444", color: "#ef4444" }}
                      onClick={() => setRejectModal({ recordId: record._id, comments: "" })}
                    >
                      ✕ Reject
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="input-grid">
              {headers.map((hdr, fi) => {
                const rawRecord   = records[ri] || {};
                const value       = rawRecord[hdr.key];
                const displayValue = value !== undefined && value !== null ? String(value) : "";
                const isLongText  = displayValue.length > 100;
                const kr = knowledgeMap[hdr.key];
                return (
                  <div className="input-field" key={fi}>
                    <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>{hdr.label}</span>
                      {kr && (
                        <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                          <span style={{ fontSize: "0.65rem", color: "var(--text-muted)", padding: "1px 6px", background: "rgba(99,102,241,0.08)", borderRadius: "4px" }}>
                            v{kr.version}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const mod = allModules.find(m => m.name === sectionName);
                              loadFieldHistory(mod?.moduleId || sectionName, hdr.key, hdr.label, kr.userId);
                            }}
                            style={{ background: "none", border: "none", cursor: "pointer", fontSize: "0.72rem", color: "#6366f1", padding: "0" }}
                            title="View version history"
                          >
                            📜 History
                          </button>
                        </div>
                      )}
                    </label>
                    {isLongText ? (
                      <textarea readOnly value={displayValue} rows={3} className="mm-input"
                        style={{ cursor: "default", opacity: 0.95, resize: "none" }} />
                    ) : (
                      <input readOnly type="text" className="mm-input" value={displayValue} style={{ cursor: "default", opacity: 0.95 }} />
                    )}
                    {kr && (
                      <div style={{ display: "flex", gap: "10px", marginTop: "4px", fontSize: "0.7rem", color: "var(--text-muted)" }}>
                        <span>Source: {kr.dataSource || "manual"}</span>
                        <span>·</span>
                        <span>Key: {kr.standardKey || kr.fieldName}</span>
                        {kr.confidence < 1 && (
                          <><span>·</span><span>Confidence: {Math.round(kr.confidence * 100)}%</span></>
                        )}
                        {kr.updatedAt && (
                          <><span>·</span><span>Updated: {new Date(kr.updatedAt).toLocaleDateString()}</span></>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ));
        })()}

        {records.length === 0 && (
          <div style={{ padding: "3rem", textAlign: "center", color: "var(--text-secondary)", background: "var(--bg-secondary)", borderRadius: "var(--radius-lg)", border: "1px dashed var(--surface-border)", marginTop: "16px" }}>
            <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>📭</div>
            <p>No records found for this module.</p>
          </div>
        )}

        {/* Version History Modal */}
        {historyModal && (
          <Modal onClose={() => setHistoryModal(null)} maxWidth="600px" style={{ maxHeight: "80vh", overflowY: "auto" }}>
            <h3 style={{ marginTop: 0 }}>📜 Version History — {historyModal.fieldLabel}</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "0.82rem", marginBottom: "16px" }}>
              Field: <strong>{historyModal.fieldName}</strong>
            </p>
            {historyModal.history.length === 0 ? (
              <p style={{ color: "var(--text-secondary)", textAlign: "center", padding: "2rem" }}>No history available for this field.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {historyModal.history.map((h, i) => (
                  <div
                    key={h._id || i}
                    style={{
                      padding: "12px 16px",
                      background: h.status === "active" ? "rgba(16,185,129,0.06)" : "rgba(148,163,184,0.06)",
                      border: `1px solid ${h.status === "active" ? "rgba(16,185,129,0.2)" : "var(--surface-border)"}`,
                      borderRadius: "var(--radius-sm)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                      <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                        Version {h.version}
                        {h.status === "active" && (
                          <span style={{ marginLeft: "8px", fontSize: "0.7rem", color: "#10b981", background: "rgba(16,185,129,0.1)", padding: "2px 8px", borderRadius: "4px" }}>Active</span>
                        )}
                        {h.status === "archived" && (
                          <span style={{ marginLeft: "8px", fontSize: "0.7rem", color: "#94a3b8", background: "rgba(148,163,184,0.1)", padding: "2px 8px", borderRadius: "4px" }}>Archived</span>
                        )}
                      </span>
                      <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                        {h.updatedAt ? new Date(h.updatedAt).toLocaleString() : "—"}
                      </span>
                    </div>
                    <div style={{ fontSize: "0.9rem", color: "var(--text-primary)", wordBreak: "break-word" }}>
                      {h.value || <span style={{ color: "var(--text-muted)", fontStyle: "italic" }}>Empty</span>}
                    </div>
                    <div style={{ display: "flex", gap: "12px", marginTop: "6px", fontSize: "0.7rem", color: "var(--text-muted)" }}>
                      <span>Source: {h.dataSource}</span>
                      <span>By: {h.updatedBy || h.createdBy || "—"}</span>
                      <span>Key: {h.standardKey || h.fieldName}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="modal-actions" style={{ marginTop: "16px" }}>
              <button className="btn small-btn cancel-btn" onClick={() => setHistoryModal(null)}>Close</button>
            </div>
          </Modal>
        )}
        {/* Reject Modal */}
        {rejectModal && (
          <Modal onClose={() => setRejectModal(null)}>
            <h3>Reject Record</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "10px" }}>
              <label>Rejection Comments (Required)</label>
              <textarea 
                className="input-field" 
                rows="4" 
                value={rejectModal.comments} 
                onChange={(e) => setRejectModal({ ...rejectModal, comments: e.target.value })}
                placeholder="Explain why this record is being rejected..."
              />
            </div>
            <div className="modal-actions" style={{ marginTop: "16px" }}>
              <button className="btn outline cancel-btn" onClick={() => setRejectModal(null)}>Cancel</button>
              <button 
                className="btn primary-btn" 
                style={{ background: "#ef4444", borderColor: "#ef4444" }}
                onClick={async () => {
                  try {
                    await rejectRecord(rejectModal.recordId, rejectModal.comments);
                    showToast?.("Record rejected.", "success");
                    setRejectModal(null);
                    loadDbRecords();
                  } catch (err) {
                    showToast?.(err.response?.data?.message || "Failed to reject record.", "error");
                  }
                }}
              >
                Reject Record
              </button>
            </div>
          </Modal>
        )}

        {/* Audit Trail Modal */}
        {auditModal && (
          <Modal onClose={() => setAuditModal(null)} maxWidth="700px" style={{ maxHeight: "80vh", overflowY: "auto" }}>
            <h3>📜 Audit Trail & Lifecycle History</h3>
            
            <div style={{ marginTop: "20px" }}>
              <h4>Workflow Transitions</h4>
              {auditModal.workflowHistory && auditModal.workflowHistory.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "10px" }}>
                  {auditModal.workflowHistory.map((h, i) => (
                    <div key={i} style={{ padding: "10px", background: "var(--bg-secondary)", borderRadius: "var(--radius-sm)", border: "1px solid var(--surface-border)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                        <strong>{h.status}</strong>
                        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{new Date(h.timestamp).toLocaleString()}</span>
                      </div>
                      <div style={{ fontSize: "0.9rem" }}>{h.comments}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>No workflow transitions found.</p>
              )}
            </div>

            <div style={{ marginTop: "24px" }}>
              <h4>Detailed Audit Logs</h4>
              {auditModal.logs && auditModal.logs.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "10px" }}>
                  {auditModal.logs.map((log, i) => (
                    <div key={i} style={{ padding: "10px", background: "rgba(99,102,241,0.05)", borderRadius: "var(--radius-sm)", border: "1px solid rgba(99,102,241,0.1)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                        <strong>{log.action}</strong>
                        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{new Date(log.createdAt).toLocaleString()}</span>
                      </div>
                      <div style={{ fontSize: "0.9rem", color: "var(--text-secondary)" }}>{log.description}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "6px" }}>By User: {log.username || log.userId} ({log.role})</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>No deep audit logs found.</p>
              )}
            </div>

            <div className="modal-actions" style={{ marginTop: "20px" }}>
              <button className="btn outline cancel-btn" onClick={() => setAuditModal(null)}>Close</button>
            </div>
          </Modal>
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
      <div className="dashboard-view animate-fade-in">
        {/* Breadcrumb Bar */}
        <div className="mm-breadcrumb">
          <button className="mm-breadcrumb-back" onClick={backToList}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
            Data Manager
          </button>
          <span className="mm-breadcrumb-sep">›</span>
          <span className="mm-breadcrumb-current">
            <span className="mm-breadcrumb-icon">{bundle.icon}</span>
            {bundle.name}
          </span>
          {bundle.isDefault && <span className="mm-breadcrumb-badge">Default</span>}
          
          <div className="mm-breadcrumb-actions">
            <button
              className="btn outline"
              onClick={() => { onRefresh(); loadDbRecords(); }}
              style={{ border: "1px solid var(--surface-border)", color: "var(--text-secondary)", padding: "6px 12px", borderRadius: "var(--radius-sm)", background: "transparent" }}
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
              📤 Export Data
            </button>
          </div>
        </div>

        {/* Module grid — uses mm-grid / mm-card to match Add New Module */}
        <div className="mm-grid" style={{ marginTop: '24px' }}>
          {bundleModules.map(({ activity, records, sectionName }, idx) => {
            const count      = records.length;
            const fieldCount = activity.fields ? activity.fields.length : getHeaders(sectionName).length;
            return (
              <div
                key={activity.id}
                className={`mm-card ${count > 0 ? "mm-card-filled" : ""} ${selectedModuleId === activity.id ? "selected" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (selectedModuleId === activity.id) {
                    openModuleView(sectionName);
                  } else {
                    setSelectedModuleId(activity.id);
                    setSelectedBundleId(null);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  openModuleView(sectionName);
                }}
                style={{ cursor: "pointer", animationDelay: `${(idx % 10) * 0.04}s` }}
              >
                {count > 0 && (
                  <div className="mm-card-check" title={`${count} record${count !== 1 ? "s" : ""}`}
                    style={{ fontSize: "0.65rem", fontWeight: 800 }}>
                    {count}
                  </div>
                )}
                <div className="mm-card-icon">{activity.icon}</div>
                <div className="mm-card-body">
                  <div className="mm-card-title">{activity.title}</div>
                  <div className="mm-card-meta">
                    {count} record{count !== 1 ? "s" : ""} · {fieldCount} fields
                  </div>
                </div>
                <div className="mm-card-arrow">→</div>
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
            <div style={{ display: "flex", gap: "12px", justifyContent: "center", flexWrap: "wrap" }}>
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
                style={{ padding: "12px 24px", fontSize: "0.95rem", background: "#ef4444", borderColor: "#ef4444" }}
                onClick={() => { setShowExportPicker(false); exportBundle("pdf"); }}
              >
                📥 Download .pdf
              </button>
              <button
                className="btn primary-btn"
                style={{ padding: "12px 24px", fontSize: "0.95rem", background: "#3b82f6", borderColor: "#3b82f6" }}
                onClick={() => { setShowExportPicker(false); exportBundle("docx"); }}
              >
                📥 Download .docx
              </button>
              <button
                className="btn primary-btn"
                style={{ padding: "12px 24px", fontSize: "0.95rem", background: "#10b981", borderColor: "#10b981" }}
                onClick={() => { setShowExportPicker(false); exportBundle("json"); }}
              >
                📥 Download .json
              </button>
              <button
                className="btn primary-btn"
                style={{ padding: "12px 24px", fontSize: "0.95rem", background: "linear-gradient(135deg,#8b5cf6,#6366f1)", borderColor: "#8b5cf6" }}
                onClick={async () => {
                  setShowExportPicker(false);
                  try {
                    const backendApi = (await import("../../services/api")).default;
                    const moduleIds = bundleModules.map(m => {
                      const mod = allModules.find(am => am.moduleId === m.activity.id);
                      return mod ? mod.moduleId : null;
                    }).filter(Boolean);

                    if (moduleIds.length === 0) {
                      showToast("No active modules found in this collection.", "error");
                      return;
                    }

                    showToast("Generating original format export...");
                    
                    const response = await backendApi.post('/exports/request', {
                      strategy: 'TEMPLATE_REPLICA',
                      moduleIds
                    }, { responseType: 'blob' });

                    const contentDisp = response.headers["content-disposition"] || "";
                    let filename = `${bundle.name}_Export.xlsx`;
                    const match = contentDisp.match(/filename="?([^"]+)"?/);
                    if (match) filename = decodeURIComponent(match[1]);
                    
                    const url = URL.createObjectURL(new Blob([response.data]));
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = filename;
                    a.click();
                    URL.revokeObjectURL(url);

                    showToast(`✅ Exported "${bundle.name}" in original format`);
                  } catch (err) {
                    console.error("Original format export failed:", err);
                    showToast("Export failed: " + (err.response?.data?.error || err.message), "error");
                  }
                }}
              >
                📄 Original Format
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
  // LEVEL 1b — Recycle Bin View
  // ─────────────────────────────────────────────────────────────────────────
  if (view === VIEW_BIN) {
    return (
      <div className="animate-fade-in" style={{ padding: "1.5rem 0" }}>
        <button
          onClick={() => setView(VIEW_LIST)}
          style={{
            background: "none", border: "none", color: "var(--text-secondary)",
            cursor: "pointer", fontSize: "0.9rem", marginBottom: "1.5rem",
            display: "flex", alignItems: "center", gap: "6px",
          }}
        >
          ← Back to Data Manager
        </button>
        <h2 style={{ marginBottom: "0.25rem", color: "var(--text-primary)", fontSize: "1.2rem" }}>
          🗑️ Recycle Bin
        </h2>
        <p style={{ color: "var(--text-secondary)", fontSize: "0.82rem", marginBottom: "1.25rem" }}>
          Click the arrow on any entry to expand it and restore individual forms, or use "Restore All" to recover the entire collection.
        </p>
        {binLoading && <p style={{ color: "var(--text-secondary)" }}>Loading...</p>}
        {!binLoading && binEntries.length === 0 && (
          <div style={{
            padding: "3rem", textAlign: "center", color: "var(--text-secondary)",
            border: "1px dashed var(--surface-border)", borderRadius: "var(--radius-lg)",
          }}>
            <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>✅</div>
            Recycle Bin is empty
          </div>
        )}
        {!binLoading && binEntries.map(entry => {
          const isPossibleDuplicate = entry.subtitle?.includes("Possible duplicate") || entry.deleteReason?.includes("Possible duplicate");
          const recordCount  = entry.recordCount || 0;
          const moduleCount  = entry.moduleCount || (entry.moduleIds?.length || 0);
          const deletedDate  = entry.deletedAt ? new Date(entry.deletedAt).toLocaleDateString() : "—";
          const deleteReason = entry.deleteReason || entry.subtitle || "";
          const reasonShort  = deleteReason.length > 80 ? deleteReason.slice(0, 77) + "…" : deleteReason;
          const isExpanded   = expandedBinIds.has(entry.binId);
          const cached       = binModuleCache[entry.binId];
          const hasModules   = moduleCount > 0;

          return (
            <div key={entry.binId} style={{
              borderRadius: "var(--radius-md)",
              border: isPossibleDuplicate
                ? "1px solid rgba(245,158,11,0.35)"
                : "1px solid rgba(239,68,68,0.2)",
              background: isPossibleDuplicate
                ? "rgba(245,158,11,0.04)"
                : "rgba(239,68,68,0.04)",
              marginBottom: "0.75rem",
              overflow: "hidden",
            }}>
              {/* ── Top row ── */}
              <div style={{
                display: "flex", alignItems: "flex-start", justifyContent: "space-between",
                padding: "1rem 1.25rem",
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* Title row with expand toggle */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    {hasModules && (
                      <button
                        title={isExpanded ? "Collapse" : "Expand to see individual forms"}
                        onClick={() => toggleBinExpansion(entry.binId)}
                        style={{
                          background: "none", border: "none", cursor: "pointer",
                          color: "var(--text-secondary)", fontSize: "0.9rem", padding: "0 2px",
                          lineHeight: 1, transition: "transform 0.2s",
                          transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)",
                        }}
                      >
                        ▶
                      </button>
                    )}
                    <strong style={{ color: "var(--text-primary)", fontSize: "0.95rem" }}>
                      {entry.icon || "📁"} {entry.name}
                    </strong>
                    {isPossibleDuplicate && (
                      <span style={{
                        fontSize: "0.7rem", fontWeight: 700, padding: "2px 7px",
                        borderRadius: "10px", background: "rgba(245,158,11,0.15)",
                        color: "#d97706", border: "1px solid rgba(245,158,11,0.3)",
                        letterSpacing: "0.02em", whiteSpace: "nowrap",
                      }}>
                        ⚠ Possible Duplicate
                      </span>
                    )}
                  </div>

                  {/* Stats row */}
                  <div style={{ color: "var(--text-secondary)", fontSize: "0.8rem", marginTop: "4px", display: "flex", gap: "12px", flexWrap: "wrap", paddingLeft: hasModules ? "20px" : "0" }}>
                    {moduleCount > 0 && <span>📦 {moduleCount} form{moduleCount !== 1 ? "s" : ""}</span>}
                    {recordCount > 0 && <span>📄 {recordCount} record{recordCount !== 1 ? "s" : ""}</span>}
                    <span>🗓 Deleted {deletedDate}</span>
                    {entry.expiresAt && (() => {
                      const daysLeft = Math.ceil((new Date(entry.expiresAt) - Date.now()) / (1000 * 60 * 60 * 24));
                      const isUrgent = daysLeft <= 3;
                      const isExpired = daysLeft <= 0;
                      return (
                        <span style={{
                          color: isExpired ? "#ef4444" : isUrgent ? "#f59e0b" : "#64748b",
                          fontWeight: isUrgent ? 700 : 400,
                        }}>
                          {isExpired
                            ? "⚠️ Eligible for auto-purge"
                            : `⏳ Auto-purge in ${daysLeft} day${daysLeft !== 1 ? "s" : ""}`}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Delete reason (if any) */}
                  {reasonShort && !isPossibleDuplicate && (
                    <div style={{ color: "var(--text-secondary)", fontSize: "0.75rem", marginTop: "3px", opacity: 0.75, paddingLeft: hasModules ? "20px" : "0" }}>
                      {reasonShort}
                    </div>
                  )}
                  {isPossibleDuplicate && reasonShort && (
                    <div style={{ color: "#d97706", fontSize: "0.75rem", marginTop: "3px", fontStyle: "italic", paddingLeft: hasModules ? "20px" : "0" }}>
                      {reasonShort}
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: "0.5rem", marginLeft: "1rem", flexShrink: 0 }}>
                  <button
                    onClick={() => handleRestoreFromBin(entry.binId, entry.name)}
                    title="Restore all forms in this entry"
                    style={{
                      background: "rgba(16,185,129,0.1)", border: "1px solid rgba(16,185,129,0.3)",
                      color: "#10b981", padding: "5px 12px", borderRadius: "var(--radius-sm)",
                      cursor: "pointer", fontSize: "0.8rem", fontWeight: 600,
                    }}
                  >
                    ↶ Restore All
                  </button>
                  <button
                    onClick={() => handlePurgeFromBin(entry.binId, entry.name)}
                    style={{
                      background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)",
                      color: "#ef4444", padding: "5px 12px", borderRadius: "var(--radius-sm)",
                      cursor: "pointer", fontSize: "0.8rem", fontWeight: 600,
                    }}
                  >
                    Delete Forever
                  </button>
                </div>
              </div>

              {/* ── Expanded: individual forms list ── */}
              {isExpanded && (
                <div style={{
                  borderTop: "1px solid rgba(239,68,68,0.15)",
                  background: "rgba(0,0,0,0.12)",
                  padding: "0.5rem 1rem 0.75rem 2.5rem",
                }}>
                  {cached?.loading && (
                    <div style={{ color: "var(--text-secondary)", fontSize: "0.82rem", padding: "0.5rem 0" }}>
                      Loading forms…
                    </div>
                  )}
                  {!cached?.loading && cached?.data?.length === 0 && (
                    <div style={{ color: "var(--text-secondary)", fontSize: "0.82rem", padding: "0.5rem 0", fontStyle: "italic" }}>
                      No individual forms found in this entry.
                    </div>
                  )}
                  {!cached?.loading && cached?.data?.map(mod => (
                    <div key={mod.moduleId} style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between",
                      padding: "0.45rem 0.75rem", borderRadius: "6px", marginBottom: "0.3rem",
                      background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)",
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "1rem" }}>{mod.icon || "📋"}</span>
                        <div>
                          <div style={{ color: "var(--text-primary)", fontSize: "0.88rem", fontWeight: 600 }}>
                            {mod.name}
                          </div>
                          <div style={{ color: "var(--text-secondary)", fontSize: "0.74rem" }}>
                            {mod.fields} field{mod.fields !== 1 ? "s" : ""}
                            {mod.isDefault && <span style={{ marginLeft: 6, color: "#6366f1", fontWeight: 600 }}>Default</span>}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => handleRestoreSingleModule(entry.binId, mod.moduleId, mod.name)}
                        style={{
                          background: "rgba(16,185,129,0.12)", border: "1px solid rgba(16,185,129,0.3)",
                          color: "#10b981", padding: "4px 10px", borderRadius: "5px",
                          cursor: "pointer", fontSize: "0.77rem", fontWeight: 600, whiteSpace: "nowrap",
                        }}
                      >
                        ↶ Restore Form
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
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
        <button
          title="Recycle Bin"
          onClick={openBinView}
          style={{
            background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)",
            color: "#ef4444", padding: "6px 12px",
            borderRadius: "var(--radius-sm)", fontSize: "0.85rem",
            cursor: "pointer", display: "flex", alignItems: "center", gap: "5px",
          }}
        >
          🗑️ Recycle Bin
        </button>
      </PageHeader>


      {/* Loading state */}
      {dataLoading && visibleModules.length === 0 && (
        <div style={{
          padding: "4rem 2rem", textAlign: "center",
          color: "var(--text-secondary)", background: "var(--bg-secondary)",
          borderRadius: "var(--radius-lg)", border: "1px dashed var(--surface-border)",
        }}>
          <div className="spinner" style={{ width: 36, height: 36, margin: "0 auto 1rem" }} />
          <p style={{ fontSize: "0.9rem" }}>Loading your data…</p>
        </div>
      )}

      {/* Empty state - only when not loading */}
      {!dataLoading && visibleModules.length === 0 && (
        <div style={{
          padding: "4rem 2rem", textAlign: "center",
          color: "var(--text-secondary)", background: "var(--bg-secondary)",
          borderRadius: "var(--radius-lg)", border: "1px dashed var(--surface-border)",
        }}>
          <div style={{ fontSize: "2.5rem", marginBottom: "1rem" }}>📭</div>
          <h3 style={{ marginBottom: "0.5rem", color: "var(--text-primary)" }}>No Modules Yet</h3>
          <p style={{ fontSize: "0.9rem", maxWidth: "380px", margin: "0 auto" }}>
            Go to <strong>Add New Module</strong> to create your first module collection, then fill and submit records.
          </p>
        </div>
      )}

      {/* Bundle cards */}
      {bundleGroups.length > 0 && (
        <div className="mm-bundle-list">
          {bundleGroups.map((group, idx) => {
            const { bundle, modules: bundleModules } = group;
            const bundleRecordCount = bundleModules.reduce((sum, m) => sum + m.records.length, 0);

            return (
              <div
                key={bundle.id}
                className={`mm-collection-card animate-fade-in ${selectedBundleId === bundle.id ? "selected" : ""}`}
                style={{ animationDelay: `${idx * 0.07}s`, '--accent-grad': bundle.accentGrad || 'linear-gradient(135deg,#6366f1,#8b5cf6)', '--accent-color': bundle.accentColor || '#6366f1' }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (selectedBundleId === bundle.id) {
                    openBundleView(group);
                  } else {
                    setSelectedBundleId(bundle.id);
                    setSelectedModuleId(null);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  openBundleView(group);
                }}
              >
                <div className="mm-collection-card-bg" />
                <div className="mm-collection-card-inner">
                  <div className="mm-collection-icon-wrap">
                    <span className="mm-collection-icon">{bundle.icon}</span>
                  </div>
                  <div className="mm-collection-info">
                    <div className="mm-collection-title">{bundle.name}</div>
                    <div className="mm-collection-sub">{bundle.subtitle || (bundle.isDefault ? "Default Modules" : "Custom Collection")}</div>
                  </div>
                  {bundle.isDefault && <span className="mm-collection-default-badge">Default</span>}
                </div>
                <div className="mm-collection-stats">
                  <div className="mm-collection-stat">
                    <span className="mm-collection-stat-num">{bundleModules.length}</span>
                    <span className="mm-collection-stat-label">Modules</span>
                  </div>
                  {bundleRecordCount > 0 && (
                    <div className="mm-collection-stat">
                      <span className="mm-collection-stat-num" style={{ color: '#10b981' }}>{bundleRecordCount}</span>
                      <span className="mm-collection-stat-label">Records</span>
                    </div>
                  )}
                </div>
                {bundleRecordCount > 0 && (
                  <div className="mm-collection-progress">
                    <div className="mm-collection-progress-bar" style={{ width: `100%`, background: '#10b981' }} />
                  </div>
                )}
                <div className="mm-collection-arrow">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ExcelManager;
