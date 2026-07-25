import React, { useState, useEffect, useCallback } from "react";
// eslint-disable-next-line
// eslint-disable-next-line
import { fetchModules, createModule, updateModule, deleteModule, submitBulkActivity, updateModuleRoleAccess, saveUserData, fetchUserData, clearUserData, sendAllModules, resetAllModules, sendModule, sendModuleBatch, fetchFacultyDepartments, fetchFacultyByDepartment, changeModuleTemplate, duplicateModule } from "../../services/api";
import { autoSelectIcon } from "../../utils/iconService";
import AIManager from "./AIManager";
import AutoFillDialog    from "./AutoFillDialog";
import AutoFillProgress  from "./AutoFillProgress";
import AutoFillPreview   from "./AutoFillPreview";
import MissingFieldsPopup from "./MissingFieldsPopup";
import ConflictResolver  from "./ConflictResolver";
import { analyzeAutoFill, learnAutoFill } from "../../services/api";
import Portal from "../common/Portal";

// ── Icons ──
function PlusIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>; }
function CheckIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>; }
function TrashIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>; }

function ShieldIcon()  { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>; }
function SettingsIcon(){ return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>; }
function SendIcon()    { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>; }
function PaperSendIcon(){ return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>; }



// ── Role badges ──
const ROLE_LABELS = { faculty: "Faculty", student: "Student" };
const ROLE_COLORS = { faculty: "#6366f1", student: "#10b981" };

// ── Bundle Registry (Frontend-Only localStorage) ──
function useBundleRegistry(modules) {
  const [bundles, setBundles] = useState([]);
  const [moduleBundleMap, setModuleBundleMap] = useState({});

  useEffect(() => {
    // 1. Load bundles from localStorage
    let savedBundles = [];
    try {
      savedBundles = JSON.parse(localStorage.getItem("edunexus_bundles") || "[]");
      if (!Array.isArray(savedBundles)) savedBundles = [];
    } catch(e) { savedBundles = []; }

    // Filter invalid, corrupted, or unnamed bundles
    let currentBundles = savedBundles.filter(b => 
      b && typeof b === "object" && 
      typeof b.id === "string" && b.id.trim() !== "" &&
      typeof b.name === "string" && b.name.trim() !== ""
    );

    // Remove duplicates by ID (keep first occurrence)
    const seenIds = new Set();
    currentBundles = currentBundles.filter(b => {
      if (seenIds.has(b.id)) return false;
      seenIds.add(b.id);
      return true;
    });

    // 2. Ensure "2026 Data" default bundle exists
    if (!currentBundles.find(b => b.id === "bundle_2026_data")) {
      const defaultBundle = {
        id: "bundle_2026_data",
        name: "2026 Data",
        icon: "🗂️",
        subtitle: "Default Modules",
        accentGrad: "linear-gradient(135deg, #6366f1, #8b5cf6)",
        accentColor: "#6366f1",
        isDefault: true,
      };
      currentBundles = [defaultBundle, ...currentBundles];
    }
    
    // Always sync back the cleaned up bundles to prevent future corruptions
    localStorage.setItem("edunexus_bundles", JSON.stringify(currentBundles));
    setBundles(currentBundles);

    // 3. Load module->bundle mapping
    let savedMap = {};
    try {
      savedMap = JSON.parse(localStorage.getItem("edunexus_module_bundle_map") || "{}");
      if (typeof savedMap !== "object") savedMap = {};
    } catch(e) { savedMap = {}; }
    
    const currentMap = { ...savedMap };
    let mapUpdated = false;
    const validModuleIds = new Set(modules.map(m => m.moduleId));

    // 4. Auto-map all backend 'isDefault' modules to the "2026 Data" bundle if not mapped
    modules.forEach(m => {
      if (m.isDefault && currentMap[m.moduleId] !== "bundle_2026_data") {
        currentMap[m.moduleId] = "bundle_2026_data";
        mapUpdated = true;
      }
    });
    
    // Clean up mapping for modules that no longer exist in the backend
    Object.keys(currentMap).forEach(mId => {
      if (!validModuleIds.has(mId)) {
        delete currentMap[mId];
        mapUpdated = true;
      }
    });

    if (mapUpdated) {
      localStorage.setItem("edunexus_module_bundle_map", JSON.stringify(currentMap));
    }
    setModuleBundleMap(currentMap);

  }, [modules]);

  const createBundle = (bundleDef) => {
    const newBundle = {
      id: "bundle_" + Date.now(),
      ...bundleDef,
      isDefault: false
    };
    const newBundles = [...bundles, newBundle];
    setBundles(newBundles);
    localStorage.setItem("edunexus_bundles", JSON.stringify(newBundles));
    return newBundle;
  };

  const deleteBundle = (bundleId) => {
    const newBundles = bundles.filter(b => b.id !== bundleId);
    setBundles(newBundles);
    localStorage.setItem("edunexus_bundles", JSON.stringify(newBundles));
    
    const newMap = { ...moduleBundleMap };
    Object.keys(newMap).forEach(mId => {
      if (newMap[mId] === bundleId) delete newMap[mId];
    });
    setModuleBundleMap(newMap);
    localStorage.setItem("edunexus_module_bundle_map", JSON.stringify(newMap));
  };

  const assignModuleToBundle = (moduleId, bundleId) => {
    const newMap = { ...moduleBundleMap, [moduleId]: bundleId };
    setModuleBundleMap(newMap);
    localStorage.setItem("edunexus_module_bundle_map", JSON.stringify(newMap));
  };

  const getModulesForBundle = (bundleId, allModules) => {
    return allModules.filter(m => moduleBundleMap[m.moduleId] === bundleId);
  };

  const updateBundle = (bundleId, newName) => {
    const newBundles = bundles.map(b => b.id === bundleId ? { ...b, name: newName } : b);
    setBundles(newBundles);
    localStorage.setItem("edunexus_bundles", JSON.stringify(newBundles));
  };

  return { bundles, moduleBundleMap, createBundle, updateBundle, deleteBundle, assignModuleToBundle, getModulesForBundle };
}

function ModuleManager({ showToast, onRefresh, onNavigate }) {
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeModule, setActiveModule] = useState(null);
  const [filledModules, setFilledModules] = useState({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreateBundleModal, setShowCreateBundleModal] = useState(false);
  const [editingModule, setEditingModule] = useState(null);
  const [showSummary, setShowSummary] = useState(false);
  const [showSendBatchModal, setShowSendBatchModal] = useState(false);
  const [batchPreselect, setBatchPreselect] = useState(null);
  const [showAIManager, setShowAIManager] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [roleAccessEditing, setRoleAccessEditing] = useState(null);
  
  // ── New Bundle State ──
  const [activeBundleId, setActiveBundleId] = useState(null); // null = bundle list view
  const { bundles, createBundle, updateBundle, deleteBundle, assignModuleToBundle, getModulesForBundle } = useBundleRegistry(modules);
  const [selectedBundleId, setSelectedBundleId] = useState(null);
  const [showCustomizeDropdown, setShowCustomizeDropdown] = useState(false);
  const [renameBundle, setRenameBundle] = useState(null);
  const [deleteBundleConfirm, setDeleteBundleConfirm] = useState(null);

  const role = localStorage.getItem("auth_role");
  const isStudent = role === "student";
  const isAdmin = role === "university_admin" || role === "institute_admin" || role === "super_admin" || role === "admin";

  const loadModules = useCallback(async () => {
    try { setLoading(true); const data = await fetchModules(); setModules(data); }
    catch (e) { console.error("Failed to load modules:", e); showToast?.("Failed to load modules", "error"); }
    finally { setLoading(false); }
  }, [showToast]);

  useEffect(() => { loadModules(); }, [loadModules]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (e.target && e.target.closest && (
        e.target.closest('.mm-top-customize-btn') || 
        e.target.closest('.mm-customize-toggle') ||
        e.target.closest('.mm-collection-floating-popup')
      )) {
        return; // Clicked toggle button or floating popup
      }
      setShowCustomizeDropdown(false);
    };
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, []);

  // ── Form handling ──
  const handleFormSave = async (moduleData, formValues) => {
    try {
      const userId = localStorage.getItem("auth_userId");
      await saveUserData(userId, moduleData.name, formValues);
      showToast?.(`✅ ${moduleData.name} saved successfully`);
      // Tell ExcelManager (Data Manager) to reload its records
      window.dispatchEvent(new Event("records_changed"));
      onRefresh?.();
      return true;
    } catch (e) {
      const msg = e.response?.data?.message || e.message || "Failed to save data";
      console.error("handleFormSave error:", msg, e);
      showToast?.(msg, "error");
      throw e;
    }
  };

  const removeFilledModule = (moduleId) => {
    setFilledModules(prev => { const n = { ...prev }; delete n[moduleId]; return n; });
  };

  // ── Final Submission ──
  const handleFinalSubmit = async () => {
    const entries = Object.values(filledModules);
    if (entries.length === 0) { showToast?.("No module data to submit", "error"); return; }
    setSubmitting(true);
    try {
      const now = new Date();
      const fileName = `academic_data_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,"0")}${String(now.getDate()).padStart(2,"0")}_${String(now.getHours()).padStart(2,"0")}${String(now.getMinutes()).padStart(2,"0")}`;
      const parsedData = entries.map(entry => ({
        section: entry.module.sheetSection,
        rows: [entry.module.fields.map(f => entry.values[f.name] || "")]
      }));

      await submitBulkActivity(fileName, parsedData);
      showToast?.(`🎉 ${entries.length} module(s) submitted as "${fileName}"`);

      setFilledModules({});
      setShowSummary(false);
      onRefresh?.();
    } catch (e) { showToast?.(e.response?.data?.error || "Submission failed: " + e.message, "error"); }
    finally { setSubmitting(false); }
  };

  // ── Create Module ──
  const handleCreateModule = async (moduleData) => {
    try {
      const createdMod = await createModule(moduleData);
      // Backend returns the newly created module (or at least success). 
      // Assuming it returns { module: {...} } or the module object directly.
      const newModuleId = createdMod.module ? createdMod.module.moduleId : (createdMod.moduleId || moduleData.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
      
      if (activeBundleId) {
        assignModuleToBundle(newModuleId, activeBundleId);
      }
      showToast?.("✅ Module created successfully");
      setShowCreateModal(false);
      loadModules();
    } catch (e) { showToast?.(e.response?.data?.error || "Failed to create module", "error"); }
  };

  // ── Edit Module ──
  const handleEditModule = async (moduleData) => {
    try {
      await updateModule(editingModule._id, moduleData);
      showToast?.("✅ Module updated successfully");
      setEditingModule(null);
      loadModules();
    } catch (e) { showToast?.(e.response?.data?.error || "Failed to update module", "error"); }
  };

  // ── Delete Module ──
  const handleDeleteModule = async (id) => {
    if (!window.confirm("Delete this custom module? This cannot be undone.")) return;
    try { await deleteModule(id); showToast?.("Module deleted"); loadModules(); }
    catch (e) { showToast?.(e.response?.data?.error || "Failed to delete", "error"); }
  };

  // ── Duplicate Module ──
  const handleDuplicateModule = async (id) => {
    try {
      await duplicateModule(id);
      showToast?.("Module duplicated successfully");
      loadModules();
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to duplicate", "error");
    }
  };

  // ── Send Module (bulk all → now opens batch modal with all modules pre-selected) ──
  const handleSendModule = () => {
    setBatchPreselect(null); // no pre-selection → all modules available
    setShowSendBatchModal(true);
  };

  // ── Send Specific Module (per-card → opens batch modal pre-selecting that module) ──
  const handleSendSpecificModule = (mod) => {
    setBatchPreselect(mod);  // pre-select this module
    setShowSendBatchModal(true);
  };

  // ── Called by SendBatchModal when admin confirms ──
  const handleBatchSend = async (batchName, selectedModuleIds, targetRoles, facultyTarget, targetDepartments, targetUserIds) => {
    try {
      const res = await sendModuleBatch(batchName, selectedModuleIds, targetRoles, facultyTarget, targetDepartments, targetUserIds);
      showToast?.(res.message || `Module "${batchName}" sent successfully`);
      setShowSendBatchModal(false);
      setBatchPreselect(null);
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to send module", "error");
    }
  };

  // ── Reset Modules ──
  const handleResetModules = async () => {
    if (!window.confirm("Are you sure you want to reset assigned modules? This will remove all associated records for your scope.")) return;
    try {
      const res = await resetAllModules();
      showToast?.(res.message || "Modules reset successfully");
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to reset modules", "error");
    }
  };

  // ── Update Role Access (Super Admin) ──
  const handleRoleAccessUpdate = async (moduleId, newRoleAccess) => {
    try {
      await updateModuleRoleAccess(moduleId, newRoleAccess);
      showToast?.("✅ Role access updated");
      setRoleAccessEditing(null);
      loadModules();
    } catch (e) { showToast?.(e.response?.data?.error || "Failed to update role access", "error"); }
  };

  const filledCount = Object.keys(filledModules).length;

  // ── Active Module Form ──
  if (activeModule) {
    return (
      <div className="dashboard-view animate-fade-in">
        <div className="form-header-bar">
          <button className="btn icon-btn" onClick={() => setActiveModule(null)}>← Back to Modules</button>
          <h2>{activeModule.icon} {activeModule.name}</h2>
          <span className="module-record-badge">{activeModule.fields.length} fields</span>
        </div>
        <DynamicForm module={activeModule}
            showToast={showToast}
          onSave={(values, updatedFields) => handleFormSave(activeModule, values, updatedFields)}
          onCancel={() => setActiveModule(null)}
          onClear={() => { removeFilledModule(activeModule.moduleId); setActiveModule(null); }} />
      </div>
    );
  }

  // ── Summary View ──
  if (showSummary) {
    return (
      <div className="dashboard-view animate-fade-in">
        <div className="form-header-bar">
          <button className="btn icon-btn" onClick={() => setShowSummary(false)}>← Back</button>
          <h2>📦 Submission Summary</h2>
          <div style={{width:44}}/>
        </div>
        <div className="glass-form" style={{padding:"24px"}}>
          <p style={{color:"var(--text-secondary)",marginBottom:"20px"}}>
            You have filled <strong style={{color:"var(--primary-hover)"}}>{filledCount}</strong> module(s). Review and submit to generate a combined data file.
          </p>
          {Object.entries(filledModules).map(([id, entry]) => (
            <div key={id} className="module-summary-row">
              <div style={{display:"flex",alignItems:"center",gap:"10px",flex:1}}>
                <span style={{fontSize:"1.4rem"}}>{entry.module.icon}</span>
                <div>
                  <div style={{fontWeight:700,color:"var(--text-primary)"}}>{entry.module.name}</div>
                  <div style={{fontSize:"0.75rem",color:"var(--text-muted)"}}>{entry.module.fields.length} fields • Saved {new Date(entry.savedAt).toLocaleTimeString()}</div>
                </div>
              </div>
              <button className="btn icon-btn" style={{color:"var(--error)"}} onClick={() => removeFilledModule(id)}><TrashIcon/></button>
            </div>
          ))}
          <div style={{display:"flex",justifyContent:"flex-end",gap:"10px",marginTop:"24px",paddingTop:"16px",borderTop:"1px solid var(--surface-border)"}}>
            <button className="btn icon-btn" onClick={() => setShowSummary(false)}>← Add More</button>
            <button className="btn primary-btn small-btn" onClick={handleFinalSubmit} disabled={submitting}>
              {submitting ? <><span className="spinner" style={{width:16,height:16}}/> Generating...</> : "🚀 Generate Final Data"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Bundle / Module Views ──
  if (loading) return <div className="dashboard-loading"><span className="spinner"/><p>Loading Modules...</p></div>;

  const activeBundle = activeBundleId ? bundles.find(b => b.id === activeBundleId) : null;
  
  return (
    <div className={`dashboard-view animate-fade-in ${isStudent ? "student-module-view" : ""}`}>
      {/* ── BUNDLE LIST VIEW ── */}
      {!activeBundleId && (
        <>
          {/* Toolbar */}
          <div className="mm-toolbar">
            <div>
              <h2 style={{fontSize:"1.4rem",fontWeight:800,color:"var(--text-primary)"}}>
                {isStudent ? "📚 My Academic Modules" : "📝 Add New Module"}
              </h2>
              <p style={{color:"var(--text-secondary)",fontSize:"0.88rem",marginTop:"2px"}}>
                {isStudent
                  ? "Select a collection to add your academic records"
                  : "Manage your module collections"}
              </p>
            </div>
            <div style={{display:"flex",gap:"10px",alignItems:"center"}}>
              {filledCount > 0 && (
                <button className="btn primary-btn small-btn" onClick={() => setShowSummary(true)}>
                  📦 Review &amp; Submit ({filledCount})
                </button>
              )}

              {!isStudent && (
                <button className="btn primary-btn small-btn aim-trigger-btn" onClick={() => setShowAIManager(true)}>
                  🤖 AI Manager
                </button>
              )}

              {!isStudent && (
                <div style={{ position: 'relative', display: 'inline-block' }}>
                  <button 
                    className="btn primary-btn small-btn mm-top-customize-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
                      const targetId = selectedBundleId || (bundles.length > 0 ? bundles[0].id : null);
                      if (!targetId) {
                        showToast?.("Please create a collection first to customize", "error");
                        return;
                      }
                      if (!selectedBundleId && targetId) {
                        setSelectedBundleId(targetId);
                      }
                      setShowCustomizeDropdown(prev => !prev);
                    }}
                    style={{
                      opacity: (selectedBundleId || bundles.length > 0) ? 1 : 0.7,
                      cursor: "pointer",
                      background: (selectedBundleId || bundles.length > 0) ? "rgba(255, 255, 255, 0.2)" : "rgba(255, 255, 255, 0.1)"
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3"></circle>
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                    </svg>
                    Customize
                  </button>

                  {showCustomizeDropdown && (selectedBundleId || bundles.length > 0) && (
                    <div className="mm-collection-floating-popup">
                      <button 
                        className="mm-collection-popup-item"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowCustomizeDropdown(false);
                          const activeId = selectedBundleId || bundles[0]?.id;
                          const b = bundles.find(bd => bd.id === activeId);
                          if (b) setRenameBundle(b);
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                        Rename Collection
                      </button>
                      <button 
                        className="mm-collection-popup-item danger"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowCustomizeDropdown(false);
                          const activeId = selectedBundleId || bundles[0]?.id;
                          const b = bundles.find(bd => bd.id === activeId);
                          if (b) setDeleteBundleConfirm(b);
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
                        Delete Collection
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!isStudent && (
                <button className="btn primary-btn small-btn" style={{background:"linear-gradient(135deg,#10b981,#059669)"}} onClick={() => setShowCreateBundleModal(true)}>
                  <PlusIcon/> Create Collection
                </button>
              )}
            </div>
          </div>
          
          {/* Bundle Grid — Premium Collection Cards */}
          <div className="mm-bundle-list">
            {bundles.map((bundle, idx) => {
              const bundleModules = getModulesForBundle(bundle.id, modules);
              const bundleFilledCount = Object.values(filledModules).filter(e => bundleModules.some(m => m.moduleId === e.module.moduleId)).length;
              const pct = bundleModules.length ? Math.round((bundleFilledCount / bundleModules.length) * 100) : 0;
              return (
                <div
                  key={bundle.id}
                  className={`mm-collection-card animate-fade-in ${selectedBundleId === bundle.id ? "selected" : ""}`}
                  style={{ animationDelay: `${idx * 0.07}s`, '--accent-grad': bundle.accentGrad || 'linear-gradient(135deg,#6366f1,#8b5cf6)', '--accent-color': bundle.accentColor || '#6366f1' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedBundleId(bundle.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setActiveBundleId(bundle.id);
                  }}
                >
                  <div className="mm-collection-card-bg" />
                  <div className="mm-collection-card-inner" style={{ position: 'relative' }}>
                    <div className="mm-collection-icon-wrap">
                      <span className="mm-collection-icon">{bundle.icon}</span>
                    </div>
                    <div className="mm-collection-info">
                      <div className="mm-collection-title">{bundle.name}</div>
                      <div className="mm-collection-sub">{bundle.subtitle || (bundle.isDefault ? "Default Modules" : "Collection")}</div>
                    </div>
                    {bundle.isDefault && <span className="mm-collection-default-badge">Default</span>}
                  </div>
                  <div className="mm-collection-stats">
                    <div className="mm-collection-stat">
                      <span className="mm-collection-stat-num">{bundleModules.length}</span>
                      <span className="mm-collection-stat-label">Modules</span>
                    </div>
                    {bundleFilledCount > 0 && (
                      <div className="mm-collection-stat">
                        <span className="mm-collection-stat-num" style={{ color: '#10b981' }}>{bundleFilledCount}</span>
                        <span className="mm-collection-stat-label">Filled</span>
                      </div>
                    )}
                  </div>
                  {bundleFilledCount > 0 && (
                    <div className="mm-collection-progress">
                      <div className="mm-collection-progress-bar" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                  <div 
                    className="mm-collection-arrow"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveBundleId(bundle.id);
                    }}
                    style={{ cursor: "pointer", zIndex: 10 }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ── BUNDLE DETAIL VIEW ── */}
      {activeBundleId && activeBundle && (
        <>
          {/* Breadcrumb Bar */}
          <div className="mm-breadcrumb">
            <button className="mm-breadcrumb-back" onClick={() => setActiveBundleId(null)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
              Add New Module
            </button>
            <span className="mm-breadcrumb-sep">›</span>
            <span className="mm-breadcrumb-current">
              <span className="mm-breadcrumb-icon">{activeBundle.icon}</span>
              {activeBundle.name}
            </span>
            {activeBundle.isDefault && <span className="mm-breadcrumb-badge">Default</span>}
            
            <div className="mm-breadcrumb-actions">
              {filledCount > 0 && (
                <button className="btn primary-btn small-btn" onClick={() => setShowSummary(true)}>
                  📦 Review &amp; Submit ({filledCount})
                </button>
              )}
              <div style={{ position: 'relative', display: 'inline-block' }}>
                <button 
                  className={`btn small-btn mm-customize-toggle ${showCustomizeDropdown ? "mm-customize-active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
                    setShowCustomizeDropdown(prev => !prev);
                  }}
                >
                  <SettingsIcon/> Customize
                </button>
                {showCustomizeDropdown && activeBundleId && (
                  <div className="mm-collection-floating-popup" style={{ top: '38px', right: 0 }}>
                    <button 
                      className="mm-collection-popup-item"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowCustomizeDropdown(false);
                        const b = bundles.find(bd => bd.id === activeBundleId);
                        if (b) setRenameBundle(b);
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                      Rename Collection
                    </button>
                    <button 
                      className="mm-collection-popup-item danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowCustomizeDropdown(false);
                        const b = bundles.find(bd => bd.id === activeBundleId);
                        if (b) setDeleteBundleConfirm(b);
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
                      Delete Collection
                    </button>
                  </div>
                )}
              </div>
              <button className="btn primary-btn small-btn" style={{background:"linear-gradient(135deg,#10b981,#059669)"}} onClick={() => setShowCreateModal(true)}>
                <PlusIcon/> Create Form
              </button>
              {!isStudent && (
                <button className="btn primary-btn small-btn aim-trigger-btn" onClick={() => setShowAIManager(true)}>
                  🤖 AI Manager
                </button>
              )}
              {isAdmin && (
                <button className="btn outline" style={{ border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }} onClick={handleResetModules}>
                  <TrashIcon /> Reset
                </button>
              )}
              {isAdmin && (
                <button className="btn primary-btn small-btn" style={{ background: "linear-gradient(135deg,#3b82f6,#2563eb)" }} onClick={handleSendModule}>
                  <SendIcon/> Send Module
                </button>
              )}
            </div>
          </div>

          {/* Filled Modules Banner */}
          {filledCount > 0 && (
            <div className="mm-filled-banner" style={{ marginBottom: '20px' }}>
              <CheckIcon/> <strong>{filledCount}</strong> module(s) filled across all bundles — click "Review &amp; Submit" to generate your combined data file.
            </div>
          )}
          
          {/* Module Grid for this Bundle */}
          <div className={`mm-grid ${isStudent ? "mm-grid-student" : ""}`}>
            {getModulesForBundle(activeBundleId, modules).length === 0 ? (
              <div className="mm-empty-custom" style={{ gridColumn: '1 / -1' }}>
                <p>No modules in this bundle yet.</p>
                <p style={{fontSize:"0.8rem",color:"var(--text-muted)"}}>Click "Create Form" above to add one.</p>
              </div>
            ) : (
              getModulesForBundle(activeBundleId, modules).map((mod, idx) => {
                const isFilled = !!filledModules[mod.moduleId];
                return (
                  <div
                    key={mod._id}
                    className={`mm-card ${isFilled ? "mm-card-filled" : ""} ${isStudent ? "mm-card-student" : ""} mm-card-editable`}
                    onClick={() => setActiveModule(mod)} style={{ cursor: "pointer", animationDelay: `${(idx % 10) * 0.04}s` }}
                  >
                    {isFilled && <div className="mm-card-check"><CheckIcon/></div>}
                    <div className="mm-card-controls">
                      <button className="mm-ctrl-btn mm-ctrl-edit" title="Customize Module"
                        onClick={e => { e.stopPropagation(); setEditingModule(mod); }}><SettingsIcon/></button>
                      <button className="mm-ctrl-btn mm-ctrl-delete" title="Delete Module"
                        onClick={e => { e.stopPropagation(); handleDeleteModule(mod._id); }}><TrashIcon/></button>
                      <button className="mm-ctrl-btn" title="Duplicate Module"
                        style={{ color: "#8b5cf6" }}
                        onClick={e => { e.stopPropagation(); handleDuplicateModule(mod._id); }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                      </button>
                      <button className="mm-ctrl-btn mm-ctrl-shield" title="Edit role access"
                        onClick={e => { e.stopPropagation(); setRoleAccessEditing(mod); }}><ShieldIcon/></button>
                      {isAdmin && (
                        <button className="mm-ctrl-btn" title="Send Module to Institute Users"
                          style={{ background: "rgba(59,130,246,0.15)", color: "#3b82f6" }}
                          onClick={e => { e.stopPropagation(); handleSendSpecificModule(mod); }}><PaperSendIcon/></button>
                      )}
                    </div>
  
                    <div className="mm-card-icon">{mod.icon}</div>
                    <div className="mm-card-body">
                      <div className="mm-card-title">{mod.name}</div>
                      <div className="mm-card-meta">{mod.fields.length} fields {(!mod.isDefault) && <span className="mm-card-custom-tag">Custom</span>}</div>
                    </div>
                    <div className="mm-card-arrow">→</div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
      {/* ── Modals and Overlays ── */}
      {showCreateBundleModal && (
        <Portal>
          <CreateBundleModal
            onClose={() => setShowCreateBundleModal(false)}
            onSubmit={(bundleData) => {
              createBundle(bundleData);
              setShowCreateBundleModal(false);
            }}
          />
        </Portal>
      )}

      {/* Create Module Modal */}
      {showCreateModal && (
        <Portal>
          <ModuleFormModal mode="create" onClose={() => setShowCreateModal(false)} onSubmit={handleCreateModule} showToast={showToast} />
        </Portal>
      )}

      {/* Edit Module Modal */}
      {editingModule && (
        <Portal>
          <ModuleFormModal mode="edit" module={editingModule} onClose={() => setEditingModule(null)} onSubmit={handleEditModule} onDelete={handleDeleteModule} showToast={showToast} />
        </Portal>
      )}

      {/* Role Access Editor Modal (Super Admin) */}
      {roleAccessEditing && (
        <Portal>
          <RoleAccessModal
            module={roleAccessEditing}
            onClose={() => setRoleAccessEditing(null)}
            onSave={(newAccess) => handleRoleAccessUpdate(roleAccessEditing._id, newAccess)}
          />
        </Portal>
      )}

      {/* Send Batch Modal — triggered by both the bulk "Send Modules" button and per-card send icon */}
      {showSendBatchModal && (
        <Portal>
          <SendBatchModal
            modules={activeBundleId ? getModulesForBundle(activeBundleId, modules) : modules}
            preselectedModule={batchPreselect}
            onClose={() => { setShowSendBatchModal(false); setBatchPreselect(null); }}
            onSend={handleBatchSend}
            showToast={showToast}
          />
        </Portal>
      )}

      {/* ── Collection Management Modals ── */}
      {renameBundle && (
        <Portal>
          <RenameCollectionModal
            bundle={renameBundle}
            bundles={bundles}
            onClose={() => setRenameBundle(null)}
            onSubmit={(newName) => {
              updateBundle(renameBundle.id, newName);
              setRenameBundle(null);
              showToast?.("Collection renamed successfully", "success");
            }}
          />
        </Portal>
      )}

      {deleteBundleConfirm && (
        <Portal>
          <DeleteCollectionModal
            bundle={deleteBundleConfirm}
            onClose={() => setDeleteBundleConfirm(null)}
            onConfirm={() => {
              deleteBundle(deleteBundleConfirm.id);
              setDeleteBundleConfirm(null);
              showToast?.("Collection deleted successfully", "success");
            }}
          />
        </Portal>
      )}

      {/* ── AI Manager Overlay ── */}
      {showAIManager && (
        <Portal>
          <AIManager
            onClose={() => setShowAIManager(false)}
            createBundle={createBundle}
            assignModuleToBundle={assignModuleToBundle}
            onModulesCreated={loadModules}
            showToast={showToast}
          />
        </Portal>
      )}
    </div>
  );
}

function RenameCollectionModal({ bundle, bundles, onClose, onSubmit }) {
  const [name, setName] = useState(bundle.name);
  const [error, setError] = useState("");

  const handleKeyDown = (e) => { if (e.key === "Escape") onClose(); };

  const handleSubmit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Collection name cannot be empty.");
      return;
    }
    if (trimmed.toLowerCase() !== bundle.name.toLowerCase() && bundles.some(b => b.name.toLowerCase() === trimmed.toLowerCase())) {
      setError("A collection with this name already exists.");
      return;
    }
    onSubmit(trimmed);
  };

  return (
    <div className="cbm-overlay animate-fade-in" onClick={onClose} onKeyDown={handleKeyDown}>
      <div className="cbm-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '400px', margin: 'auto' }}>
        <div className="cbm-form-side" style={{ flex: '1 1 auto', width: '100%' }}>
          <div className="cbm-header">
            <div>
              <h2 className="cbm-title">Rename Collection</h2>
            </div>
            <button className="cbm-close" onClick={onClose}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div className="cbm-fields">
            <div className="cbm-field">
              <label className="cbm-label">Collection Name <span className="cbm-required">*</span></label>
              <input
                type="text"
                className="cbm-input"
                placeholder="New name..."
                value={name}
                onChange={e => { setName(e.target.value); setError(""); }}
                autoFocus
              />
              {error && <div style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '5px' }}>{error}</div>}
            </div>
          </div>
          <div className="cbm-actions">
            <button className="btn outline-btn" onClick={onClose}>Cancel</button>
            <button className="btn primary-btn" onClick={handleSubmit}>Save Changes</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeleteCollectionModal({ bundle, onClose, onConfirm }) {
  const handleKeyDown = (e) => { if (e.key === "Escape") onClose(); };

  return (
    <div className="cbm-overlay animate-fade-in" onClick={onClose} onKeyDown={handleKeyDown}>
      <div className="cbm-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '450px', margin: 'auto' }}>
        <div className="cbm-form-side" style={{ flex: '1 1 auto', width: '100%' }}>
          <div className="cbm-header">
            <div>
              <h2 className="cbm-title" style={{ color: '#ef4444' }}>Permanent Collection Deletion</h2>
            </div>
            <button className="cbm-close" onClick={onClose}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div className="cbm-fields">
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: '1.5' }}>
              This collection will be permanently deleted. Modules assigned to this collection will become unassigned. No modules, forms, submissions, or data will be lost.
            </p>
          </div>
          <div className="cbm-actions">
            <button className="btn outline-btn" onClick={onClose}>Cancel</button>
            <button className="btn primary-btn" style={{ background: '#ef4444', borderColor: '#ef4444' }} onClick={onConfirm}>Delete Collection</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Dynamic Form — renders fields based on module definition
// ═══════════════════════════════════════════════════════════════════════════
export function DynamicForm({ module, onSave, onCancel, onClear, onTemplateChanged, showToast }) {
  const [fields, setFields] = useState(() => [...(module.fields || [])]);
  const [values, setValues] = useState(() => {
    const init = {};
    module.fields.forEach(f => {
      init[f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
    });
    return init;
  });

  const userId = localStorage.getItem("auth_userId");

  // ── Auto Fill State ──────────────────────────────────────────────────
  const [autoFillPhase, setAutoFillPhase] = useState("loading"); // "loading" | "dialog" | "progress" | "preview" | "form"
  const [autoFillData, setAutoFillData]   = useState(null);
  const [showMissing, setShowMissing]     = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);
  const [autoFillApplied, setAutoFillApplied] = useState(false);
  const [autoFillApiComplete, setAutoFillApiComplete] = useState(false); // Track if API call completed

  useEffect(() => {
    fetchUserData(userId).then(data => {
      let hasData = false;
      if (data.modules && data.modules[module.name]) {
        const savedVals = data.modules[module.name];
        setValues(savedVals);
        // check if at least one value is non-empty
        hasData = Object.values(savedVals).some(v => v !== null && v !== undefined && String(v).trim() !== "");
      }
      setAutoFillPhase(hasData ? "form" : "dialog");
    }).catch(err => {
      console.error(err);
      setAutoFillPhase("form");
    });
  }, [module.name, userId]);

  // Handle case where API completes after progress animation finished
  useEffect(() => {
    if (autoFillApiComplete && autoFillPhase === "progress") {
      if (autoFillData) {
        setAutoFillPhase("preview");
      } else {
        setAutoFillPhase("form");
      }
    }
  }, [autoFillApiComplete, autoFillPhase, autoFillData]);

  const [showFieldBuilder, setShowFieldBuilder] = useState(false);
  const [editingFieldIndex, setEditingFieldIndex] = useState(null);
  const [newField, setNewField] = useState({ label: "", type: "text", required: false, options: "" });

  const handleChange = useCallback((name, val) => {
    setValues(prev => ({ ...prev, [name]: val }));
  }, [setValues]);

  // ── Auto Fill: Start Analysis ──────────────────────────────────────
  const handleAutoFill = useCallback(async () => {
    setAutoFillPhase("progress");
    setAutoFillApiComplete(false); // Reset API completion flag
    try {
      const result = await analyzeAutoFill(
        module.moduleId || module.name,
        fields.map(f => ({ name: f.name, label: f.label, type: f.type }))
      );
      setAutoFillData(result);
      setAutoFillApiComplete(true); // Mark API as complete

      if (result.autoFilled && result.autoFilled.length > 0) {
        const newValues = { ...values };
        for (const af of result.autoFilled) {
          if (af.value !== undefined && af.value !== null && af.value !== "") {
            newValues[af.fieldName] = af.value;
          }
        }
        setValues(newValues);
      }
    } catch (err) {
      console.error("Auto-fill error:", err);
      showToast?.("Auto-fill analysis failed. You can fill the form manually.", "error");
      setAutoFillApiComplete(true); // Mark API as complete (even though failed)
      setAutoFillPhase("form");
    }
  }, [module.moduleId, module.name, fields, values, setAutoFillPhase, setAutoFillData, setAutoFillApiComplete, setValues, showToast]);

  const handleProgressComplete = useCallback(() => {
    // Only proceed to preview when both progress animation is complete AND API call is done
    if (autoFillApiComplete) {
      if (autoFillData) {
        setAutoFillPhase("preview");
      } else {
        // API completed but no data (error case already handled in handleAutoFill)
        setAutoFillPhase("form");
      }
    }
    // If API not done yet, do nothing - will be handled when API completes
  }, [autoFillApiComplete, autoFillData, setAutoFillPhase]);

  const handleApplyAutoFill = useCallback(() => {
    setAutoFillApplied(true);
    setAutoFillPhase("form");
    if (autoFillData?.missing?.length > 0) setShowMissing(true);
    if (autoFillData?.conflicts?.length > 0) setShowConflicts(true);
  }, [setAutoFillApplied, setAutoFillPhase, autoFillData]);

  const handleResolveConflict = (fieldName, selectedValue) => {
    setValues(prev => ({ ...prev, [fieldName]: selectedValue }));
    if (autoFillData) {
      setAutoFillData(prev => ({
        ...prev,
        conflicts: prev.conflicts.filter(c => c.fieldName !== fieldName),
      }));
    }
    const remaining = autoFillData?.conflicts?.filter(c => c.fieldName !== fieldName) || [];
    if (remaining.length === 0) setShowConflicts(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    const missing = fields.find(f => {
      if (!f.required) return false;
      const val = values[f.name];
      if (val === null || val === undefined || String(val).trim() === "") return true;
      return false;
    });

    if (missing) {
      const exactName = missing.label || missing.name;
      showToast?.(`Please fill: ${exactName}`, "error");
      return;
    }
    
    try {
      const trimmedValues = {};
      Object.keys(values).forEach(k => {
        trimmedValues[k] = values[k] !== null && values[k] !== undefined ? String(values[k]).trim() : values[k];
      });

      await onSave(trimmedValues, fields);

      // Learn confirmed values back to Knowledge Base
      if (autoFillApplied) {
        try {
          const entries = fields
            .filter(f => trimmedValues[f.name] !== undefined && trimmedValues[f.name] !== null && trimmedValues[f.name] !== "")
            .map(f => {
              const af = autoFillData?.autoFilled?.find(a => a.fieldName === f.name);
              return {
                fieldName: f.name,
                fieldLabel: f.label || f.name,
                value: trimmedValues[f.name],
                standardKey: af?.standardKey || "",
                fieldType: f.type || "text",
              };
            });
          await learnAutoFill(entries, module.moduleId || module.name);
        } catch (learnErr) {
          console.error("Auto-fill learning error:", learnErr);
        }
      }

    } catch(err) {
      console.error("Save error:", err);
    }
  };

  const handleReset = useCallback(async () => {
    if (window.confirm("Clear all data in this form? It will be deleted permanently.")) {
      try {
        await clearUserData(userId, module.name);
        const emptyValues = {};
        module.fields.forEach(f => {
          emptyValues[f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
        });
        setValues(emptyValues);
        window.dispatchEvent(new CustomEvent("records_changed", { detail: { cleared: module.name } }));
        console.log(`✅ Module '${module.name}' data cleared — Data Manager notified.`);
        onClear?.();
        onCancel?.();
      } catch (err) {
        console.error("Clear error:", err);
        showToast?.(err.response?.data?.message || "Failed to clear data. Please try again.", "error");
      }
    }
  }, [userId, module.name, module.fields, setValues, onClear, onCancel, showToast]);

  const openAddBuilder = () => {
    setNewField({ label: "", type: "text", required: false, options: "" });
    setEditingFieldIndex(null);
    setShowFieldBuilder(true);
  };

  const openEditBuilder = (index, field) => {
    setNewField({
      label: field.label, type: field.type, required: field.required, 
      options: Array.isArray(field.options) ? field.options.join(", ") : (field.options || "")
    });
    setEditingFieldIndex(index);
    setShowFieldBuilder(true);
  };

  const deleteField = (index) => {
    if (fields.length <= 1) { showToast?.("At least one field is required", "error"); return; }
    if (window.confirm("Remove this field?")) {
      setFields(prev => prev.filter((_, i) => i !== index));
    }
  };

  const saveBuiltField = () => {
    if (!newField.label.trim()) return showToast?.("Field Name is required", "error");
    const name = newField.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, "");
    const built = {
      name,
      label: newField.label.trim(),
      type: newField.type,
      required: newField.required,
      options: (newField.type === "select" || newField.type === "checklist") ? newField.options.split(",").map(s => s.trim()).filter(Boolean) : []
    };

    if (editingFieldIndex !== null) {
      setFields(prev => { const n = [...prev]; n[editingFieldIndex] = built; return n; });
    } else {
      setFields(prev => [...prev, built]);
    }
    setShowFieldBuilder(false);
  };

  if (autoFillPhase === "loading") {
    return <div className="dashboard-loading"><span className="spinner"/><p>Loading form data...</p></div>;
  }

  if (autoFillPhase === "dialog") {
    return (
      <AutoFillDialog
        moduleName={module.name}
        moduleIcon={module.icon}
        fieldCount={fields.length}
        onAutoFill={handleAutoFill}
        onManual={() => setAutoFillPhase("form")}
        onClose={onCancel}
      />
    );
  }

  if (autoFillPhase === "progress") {
    return (
      <div className="dashboard-view animate-fade-in" style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "60vh" }}>
        <AutoFillProgress
          isRunning={autoFillPhase === "progress"}
          onComplete={handleProgressComplete}
        />
      </div>
    );
  }

  if (autoFillPhase === "preview" && autoFillData) {
    return (
      <div className="dashboard-view animate-fade-in">
        <AutoFillPreview
          fields={fields}
          values={values}
          autoFilledData={autoFillData}
          onValuesChange={setValues}
          onConfirm={handleApplyAutoFill}
          onBack={() => setAutoFillPhase("dialog")}
          stats={autoFillData.stats}
        />
      </div>
    );
  }

  return (
    <form className="glass-form module-form animate-slide-up" onSubmit={handleSubmit} style={{marginTop:"16px", position: "relative"}}>
      <div className="module-form-header">
        <h3 className="section-title"><span className="module-form-icon">{module.icon}</span> {module.name}</h3>
        <div style={{display: "flex", gap: "12px", alignItems: "center"}}>
          <span className="module-record-badge">{fields.length} fields</span>
          <button type="button" className="btn primary-btn small-btn" onClick={openAddBuilder} style={{padding: "4px 10px", fontSize: "0.85rem", boxShadow: "none"}}>
             + Add Field
          </button>
        </div>
      </div>

      {autoFillApplied && autoFillData && (
        <div className="autofill-success-banner" style={{ margin: "0 16px 16px", padding: "12px 16px" }}>
          <span className="autofill-success-icon">✨</span>
          <span>
            AI Auto-filled <strong>{autoFillData.stats?.filled || 0}</strong> of{" "}
            <strong>{autoFillData.stats?.total || 0}</strong> fields
            {autoFillData.stats?.highConfidence > 0 && (
              <> • <span style={{ color: "#10b981" }}>{autoFillData.stats.highConfidence} high confidence</span></>
            )}
            {autoFillData.stats?.missing > 0 && (
              <> • <span style={{ color: "#f59e0b" }}>{autoFillData.stats.missing} need your input</span></>
            )}
          </span>
        </div>
      )}

      {showFieldBuilder && (
        <div style={{marginBottom: "20px", padding: "16px", background: "var(--bg-secondary)", border: "1px dashed var(--surface-border)", borderRadius: "var(--radius-md)", animation: "slideUp 0.2s ease"}}>
          <h4 style={{marginBottom: "12px", fontSize: "0.95rem", color: "var(--primary-hover)"}}>
            {editingFieldIndex !== null ? "✏️ Edit Field" : "✨ Add New Field"}
          </h4>
          <div className="input-grid">
            <div className="input-field">
              <label>Field Name <span style={{color:"var(--error)"}}>*</span></label>
              <input value={newField.label} onChange={e => setNewField({...newField, label: e.target.value})} placeholder="e.g. Project Title" autoFocus />
            </div>
            <div className="input-field">
              <label>Field Type</label>
              <select value={newField.type} onChange={e => setNewField({...newField, type: e.target.value})}>
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="date">Date</option>
                <option value="month">Month</option>
                <option value="textarea">Textarea</option>
                <option value="select">Dropdown</option>
                <option value="url">URL Link</option>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
                <option value="file">File Upload</option>
                <option value="checklist">Checklist</option>
                <option value="checkbox">Checkbox</option>
                <option value="radio">Radio</option>
                <option value="year">Year</option>
                <option value="signature">Signature</option>
              </select>
            </div>
            {(newField.type === "select" || newField.type === "checklist") && (
              <div className="input-field" style={{gridColumn: "1 / -1"}}>
                <label>Options (comma separated)</label>
                <input value={newField.options} onChange={e => setNewField({...newField, options: e.target.value})} placeholder="e.g. Option A, Option B" />
              </div>
            )}
            <div className="input-field" style={{gridColumn: "1 / -1", display: "flex", flexDirection: "row", alignItems: "center", gap: "8px", marginTop: "4px"}}>
              <input type="checkbox" id="req-toggle" checked={newField.required} onChange={e => setNewField({...newField, required: e.target.checked})} style={{width: "16px", height: "16px"}} />
              <label htmlFor="req-toggle" style={{cursor: "pointer", fontSize: "0.85rem"}}>Required Field</label>
            </div>
          </div>
          <div style={{display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px"}}>
            <button type="button" className="btn icon-btn small-btn" onClick={() => setShowFieldBuilder(false)}>Cancel</button>
            <button type="button" className="btn primary-btn small-btn" onClick={saveBuiltField}>{editingFieldIndex !== null ? "Save Changes" : "Add Field"}</button>
          </div>
        </div>
      )}

      <div className="input-grid">
        {fields.map((field, i) => {
          const af = autoFillApplied && autoFillData?.autoFilled?.find(a => a.fieldName === field.name);
          const isMissing = autoFillApplied && autoFillData?.missing?.some(m => m.fieldName === field.name);
          const fieldHighlight = af
            ? (af.confidence >= 95 ? "autofill-highlight-auto" : "autofill-highlight-confirm")
            : (isMissing ? "autofill-highlight-missing" : "");

          return (
            <div className={`input-field ${fieldHighlight}`} key={field.name + i}>
              <label style={{display: "flex", justifyContent: "space-between", alignItems: "center"}}>
                <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  {field.label} {field.required && <span style={{color:"var(--error)"}}>*</span>}
                  {af && (
                    <span className="autofill-confidence-badge" title={`AI confidence: ${af.confidence}% • Source: ${af.source}`}>
                      {af.confidence}%
                    </span>
                  )}
                </span>
                <div style={{display: "flex", gap: "6px", opacity: 0.8}}>
                  <button type="button" onClick={() => openEditBuilder(i, field)} title="Edit Field" style={{background: "none", border: "none", cursor: "pointer", fontSize: "0.85rem", color: "var(--text-secondary)"}}>✏️</button>
                  <button type="button" onClick={() => deleteField(i)} title="Delete Field" style={{background: "none", border: "none", cursor: "pointer", fontSize: "0.85rem", color: "var(--text-secondary)"}}>❌</button>
                </div>
              </label>
              {field.type === "section" ? (
                <div style={{borderBottom:"2px solid var(--surface-border)",paddingBottom:"4px",marginTop:"8px",marginBottom:"4px"}}>
                  <span style={{fontSize:"0.8rem",color:"var(--text-muted)",textTransform:"uppercase",letterSpacing:"0.05em"}}>{field.label}</span>
                </div>
              ) : field.type === "textarea" || field.type === "richtext" ? (
                <textarea value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} rows={field.type === "richtext" ? 5 : 3} className="mm-textarea" placeholder={field.type === "richtext" ? "Enter formatted text..." : field.label} />
              ) : field.type === "table" ? (
                <textarea value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} rows={4} className="mm-textarea" placeholder="Enter table data (one row per line, separate columns with | )" style={{fontFamily:"monospace",fontSize:"0.85rem"}} />
              ) : field.type === "select" ? (
                <select value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)}>
                  <option value="">Select option...</option>
                  {(field.options || []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
              ) : field.type === "checklist" ? (
                <div className="checklist-group" style={{display:"flex", gap:"10px", flexWrap:"wrap"}}>
                  {(field.options || []).map(opt => {
                    const items = typeof values[field.name] === "string" ? values[field.name].split(',').filter(Boolean) : (values[field.name] || []);
                    return (
                      <label key={opt} style={{display:"flex", alignItems:"center", gap:"4px"}}>
                        <input type="checkbox" checked={items.includes(opt)} onChange={(e) => {
                          let newArray;
                          if (e.target.checked) newArray = [...items, opt];
                          else newArray = items.filter(v => v !== opt);
                          handleChange(field.name, newArray.join(','));
                        }} />
                        {opt}
                      </label>
                    );
                  })}
                </div>
              ) : field.type === "file" ? (
                <input type="file" onChange={e => handleChange(field.name, e.target.files[0] ? e.target.files[0].name : "")} />
              ) : field.type === "year" ? (
                <input type="number" min="1900" max="2100" value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} placeholder={field.label} />
              ) : field.type === "phone" ? (
                <input type="tel" value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} placeholder="e.g. +91 9876543210" />
              ) : field.type === "checkbox" ? (
                <label style={{display:"flex",alignItems:"center",gap:"8px",cursor:"pointer"}}>
                  <input type="checkbox" checked={values[field.name] === "true" || values[field.name] === true} onChange={e => handleChange(field.name, e.target.checked ? "true" : "false")} style={{width:"18px",height:"18px"}} />
                  <span style={{fontSize:"0.9rem",color:"var(--text-secondary)"}}>{values[field.name] === "true" ? "Yes" : "No"}</span>
                </label>
              ) : field.type === "radio" ? (
                <div style={{display:"flex",gap:"12px",flexWrap:"wrap"}}>
                  {(field.options || ["Yes","No"]).map(opt => (
                    <label key={opt} style={{display:"flex",alignItems:"center",gap:"4px",cursor:"pointer"}}>
                      <input type="radio" name={field.name} value={opt} checked={values[field.name] === opt} onChange={e => handleChange(field.name, e.target.value)} />
                      {opt}
                    </label>
                  ))}
                </div>
              ) : field.type === "signature" ? (
                <div style={{border:"2px dashed var(--surface-border)",borderRadius:"var(--radius-md)",padding:"20px",textAlign:"center",color:"var(--text-muted)",fontSize:"0.85rem"}}>
                  <input type="text" value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} placeholder="Type your full name as signature" style={{textAlign:"center",fontFamily:"'Dancing Script', cursive",fontSize:"1.2rem"}} />
                </div>
              ) : field.type === "time" ? (
                <input type="time" value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} />
              ) : (
                <input type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "month" ? "month" : field.type === "url" ? "url" : field.type === "email" ? "email" : "text"}
                  value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)}
                  placeholder={field.label} />
              )}
            </div>
          );
        })}
      </div>
      <div className="module-form-actions">
        <div style={{ display: "flex", gap: "10px" }}>
          <button type="button" className="btn small-btn cancel-btn" onClick={onCancel}>← Back</button>
          <button type="button" className="btn small-btn" onClick={handleReset} style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }}>Clear Data</button>
        </div>
        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <input
            type="file"
            id={`change-template-${module.moduleId || module.name}`}
            style={{ display: "none" }}
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ods,.txt,.rtf,.ppt,.pptx,.odt,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff"
            onChange={async (e) => {
              if (!e.target.files[0]) return;
              if (!window.confirm("This will change the module's template. Your saved data will remain. Continue?")) {
                e.target.value = null;
                return;
              }
              try {
                const formData = new FormData();
                formData.append("document", e.target.files[0]);
                const { changeModuleTemplate } = await import("../../services/api");
                const res = await changeModuleTemplate(module.moduleId || module.name, formData);
                if (res.success && res.newFields) {
                  setFields(res.newFields.map(f => ({
                    ...f,
                    options: Array.isArray(f.options) ? f.options : []
                  })));
                  const newValues = {};
                  res.newFields.forEach(f => {
                    newValues[f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
                  });
                  setValues(newValues);
                  window.dispatchEvent(new Event("records_changed"));
                  if (onTemplateChanged) {
                    onTemplateChanged(res.module || null);
                  }
                  showToast?.("✅ Template updated! New fields are ready to fill.", "success");
                }
              } catch (err) {
                showToast?.(err.response?.data?.error || "Failed to change template. Please try again.", "error");
              } finally {
                e.target.value = null;
              }
            }}
          />
          <button
            type="button"
            className="btn small-btn aim-trigger-btn"
            style={{ padding: "6px 14px", fontSize: "0.85rem", boxShadow: "none" }}
            onClick={() => document.getElementById(`change-template-${module.moduleId || module.name}`).click()}
          >
            📎 Change Template
          </button>
          <button type="submit" className="btn primary-btn module-submit-btn">
            💾 Save Module Data
          </button>
        </div>
      </div>

      {showMissing && autoFillData?.missing?.length > 0 && (
        <MissingFieldsPopup
          missingFields={autoFillData.missing}
          values={values}
          onValueChange={(fieldName, val) => setValues(prev => ({...prev, [fieldName]: val}))}
          onClose={() => setShowMissing(false)}
          onDone={() => setShowMissing(false)}
        />
      )}

      {showConflicts && autoFillData?.conflicts?.length > 0 && (
        <ConflictResolver
          conflicts={autoFillData.conflicts}
          onResolve={handleResolveConflict}
          onClose={() => setShowConflicts(false)}
        />
      )}
    </form>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Module Form Modal — shared for Create & Edit
// ═══════════════════════════════════════════════════════════════════════════
function ModuleFormModal({ mode, module, onClose, onSubmit, onDelete, showToast }) {
  const isEdit = mode === "edit";
  const [name, setName] = useState(isEdit ? module.name : "");
  const icon = autoSelectIcon(name);
  const [roleAccess, setRoleAccess] = useState(
    isEdit && module.role_access ? [...module.role_access] : ["faculty", "student"]
  );
  const [year, setYear] = useState(isEdit ? module.year || new Date().getFullYear() : new Date().getFullYear());
  const [description, setDescription] = useState(isEdit ? module.description || "" : "");
  const [moduleColor, setModuleColor] = useState(isEdit ? module.moduleColor || "#ffffff" : "#ffffff");
  const [coverImage, setCoverImage] = useState(isEdit ? module.coverImage || "" : "");
  const [theme] = useState(isEdit ? module.theme || "light" : "light");

  const [fields, setFields] = useState(() => {
    if (isEdit && module.fields?.length) {
      return module.fields.map(f => ({
        ...f,
        options: Array.isArray(f.options) ? f.options.join(", ") : (f.options || ""),
      }));
    }
    return [{ name: "", label: "", type: "text", required: false, options: "" }];
  });
  const [saving, setSaving] = useState(false);

  const addField = () => setFields(prev => [...prev, { name: "", label: "", type: "text", required: false, options: "" }]);
  const removeField = (i) => { if (fields.length > 1) setFields(prev => prev.filter((_, idx) => idx !== i)); };

  const updateField = (i, key, val) => {
    setFields(prev => { const n = [...prev]; n[i] = { ...n[i], [key]: val }; return n; });
  };

  const toggleRole = (r) => {
    setRoleAccess(prev => prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) { showToast?.("Module name is required", "error"); return; }
    const cleanFields = fields.filter(f => f.label.trim()).map(f => ({
      name: f.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, ""),
      label: f.label.trim(),
      type: f.type,
      required: !!f.required,
      options: (f.type === "select" || f.type === "checklist")
        ? (typeof f.options === "string" ? f.options.split(",").map(s => s.trim()).filter(Boolean) : f.options || [])
        : [],
    }));
    if (cleanFields.length === 0) { showToast?.("At least one field is required", "error"); return; }
    if (roleAccess.length === 0) { showToast?.("Select at least one role", "error"); return; }
    setSaving(true);
    try { await onSubmit({ name: name.trim(), icon, fields: cleanFields, role_access: roleAccess, year: parseInt(year, 10), description, moduleColor, coverImage, theme }); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay animate-fade-in" onClick={onClose}>
      <div className="modal-box glass-form mm-modal-scale" onClick={e => e.stopPropagation()} style={{ maxWidth: 600, maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <h3 style={{ margin: 0 }}>{isEdit ? "🛠️ Customize Module" : "✨ Create New Module"}</h3>
          {isEdit && module.hasTemplate && (
            <div>
              <input
                type="file"
                id="change-template-file"
                style={{ display: "none" }}
                onChange={async (e) => {
                  if (!e.target.files[0]) return;
                  if (!window.confirm("Changing the template will overwrite the existing module format. Continue?")) return;
                  setSaving(true);
                  try {
                    const formData = new FormData();
                    formData.append("document", e.target.files[0]);
                    const res = await changeModuleTemplate(module.moduleId, formData);
                    if (res.success && res.newFields) {
                      setFields(res.newFields.map(f => ({
                        ...f,
                        options: Array.isArray(f.options) ? f.options.join(", ") : (f.options || "")
                      })));
                      showToast?.("Template updated! Review the updated fields and click Save Changes.", "success");
                    }
                  } catch (err) {
                    showToast?.(err.response?.data?.error || "Failed to change template", "error");
                  } finally {
                    setSaving(false);
                    e.target.value = null; // reset
                  }
                }}
              />
              <button
                type="button"
                className="btn small-btn aim-trigger-btn"
                style={{ padding: "4px 10px", fontSize: "0.85rem", boxShadow: "none" }}
                onClick={() => document.getElementById("change-template-file").click()}
                disabled={saving}
              >
                📎 Change Template
              </button>
            </div>
          )}
        </div>
        <form onSubmit={handleSubmit}>
          {/* Module Name */}
          <div className="input-grid" style={{marginBottom:"20px"}}>
            <div className="input-field" style={{gridColumn:"1/-1"}}>
              <label>Module Name <span style={{color:"var(--error)"}}>*</span></label>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Industry Visit Report" required />
            </div>

            <div className="input-field" style={{gridColumn:"1/-1"}}>
              <label>Year</label>
              <input type="number" min="1900" max="2100" value={year} onChange={e => setYear(e.target.value)} required />
            </div>
            {/* Role Access Selection */}
            <div className="input-field" style={{gridColumn:"1/-1"}}>
              <label><ShieldIcon/> Role Access</label>
              <div className="mm-role-access-picker">
                {["faculty", "student"].map(r => (
                  <label key={r} className={`mm-role-toggle ${roleAccess.includes(r) ? "active" : ""}`}
                    style={roleAccess.includes(r) ? {borderColor: ROLE_COLORS[r], background: ROLE_COLORS[r] + "18"} : {}}>
                    <input type="checkbox" checked={roleAccess.includes(r)}
                      onChange={() => toggleRole(r)} style={{display:"none"}} />
                    <span className="mm-role-toggle-dot" style={roleAccess.includes(r) ? {background: ROLE_COLORS[r]} : {}}></span>
                    {ROLE_LABELS[r]}
                  </label>
                ))}
              </div>
              <span style={{fontSize:"0.72rem",color:"var(--text-muted)",marginTop:"4px"}}>Admin & Super Admin always have full access</span>
            </div>

            {isEdit && (
              <>
                <div className="input-field" style={{gridColumn:"1/-1"}}>
                  <label>Description</label>
                  <textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Short module description..." rows={2} style={{resize: "vertical"}} />
                </div>
                <div className="input-field" style={{gridColumn:"1/2"}}>
                  <label>Module Color</label>
                  <input type="color" value={moduleColor} onChange={e => setModuleColor(e.target.value)} style={{width: "100%", height: "40px", padding: "0", cursor: "pointer"}} />
                </div>
                <div className="input-field" style={{gridColumn:"2/-1"}}>
                  <label>Cover Image URL</label>
                  <input type="url" value={coverImage} onChange={e => setCoverImage(e.target.value)} placeholder="https://example.com/image.jpg" />
                </div>
              </>
            )}
          </div>

          {/* Dynamic Fields */}
          <h4 className="mm-fields-header">
            Fields ({fields.length})
            <button type="button" className="btn icon-btn mm-add-field-btn" onClick={addField}><PlusIcon/> Add Field</button>
          </h4>

          <div className="mm-fields-list">
            {fields.map((f, i) => (
              <div key={i} className="mm-field-row animate-slide-up">
                <div className="mm-field-row-number">{i + 1}</div>
                <div className="mm-field-row-inputs">
                  <input className="mm-field-input" placeholder="Field Label *" value={f.label}
                    onChange={e => updateField(i, "label", e.target.value)} />
                  <select className="mm-field-input" value={f.type} onChange={e => updateField(i, "type", e.target.value)}>
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="date">Date</option>
                    <option value="time">Time</option>
                    <option value="month">Month</option>
                    <option value="textarea">Textarea</option>
                    <option value="richtext">Rich Text</option>
                    <option value="select">Dropdown</option>
                    <option value="url">URL Link</option>
                    <option value="email">Email</option>
                    <option value="phone">Phone</option>
                    <option value="file">File Upload</option>
                    <option value="checklist">Checklist</option>
                    <option value="checkbox">Checkbox</option>
                    <option value="radio">Radio</option>
                    <option value="table">Table</option>
                    <option value="section">Section</option>
                    <option value="year">Year</option>
                    <option value="signature">Signature</option>
                  </select>
                  {(f.type === "select" || f.type === "checklist" || f.type === "radio") && (
                    <input className="mm-field-input mm-field-options" placeholder="Options (comma separated)"
                      value={f.options} onChange={e => updateField(i, "options", e.target.value)} />
                  )}
                  <label className="mm-field-required-label">
                    <input type="checkbox" checked={!!f.required} onChange={e => updateField(i, "required", e.target.checked)} />
                    Required
                  </label>
                </div>
                {fields.length > 1 && (
                  <button type="button" className="mm-field-remove" onClick={() => removeField(i)} title="Remove field"><TrashIcon/></button>
                )}
              </div>
            ))}
          </div>

          <div className="modal-actions" style={{marginTop:"20px", display:"flex", justifyContent: isEdit && onDelete ? "space-between" : "flex-end"}}>
            {isEdit && onDelete && (
              <button type="button" className="btn small-btn" style={{ background: "var(--error)", color: "white", border: "none" }} onClick={() => {
                onClose();
                onDelete(module._id);
              }}>
                <TrashIcon /> Delete Module
              </button>
            )}
            <div style={{ display: "flex", gap: "10px" }}>
              <button type="button" className="btn icon-btn" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn primary-btn small-btn" disabled={saving}>
                {saving ? <><span className="spinner" style={{width:14,height:14}}/> Saving...</> : isEdit ? "Save Changes" : "Create Form"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• 
// Role Access Modal — lets super_admin toggle role_access on any module
// â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• 
function RoleAccessModal({ module, onClose, onSave }) {
  const [access, setAccess] = useState([...(module.role_access || ["faculty", "student"])]);
  const toggle = (r) => setAccess(prev => prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]);

  return (
    <div className="modal-overlay animate-fade-in" onClick={onClose}>
      <div className="modal-box glass-form mm-modal-scale" onClick={e => e.stopPropagation()} style={{maxWidth:400}}>
        <h3 style={{marginBottom:"4px"}}>🛡️ Role Access</h3>
        <p style={{color:"var(--text-muted)",fontSize:"0.85rem",marginBottom:"20px"}}>{module.icon} {module.name}</p>
        <div style={{display:"flex",flexDirection:"column",gap:"10px",marginBottom:"20px"}}>
          {["faculty", "student"].map(r => (
            <label key={r} className={`mm-role-toggle-lg ${access.includes(r) ? "active" : ""}`}
              style={access.includes(r) ? {borderColor: ROLE_COLORS[r], background: ROLE_COLORS[r] + "12"} : {}}>
              <input type="checkbox" checked={access.includes(r)} onChange={() => toggle(r)} style={{display:"none"}} />
              <span className="mm-role-toggle-dot-lg" style={access.includes(r) ? {background: ROLE_COLORS[r]} : {}}></span>
              <div>
                <div style={{fontWeight:700,fontSize:"0.95rem"}}>{ROLE_LABELS[r]}</div>
                <div style={{fontSize:"0.75rem",color:"var(--text-muted)"}}>
                  {r === "faculty" ? "Can see this module in their Add New Module view" : "Can see this module in their student portal"}
                </div>
              </div>
            </label>
          ))}
        </div>
        <p style={{fontSize:"0.72rem",color:"var(--text-muted)",marginBottom:"16px"}}>
          Admin &amp; Super Admin always have full access regardless of this setting.
        </p>
        <div className="modal-actions">
          <button className="btn icon-btn" onClick={onClose}>Cancel</button>
          <button className="btn primary-btn small-btn" onClick={() => onSave(access)} disabled={access.length === 0}>
            Save Access
          </button>
        </div>
      </div>
    </div>
  );
}

function SendBatchModal({ modules, preselectedModule, onClose, onSend, showToast }) {
  // ── Module / batch state ──
  const [batchName,      setBatchName]      = useState("");
  const [selectedIds,    setSelectedIds]    = useState(() =>
    preselectedModule ? [preselectedModule.moduleId] : modules.map(m => m.moduleId)
  );

  // ── Recipient type ──  "faculty" | "student"
  const [recipientType,  setRecipientType]  = useState("faculty");

  // ── Faculty distribution ──  "all" | "custom"
  const [facultyTarget,  setFacultyTarget]  = useState("all");

  // ── Custom faculty state ──
  const [departments,       setDepartments]       = useState([]);   // available dept list from API
  const [loadingDepts,      setLoadingDepts]       = useState(false);
  const [activeDept,        setActiveDept]         = useState(null); // currently expanded dept
  const [facultyByDept,     setFacultyByDept]      = useState({});  // { CE: [...users] }
  const [loadingFaculty,    setLoadingFaculty]     = useState({});  // { CE: true/false }
  const [selectedFacultyIds, setSelectedFacultyIds] = useState([]);  // chosen user IDs

  const [sending, setSending] = useState(false);

  // ── Toggle helpers ──
  const toggleModule = (id) =>
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const toggleFacultyUser = (userId) =>
    setSelectedFacultyIds(prev => prev.includes(userId) ? prev.filter(x => x !== userId) : [...prev, userId]);

  // ── Load departments when Custom is first chosen ──
  useEffect(() => {
    if (facultyTarget !== "custom" || departments.length > 0) return;
    setLoadingDepts(true);
    fetchFacultyDepartments()
      .then(res => setDepartments(res.data || []))
      .catch(() => showToast?.("Failed to load departments", "error"))
      .finally(() => setLoadingDepts(false));
  }, [facultyTarget, departments.length, showToast]);

  // ── Load faculty for a department on demand ──
  const loadDeptFaculty = async (dept) => {
    if (facultyByDept[dept]) {
      // Already loaded — just toggle expand
      setActiveDept(prev => prev === dept ? null : dept);
      return;
    }
    setLoadingFaculty(prev => ({ ...prev, [dept]: true }));
    setActiveDept(dept);
    try {
      const res = await fetchFacultyByDepartment(dept);
      setFacultyByDept(prev => ({ ...prev, [dept]: res.data || [] }));
    } catch {
      showToast?.(`Failed to load ${dept} faculty`, "error");
    } finally {
      setLoadingFaculty(prev => ({ ...prev, [dept]: false }));
    }
  };

  // ── Select / deselect all in a department ──
  const toggleDeptAll = (dept) => {
    const members = facultyByDept[dept] || [];
    const ids = members.map(u => u.userId).filter(Boolean);
    const allSelected = ids.every(id => selectedFacultyIds.includes(id));
    if (allSelected) {
      setSelectedFacultyIds(prev => prev.filter(id => !ids.includes(id)));
    } else {
      setSelectedFacultyIds(prev => [...new Set([...prev, ...ids])]);
    }
  };

  // ── Send ──
  const handleSend = async () => {
    if (!batchName.trim()) { showToast?.("Please enter a Module Name", "error"); return; }
    if (selectedIds.length === 0) { showToast?.("Select at least one form", "error"); return; }

    if (recipientType === "faculty" && facultyTarget === "custom" && selectedFacultyIds.length === 0) {
      showToast?.("Please select at least one faculty member", "error"); return;
    }

    setSending(true);
    try {
      const targetRoles   = [recipientType];
      const fTarget       = recipientType === "faculty" ? facultyTarget : "all";
      const targetUserIds = (recipientType === "faculty" && facultyTarget === "custom") ? selectedFacultyIds : [];
      await onSend(batchName.trim(), selectedIds, targetRoles, fTarget, [], targetUserIds);
    } catch (err) {
      console.error("Send error:", err);
      showToast?.(err.response?.data?.message || err.message || "Failed to send module", "error");
    } finally {
      setSending(false);
    }
  };

  // ── Computed counts ──
  const customRecipientCount = selectedFacultyIds.length;

  return (
    <div className="modal-overlay animate-fade-in" onClick={onClose}>
      <div
        className="modal-box glass-form mm-modal-scale"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: 560, maxHeight: "92vh", overflowY: "auto" }}
      >
        {/* ── Header ── */}
        <h3 style={{ marginBottom: "6px" }}>📤 Send Module</h3>
        <p style={{ color: "var(--text-muted)", fontSize: "0.82rem", marginBottom: "20px" }}>
          Selected forms will be grouped under one module name. Users receive a single notification.
        </p>

        {/* ── Module Name ── */}
        <div style={{ marginBottom: "20px" }}>
          <label style={{ display: "block", fontWeight: 600, fontSize: "0.88rem", marginBottom: "6px", color: "var(--text-secondary)" }}>
            Module Name <span style={{ color: "var(--error)" }}>*</span>
          </label>
          <input
            value={batchName}
            onChange={e => setBatchName(e.target.value)}
            placeholder="e.g. Annual Academic Data 2026"
            autoFocus
            style={{
              width: "100%", padding: "10px 14px",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--surface-border)",
              background: "var(--bg-primary)",
              color: "var(--text-primary)",
              fontSize: "0.95rem",
              boxSizing: "border-box",
            }}
          />
          <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
            {["Annual Academic Data 2026", "NBA Data Collection", "NAAC Submission 2026", "Faculty Performance Report"].map(s => (
              <button
                key={s} type="button" onClick={() => setBatchName(s)}
                style={{
                  padding: "3px 10px", borderRadius: "20px", fontSize: "0.75rem",
                  background: "rgba(59,130,246,0.1)", color: "#3b82f6",
                  border: "1px solid rgba(59,130,246,0.2)", cursor: "pointer"
                }}
              >{s}</button>
            ))}
          </div>
        </div>

        {/* ── Form Selection ── */}
        <div style={{ marginBottom: "20px" }}>
          <label style={{ display: "block", fontWeight: 600, fontSize: "0.88rem", marginBottom: "8px", color: "var(--text-secondary)" }}>
            Include Forms ({selectedIds.length} of {modules.length} selected)
          </label>
          <div style={{
            maxHeight: "160px", overflowY: "auto",
            border: "1px solid var(--surface-border)", borderRadius: "var(--radius-sm)",
            background: "var(--bg-primary)"
          }}>
            <div style={{
              display: "flex", gap: "8px", padding: "8px 12px",
              borderBottom: "1px solid var(--surface-border)", background: "var(--bg-secondary)"
            }}>
              <button type="button"
                onClick={() => setSelectedIds(modules.map(m => m.moduleId))}
                style={{ fontSize: "0.75rem", color: "#3b82f6", background: "none", border: "none", cursor: "pointer", padding: 0 }}
              >Select All</button>
              <span style={{ color: "var(--text-muted)" }}>|</span>
              <button type="button"
                onClick={() => setSelectedIds([])}
                style={{ fontSize: "0.75rem", color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
              >Clear</button>
            </div>
            {modules.map(mod => (
              <label key={mod.moduleId} style={{
                display: "flex", alignItems: "center", gap: "10px",
                padding: "8px 12px", borderBottom: "1px solid var(--surface-border)",
                cursor: "pointer",
                background: selectedIds.includes(mod.moduleId) ? "rgba(59,130,246,0.06)" : "transparent",
                transition: "background 0.15s"
              }}>
                <input type="checkbox"
                  checked={selectedIds.includes(mod.moduleId)}
                  onChange={() => toggleModule(mod.moduleId)}
                  style={{ width: 15, height: 15, cursor: "pointer", accentColor: "#3b82f6" }}
                />
                <span style={{ fontSize: "1.1rem" }}>{mod.icon || "📋"}</span>
                <span style={{ flex: 1, fontSize: "0.87rem", color: "var(--text-primary)", fontWeight: selectedIds.includes(mod.moduleId) ? 600 : 400 }}>
                  {mod.name}
                </span>
                <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{mod.fields?.length || 0} fields</span>
              </label>
            ))}
          </div>
        </div>

        {/* ── Step 1: Recipient Type ── */}
        <div style={{ marginBottom: "20px" }}>
          <label style={{ display: "block", fontWeight: 600, fontSize: "0.88rem", marginBottom: "10px", color: "var(--text-secondary)" }}>
            Send To
          </label>
          <div style={{ display: "flex", gap: "10px" }}>
            {[
              { key: "faculty", emoji: "👩‍🏫", label: "Faculty",  desc: "Institute faculty members", color: "#6366f1" },
              { key: "student", emoji: "🎓",  label: "Student",  desc: "All students in institute",   color: "#10b981" },
            ].map(r => (
              <button key={r.key} type="button"
                onClick={() => setRecipientType(r.key)}
                style={{
                  flex: 1, padding: "12px", borderRadius: "var(--radius-sm)",
                  border: `2px solid ${recipientType === r.key ? r.color : "var(--surface-border)"}`,
                  background: recipientType === r.key ? r.color + "12" : "var(--bg-primary)",
                  cursor: "pointer", textAlign: "left",
                  transition: "all 0.15s",
                }}
              >
                <div style={{ fontSize: "1.3rem", marginBottom: "4px" }}>{r.emoji}</div>
                <div style={{ fontWeight: 700, fontSize: "0.9rem", color: recipientType === r.key ? r.color : "var(--text-primary)" }}>{r.label}</div>
                <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: "2px" }}>{r.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* ── Step 2: Faculty Distribution (only when Faculty selected) ── */}
        {recipientType === "faculty" && (
          <div style={{ marginBottom: "20px" }}>
            <label style={{ display: "block", fontWeight: 600, fontSize: "0.88rem", marginBottom: "10px", color: "var(--text-secondary)" }}>
              Faculty Distribution
            </label>
            <div style={{ display: "flex", gap: "10px", marginBottom: "14px" }}>
              {[
                { key: "all",    label: "All Faculty",  desc: "Send to every faculty member in your institute" },
                { key: "custom", label: "Custom",       desc: "Select by department or individual faculty" },
              ].map(opt => (
                <button key={opt.key} type="button"
                  onClick={() => setFacultyTarget(opt.key)}
                  style={{
                    flex: 1, padding: "11px", borderRadius: "var(--radius-sm)",
                    border: `2px solid ${facultyTarget === opt.key ? "#6366f1" : "var(--surface-border)"}`,
                    background: facultyTarget === opt.key ? "rgba(99,102,241,0.1)" : "var(--bg-primary)",
                    cursor: "pointer", textAlign: "left",
                    transition: "all 0.15s",
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: "0.88rem", color: facultyTarget === opt.key ? "#6366f1" : "var(--text-primary)" }}>
                    {facultyTarget === opt.key ? "✓ " : ""}{opt.label}
                  </div>
                  <div style={{ fontSize: "0.73rem", color: "var(--text-muted)", marginTop: "3px" }}>{opt.desc}</div>
                </button>
              ))}
            </div>

            {/* ── Custom Faculty Selection ── */}
            {facultyTarget === "custom" && (
              <div style={{
                border: "1px solid var(--surface-border)", borderRadius: "var(--radius-sm)",
                overflow: "hidden", background: "var(--bg-primary)"
              }}>
                {/* Header */}
                <div style={{
                  padding: "10px 14px", background: "var(--bg-secondary)",
                  borderBottom: "1px solid var(--surface-border)",
                  display: "flex", justifyContent: "space-between", alignItems: "center"
                }}>
                  <span style={{ fontWeight: 600, fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                    Select Departments &amp; Faculty
                  </span>
                  {customRecipientCount > 0 && (
                    <span style={{
                      fontSize: "0.75rem", background: "rgba(99,102,241,0.15)", color: "#6366f1",
                      padding: "2px 8px", borderRadius: "20px", fontWeight: 700
                    }}>
                      {customRecipientCount} selected
                    </span>
                  )}
                </div>

                {/* Department list */}
                {loadingDepts ? (
                  <div style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                    <span className="spinner" style={{ width: 16, height: 16, display: "inline-block" }} /> Loading departments…
                  </div>
                ) : departments.length === 0 ? (
                  <div style={{ padding: "16px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                    No departments found. Faculty may not have a department assigned yet.
                  </div>
                ) : (
                  <div style={{ maxHeight: "280px", overflowY: "auto" }}>
                    {departments.map(dept => {
                      const deptFaculty = facultyByDept[dept] || [];
                      const deptIds = deptFaculty.map(u => u.userId).filter(Boolean);
                      const selectedInDept = deptIds.filter(id => selectedFacultyIds.includes(id)).length;
                      const isOpen = activeDept === dept;
                      const isLoading = loadingFaculty[dept];

                      return (
                        <div key={dept} style={{ borderBottom: "1px solid var(--surface-border)" }}>
                          {/* Department header row */}
                          <div
                            style={{
                              display: "flex", alignItems: "center", gap: "10px",
                              padding: "10px 14px", cursor: "pointer",
                              background: isOpen ? "rgba(99,102,241,0.04)" : "transparent",
                              transition: "background 0.15s",
                            }}
                            onClick={() => loadDeptFaculty(dept)}
                          >
                            <span style={{ fontSize: "1rem", color: "#6366f1", minWidth: 16 }}>
                              {isOpen ? "▾" : "▸"}
                            </span>
                            <span style={{ flex: 1, fontWeight: 600, fontSize: "0.88rem", color: "var(--text-primary)" }}>
                              🏛️ {dept}
                            </span>
                            {selectedInDept > 0 && (
                              <span style={{
                                fontSize: "0.72rem", background: "rgba(99,102,241,0.15)", color: "#6366f1",
                                padding: "2px 7px", borderRadius: "20px", fontWeight: 700
                              }}>
                                {selectedInDept} / {deptIds.length}
                              </span>
                            )}
                            {isLoading && <span className="spinner" style={{ width: 14, height: 14 }} />}
                          </div>

                          {/* Faculty list for this dept */}
                          {isOpen && !isLoading && (
                            <div style={{ background: "rgba(99,102,241,0.02)", paddingBottom: "4px" }}>
                              {deptFaculty.length === 0 ? (
                                <div style={{ padding: "10px 28px", color: "var(--text-muted)", fontSize: "0.82rem" }}>
                                  No faculty members found in this department.
                                </div>
                              ) : (
                                <>
                                  {/* Select All in dept */}
                                  <div style={{
                                    padding: "6px 28px", borderBottom: "1px dashed var(--surface-border)",
                                    display: "flex", gap: "8px", alignItems: "center"
                                  }}>
                                    <button type="button" onClick={() => toggleDeptAll(dept)}
                                      style={{
                                        fontSize: "0.74rem", color: "#6366f1", background: "none",
                                        border: "none", cursor: "pointer", padding: "0", fontWeight: 600
                                      }}
                                    >
                                      {deptIds.every(id => selectedFacultyIds.includes(id)) ? "Deselect All" : "Select All"}
                                    </button>
                                    <span style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>
                                      ({deptFaculty.length} member{deptFaculty.length !== 1 ? "s" : ""})
                                    </span>
                                  </div>
                                  {deptFaculty.map(u => (
                                    <label key={u.userId || u._id}
                                      style={{
                                        display: "flex", alignItems: "center", gap: "10px",
                                        padding: "8px 28px", cursor: "pointer",
                                        background: selectedFacultyIds.includes(u.userId) ? "rgba(99,102,241,0.08)" : "transparent",
                                        transition: "background 0.12s",
                                      }}
                                    >
                                      <input type="checkbox"
                                        checked={selectedFacultyIds.includes(u.userId)}
                                        onChange={() => toggleFacultyUser(u.userId)}
                                        style={{ width: 14, height: 14, cursor: "pointer", accentColor: "#6366f1" }}
                                      />
                                      <span style={{ flex: 1 }}>
                                        <span style={{ fontWeight: selectedFacultyIds.includes(u.userId) ? 600 : 400, fontSize: "0.87rem", color: "var(--text-primary)" }}>
                                          {u.name || u.username}
                                        </span>
                                        {u.username && u.name && (
                                          <span style={{ fontSize: "0.73rem", color: "var(--text-muted)", marginLeft: "6px" }}>
                                            @{u.username}
                                          </span>
                                        )}
                                      </span>
                                    </label>
                                  ))}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── Info box ── */}
        <div style={{
          padding: "10px 14px", borderRadius: "var(--radius-sm)",
          background: "rgba(16,185,129,0.08)", border: "1px solid rgba(16,185,129,0.2)",
          fontSize: "0.8rem", color: "#10b981", marginBottom: "20px"
        }}>
          {recipientType === "student"
            ? <>✅ Will be sent to <strong>all students</strong> in your institute.</>
            : facultyTarget === "all"
              ? <>✅ Will be sent to <strong>all faculty</strong> in your institute.</>
              : customRecipientCount > 0
                ? <>✅ Will be sent to <strong>{customRecipientCount} selected faculty</strong> member{customRecipientCount !== 1 ? "s" : ""}.</>
                : <>⚠️ No faculty selected yet. Expand a department to select members.</>
          }
        </div>

        <div className="modal-actions">
          <button className="btn icon-btn" onClick={onClose} disabled={sending}>Cancel</button>
          <button
            className="btn primary-btn small-btn"
            style={{ background: "linear-gradient(135deg,#3b82f6,#2563eb)" }}
            onClick={handleSend}
            disabled={
              sending || !batchName.trim() || selectedIds.length === 0 ||
              (recipientType === "faculty" && facultyTarget === "custom" && customRecipientCount === 0)
            }
          >
            {sending
              ? <><span className="spinner" style={{ width: 13, height: 13 }} /> Sending…</>
              : <><SendIcon /> Send Module</>}
          </button>
        </div>
      </div>
    </div>
  );
}
// ── Create Bundle Modal — Premium Redesign ──
const BUNDLE_PALETTES = [
  { label: "Indigo",  accentGrad: "linear-gradient(135deg,#6366f1,#8b5cf6)", accentColor: "#6366f1" },
  { label: "Emerald", accentGrad: "linear-gradient(135deg,#10b981,#059669)", accentColor: "#10b981" },
  { label: "Sky",     accentGrad: "linear-gradient(135deg,#0ea5e9,#2563eb)", accentColor: "#0ea5e9" },
  { label: "Rose",    accentGrad: "linear-gradient(135deg,#f43f5e,#e11d48)", accentColor: "#f43f5e" },
  { label: "Amber",   accentGrad: "linear-gradient(135deg,#f59e0b,#d97706)", accentColor: "#f59e0b" },
  { label: "Violet",  accentGrad: "linear-gradient(135deg,#8b5cf6,#7c3aed)", accentColor: "#8b5cf6" },
];

function CreateBundleModal({ onClose, onSubmit }) {
  const [name, setName] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const icon = autoSelectIcon(name);
  const [palette, setPalette] = useState(BUNDLE_PALETTES[0]);

  const handleKeyDown = (e) => { if (e.key === "Escape") onClose(); };

  return (
    <div className="cbm-overlay animate-fade-in" onClick={onClose} onKeyDown={handleKeyDown}>
      <div className="cbm-panel" onClick={e => e.stopPropagation()}>

        {/* ── Left: Form ── */}
        <div className="cbm-form-side">
          <div className="cbm-header">
            <div>
              <h2 className="cbm-title">New Collection</h2>
              <p className="cbm-desc">Group your modules into a named collection for easy management.</p>
            </div>
            <button className="cbm-close" onClick={onClose}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>

          <div className="cbm-fields">
            <div className="cbm-field">
              <label className="cbm-label">Collection Name <span className="cbm-required">*</span></label>
              <input
                type="text"
                className="cbm-input"
                placeholder="e.g. 2027 Data, NAAC Cycle 2"
                value={name}
                onChange={e => setName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="cbm-field">
              <label className="cbm-label">Description <span className="cbm-optional">(optional)</span></label>
              <input
                type="text"
                className="cbm-input"
                placeholder="e.g. Academic records for year 2027-28"
                value={subtitle}
                onChange={e => setSubtitle(e.target.value)}
              />
            </div>



            <div className="cbm-field">
              <label className="cbm-label">Accent Color</label>
              <div className="cbm-palette-grid">
                {BUNDLE_PALETTES.map(p => (
                  <button
                    key={p.label}
                    type="button"
                    className={`cbm-palette-btn ${palette.label === p.label ? "cbm-palette-btn-active" : ""}`}
                    style={{ background: p.accentGrad }}
                    onClick={() => setPalette(p)}
                    title={p.label}
                  >
                    {palette.label === p.label && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="cbm-actions">
            <button className="cbm-cancel" onClick={onClose}>Cancel</button>
            <button
              className="cbm-submit"
              style={{ background: palette.accentGrad }}
              onClick={() => onSubmit({ name: name.trim(), subtitle: subtitle.trim(), icon, ...palette })}
              disabled={!name.trim()}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Create Collection
            </button>
          </div>
        </div>

        {/* ── Right: Live Preview ── */}
        <div className="cbm-preview-side">
          <p className="cbm-preview-label">Preview</p>
          <div
            className="cbm-preview-card"
            style={{ '--accent-grad': palette.accentGrad, '--accent-color': palette.accentColor }}
          >
            <div className="cbm-preview-card-bg" />
            <div className="mm-collection-card-inner">
              <div className="mm-collection-icon-wrap">
                <span className="mm-collection-icon">{icon}</span>
              </div>
              <div className="mm-collection-info">
                <div className="mm-collection-title">{name || "Collection Name"}</div>
                <div className="mm-collection-sub">{subtitle || "Your description here"}</div>
              </div>
            </div>
            <div className="mm-collection-stats">
              <div className="mm-collection-stat">
                <span className="mm-collection-stat-num">0</span>
                <span className="mm-collection-stat-label">Modules</span>
              </div>
            </div>
            <div className="mm-collection-arrow">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            </div>
          </div>
          <p className="cbm-preview-hint">This is how your collection card will appear on the main page.</p>
        </div>

      </div>
    </div>
  );
}

export default ModuleManager;
