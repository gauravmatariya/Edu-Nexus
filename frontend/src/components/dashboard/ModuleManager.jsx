import React, { useState, useEffect, useCallback } from "react";
// eslint-disable-next-line
import { fetchModules, createModule, updateModule, deleteModule, submitBulkActivity, updateModuleRoleAccess, saveUserData, fetchUserData, clearUserData, sendAllModules, resetAllModules, sendModule, sendModuleBatch } from "../../services/api";

// ── Icons ──
function PlusIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>; }
function CheckIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>; }
function TrashIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>; }

function ShieldIcon()  { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>; }
function SettingsIcon(){ return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>; }
function SendIcon()    { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>; }
function PaperSendIcon(){ return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>; }

// ── ICONS palette for selection ──
const ICONS = ["📋","📊","📈","🔬","🏗️","📝","🎯","⚡","🔧","💡","📐","🧪","🎨","🌐","📡","🔒","📦","🛠️","💼","📑","🗂️"];

// ── Role badges ──
const ROLE_LABELS = { faculty: "Faculty", student: "Student" };
const ROLE_COLORS = { faculty: "#6366f1", student: "#10b981" };

function ModuleManager({ showToast, onRefresh, onNavigate }) {
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeModule, setActiveModule] = useState(null);
  const [filledModules, setFilledModules] = useState({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingModule, setEditingModule] = useState(null);
  const [showSummary, setShowSummary] = useState(false);
  // const [sendingModule,       setSendingModule]       = useState(null); // module being sent (legacy per-card)
  const [showSendBatchModal, setShowSendBatchModal] = useState(false);  // new batch modal
  const [batchPreselect,     setBatchPreselect]     = useState(null);   // pre-selected module for per-card send

  const [submitting, setSubmitting] = useState(false);
  const [roleAccessEditing, setRoleAccessEditing] = useState(null); // module being edited for role_access
  const [customizeMode, setCustomizeMode] = useState(false);

  const role = localStorage.getItem("auth_role");
  const isStudent = role === "student";
  const isAdmin = role === "university_admin" || role === "institute_admin" || role === "super_admin" || role === "admin";

  const loadModules = useCallback(async () => {
    try { setLoading(true); const data = await fetchModules(); setModules(data); }
    catch (e) { console.error("Failed to load modules:", e); showToast?.("Failed to load modules", "error"); }
    finally { setLoading(false); }
  }, [showToast]);

  useEffect(() => { loadModules(); }, [loadModules]);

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
      await createModule(moduleData);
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
  const handleBatchSend = async (batchName, selectedModuleIds, targetRoles) => {
    try {
      const res = await sendModuleBatch(batchName, selectedModuleIds, targetRoles);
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
  const defaultModules = modules.filter(m => m.isDefault);
  const customModules  = modules.filter(m => !m.isDefault);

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

  // ── Module Grid ──
  if (loading) return <div className="dashboard-loading"><span className="spinner"/><p>Loading Modules...</p></div>;

  return (
    <div className={`dashboard-view animate-fade-in ${isStudent ? "student-module-view" : ""}`}>
      {/* Toolbar */}
      <div className="mm-toolbar">
        <div>
          <h2 style={{fontSize:"1.4rem",fontWeight:800,color:"var(--text-primary)"}}>
            {isStudent ? "📚 My Academic Modules" : "📝 Add New Module"}
          </h2>
          <p style={{color:"var(--text-secondary)",fontSize:"0.88rem",marginTop:"2px"}}>
            {isStudent
              ? "Select a module to add your academic records"
              : "Select modules to fill academic data"}
          </p>
        </div>
        <div style={{display:"flex",gap:"10px",alignItems:"center"}}>
          {filledCount > 0 && (
            <button className="btn primary-btn small-btn" onClick={() => setShowSummary(true)}>
              📦 Review &amp; Submit ({filledCount})
            </button>
          )}

          <button className={`btn small-btn mm-customize-toggle ${customizeMode ? "mm-customize-active" : ""}`}
            onClick={() => setCustomizeMode(!customizeMode)}>
            {customizeMode ? <><span className="mm-customize-dot active"></span> Done</> : <><SettingsIcon/> Customize</>}
          </button>

          <button className="btn primary-btn small-btn" style={{background:"linear-gradient(135deg,#10b981,#059669)"}} onClick={() => setShowCreateModal(true)}>
            <PlusIcon/> Create Form
          </button>
          {!isStudent && onNavigate && (
            <button className="btn primary-btn small-btn" style={{background:"linear-gradient(135deg,#8b5cf6,#6d28d9)"}} onClick={() => onNavigate("aiExcelManager")}>
              🧠 AI Data Manager
            </button>
          )}
        </div>
      </div>

      {/* Filled Modules Banner */}
      {filledCount > 0 && (
        <div className="mm-filled-banner">
          <CheckIcon/> <strong>{filledCount}</strong> module(s) filled — click "Review &amp; Submit" to generate your combined data file.
        </div>
      )}

      {/* ── Default Modules Section ── */}
      <div className="mm-section-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <span className="mm-section-dot default"></span>
          {isStudent ? "Available Modules" : "Default Modules"} <span className="mm-section-count">{defaultModules.length}</span>
        </div>
      </div>
      <div className={`mm-grid ${isStudent ? "mm-grid-student" : ""}`}>
        {defaultModules.map((mod, idx) => {
          const isFilled = !!filledModules[mod.moduleId];
          return (
            <div
              key={mod._id}
              className={`mm-card ${isFilled ? "mm-card-filled" : ""} ${isStudent ? "mm-card-student" : ""} ${customizeMode ? "mm-card-editable" : ""}`}
              onClick={() => setActiveModule(mod)} style={{ cursor: "pointer" }}
            >
              {isFilled && <div className="mm-card-check"><CheckIcon/></div>}
              <div className="mm-card-controls">
                <button className="mm-ctrl-btn mm-ctrl-edit" title="Customize Module"
                  onClick={e => { e.stopPropagation(); setEditingModule(mod); }}><SettingsIcon/></button>
                <button className="mm-ctrl-btn mm-ctrl-delete" title="Delete Module"
                  onClick={e => { e.stopPropagation(); handleDeleteModule(mod._id); }}><TrashIcon/></button>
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
                <div className="mm-card-meta">{mod.fields.length} fields</div>
              </div>
              <div className="mm-card-arrow">→</div>
            </div>
          );
        })}
      </div>

      {/* ── Custom Modules Section ── */}
      <>
        <div className="mm-section-label" style={{marginTop:"28px"}}>
          <span className="mm-section-dot custom"></span>
          Custom Modules <span className="mm-section-count">{customModules.length}</span>
          <span style={{fontSize:"0.72rem",color:"var(--text-muted)",marginLeft:"auto"}}>Full Control</span>
        </div>
        {customModules.length === 0 ? (
          <div className="mm-empty-custom">
            <p>No custom modules yet.</p>
            <p style={{fontSize:"0.8rem",color:"var(--text-muted)"}}>Click "Create Form" above to add one.</p>
          </div>
        ) : (
          <div className={`mm-grid ${isStudent ? "mm-grid-student" : ""}`}>
            {customModules.map((mod, idx) => {
              const isFilled = !!filledModules[mod.moduleId];
              return (
                <div key={mod._id} className={`mm-card ${isFilled ? "mm-card-filled" : ""} ${isStudent ? "mm-card-student" : ""} ${customizeMode ? "mm-card-editable" : ""}`} onClick={() => setActiveModule(mod)} style={{ animationDelay: `${idx * 0.04}s`, cursor: "pointer" }}>
                  {isFilled && <div className="mm-card-check"><CheckIcon/></div>}
                  <div className="mm-card-controls">
                    <button className="mm-ctrl-btn mm-ctrl-edit" title="Customize Module"
                      onClick={e => { e.stopPropagation(); setEditingModule(mod); }}><SettingsIcon/></button>
                    <button className="mm-ctrl-btn mm-ctrl-delete" title="Delete Module"
                      onClick={e => { e.stopPropagation(); handleDeleteModule(mod._id); }}><TrashIcon/></button>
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
                    <div className="mm-card-meta">{mod.fields.length} fields <span className="mm-card-custom-tag">Custom</span></div>
                  </div>
                  <div className="mm-card-arrow">→</div>
                </div>
              );
            })}
          </div>
        )}
      </>

      {isAdmin && (
        <div style={{ marginTop: "32px", display: "flex", justifyContent: "flex-end", gap: "12px" }}>
          <button className="btn outline" style={{ border: "1px solid var(--surface-border)", color: "var(--text-secondary)", padding: "12px 24px", fontSize: "1.05rem" }} onClick={handleResetModules}>
            <TrashIcon /> Reset
          </button>
          <button className="btn primary-btn" style={{ background: "linear-gradient(135deg,#3b82f6,#2563eb)", padding: "12px 24px", fontSize: "1.05rem" }} onClick={handleSendModule}>
            <SendIcon/> Send Modules
          </button>
        </div>
      )}

      {/* Create Module Modal */}
      {showCreateModal && (
        <ModuleFormModal mode="create" onClose={() => setShowCreateModal(false)} onSubmit={handleCreateModule} />
      )}

      {/* Edit Module Modal */}
      {editingModule && (
        <ModuleFormModal mode="edit" module={editingModule} onClose={() => setEditingModule(null)} onSubmit={handleEditModule} onDelete={handleDeleteModule} />
      )}

      {/* Role Access Editor Modal (Super Admin) */}
      {roleAccessEditing && (
        <RoleAccessModal
          module={roleAccessEditing}
          onClose={() => setRoleAccessEditing(null)}
          onSave={(newAccess) => handleRoleAccessUpdate(roleAccessEditing._id, newAccess)}
        />
      )}

      {/* Send Batch Modal — triggered by both the bulk "Send Modules" button and per-card send icon */}
      {showSendBatchModal && (
        <SendBatchModal
          modules={modules}
          preselectedModule={batchPreselect}
          onClose={() => { setShowSendBatchModal(false); setBatchPreselect(null); }}
          onSend={handleBatchSend}
          showToast={showToast}
        />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Dynamic Form — renders fields based on module definition
// ═══════════════════════════════════════════════════════════════════════════
export function DynamicForm({ module, onSave, onCancel, onClear }) {
  const [fields, setFields] = useState(() => [...(module.fields || [])]);
  const [values, setValues] = useState(() => {
    const init = {};
    module.fields.forEach(f => {
      init[f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
    });
    return init;
  });

  const userId = localStorage.getItem("auth_userId");

  useEffect(() => {
    fetchUserData(userId).then(data => {
      if (data.modules && data.modules[module.name]) {
        setValues(data.modules[module.name]);
      }
    }).catch(console.error);
  }, [module.name, userId]);

  const [showFieldBuilder, setShowFieldBuilder] = useState(false);
  const [editingFieldIndex, setEditingFieldIndex] = useState(null);
  const [newField, setNewField] = useState({ label: "", type: "text", required: false, options: "" });

  const handleChange = (name, val) => {
    setValues(prev => ({ ...prev, [name]: val }));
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
      alert(`Please fill: ${exactName}`); 
      return; 
    }
    
    try {
      const trimmedValues = {};
      Object.keys(values).forEach(k => {
        trimmedValues[k] = values[k] !== null && values[k] !== undefined ? String(values[k]).trim() : values[k];
      });

      await onSave(trimmedValues, fields);
    } catch(err) {
      console.error("Save error:", err);
    }
  };


  const handleReset = async () => {
    if (window.confirm("Clear all data in this form? It will be deleted permanently.")) {
      try {
        await clearUserData(userId, module.name);
        // Reset local form state to empty so re-opening the form shows blank fields
        const emptyValues = {};
        module.fields.forEach(f => {
          emptyValues[f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
        });
        setValues(emptyValues);
        // Notify Data Manager to remove this module's card immediately
        window.dispatchEvent(new CustomEvent("records_changed", { detail: { cleared: module.name } }));
        console.log(`✅ Module '${module.name}' data cleared — Data Manager notified.`);
        // Also notify parent to remove this module from filledModules tracking
        onClear?.();
        // Navigate back to the module list (don't leave user on empty form)
        onCancel?.();
      } catch (err) {
        console.error("Clear error:", err);
        alert(err.response?.data?.message || "Failed to clear data. Please try again.");
      }
    }
  };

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
    if (fields.length <= 1) { alert("At least one field is required."); return; }
    if (window.confirm("Remove this field?")) {
      setFields(prev => prev.filter((_, i) => i !== index));
    }
  };

  const saveBuiltField = () => {
    if (!newField.label.trim()) return alert("Field Name is required");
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
                <option value="file">File Upload</option>
                <option value="checklist">Checklist</option>
                <option value="year">Year</option>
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
        {fields.map((field, i) => (
          <div className="input-field" key={field.name + i}>
            <label style={{display: "flex", justifyContent: "space-between", alignItems: "center"}}>
              <span>{field.label} {field.required && <span style={{color:"var(--error)"}}>*</span>}</span>
                <div style={{display: "flex", gap: "6px", opacity: 0.8}}>
                  <button type="button" onClick={() => openEditBuilder(i, field)} title="Edit Field" style={{background: "none", border: "none", cursor: "pointer", fontSize: "0.85rem", color: "var(--text-secondary)"}}>✏️</button>
                  <button type="button" onClick={() => deleteField(i)} title="Delete Field" style={{background: "none", border: "none", cursor: "pointer", fontSize: "0.85rem", color: "var(--text-secondary)"}}>❌</button>
                </div>
            </label>
            {field.type === "textarea" ? (
              <textarea value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} rows={3} className="mm-textarea" />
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
            ) : (
              <input type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "month" ? "month" : field.type === "url" ? "url" : field.type === "email" ? "email" : "text"}
                value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)}
                placeholder={field.label} />
            )}
          </div>
        ))}
      </div>
      <div className="module-form-actions">
        <div style={{ display: "flex", gap: "10px" }}>
          <button type="button" className="btn small-btn cancel-btn" onClick={onCancel}>← Back</button>
          <button type="button" className="btn small-btn" onClick={handleReset} style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }}>Clear Data</button>
        </div>
          <button type="submit" className="btn primary-btn module-submit-btn">
            💾 Save Module Data
          </button>
      </div>
    </form>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Module Form Modal — shared for Create & Edit
// ═══════════════════════════════════════════════════════════════════════════
function ModuleFormModal({ mode, module, onClose, onSubmit, onDelete }) {
  const isEdit = mode === "edit";
  const [name, setName] = useState(isEdit ? module.name : "");
  const [icon, setIcon] = useState(isEdit ? module.icon : "📋");
  const [roleAccess, setRoleAccess] = useState(
    isEdit && module.role_access ? [...module.role_access] : ["faculty", "student"]
  );
  const [year, setYear] = useState(isEdit ? module.year || new Date().getFullYear() : new Date().getFullYear());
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
    if (!name.trim()) { alert("Module name is required"); return; }
    const cleanFields = fields.filter(f => f.label.trim()).map(f => ({
      name: f.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, ""),
      label: f.label.trim(),
      type: f.type,
      required: !!f.required,
      options: (f.type === "select" || f.type === "checklist")
        ? (typeof f.options === "string" ? f.options.split(",").map(s => s.trim()).filter(Boolean) : f.options || [])
        : [],
    }));
    if (cleanFields.length === 0) { alert("At least one field is required"); return; }
    if (roleAccess.length === 0) { alert("Select at least one role"); return; }
    setSaving(true);
    try { await onSubmit({ name: name.trim(), icon, fields: cleanFields, role_access: roleAccess, year: parseInt(year, 10) }); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay animate-fade-in" onClick={onClose}>
      <div className="modal-box glass-form mm-modal-scale" onClick={e => e.stopPropagation()} style={{ maxWidth: 600, maxHeight: "85vh", overflowY: "auto" }}>
        <h3 style={{marginBottom:"16px"}}>{isEdit ? "🛠️ Customize Module" : "✨ Create New Module"}</h3>
        <form onSubmit={handleSubmit}>
          {/* Module Name */}
          <div className="input-grid" style={{marginBottom:"20px"}}>
            <div className="input-field" style={{gridColumn:"1/-1"}}>
              <label>Module Name <span style={{color:"var(--error)"}}>*</span></label>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Industry Visit Report" required />
            </div>
            <div className="input-field" style={{gridColumn:"1/-1"}}>
              <label>Icon</label>
              <div className="mm-icon-grid">
                {ICONS.map(ic => (
                  <button key={ic} type="button" onClick={() => setIcon(ic)}
                    className={`mm-icon-btn ${icon === ic ? "mm-icon-active" : ""}`}>{ic}</button>
                ))}
              </div>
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
                    <option value="text">Text</option><option value="number">Number</option>
                    <option value="date">Date</option><option value="month">Month</option>
                    <option value="url">URL</option><option value="textarea">Textarea</option>
                    <option value="select">Dropdown</option>
                    <option value="email">Email</option>
                    <option value="file">File Upload</option>
                    <option value="checklist">Checklist</option>
                    <option value="year">Year</option>
                  </select>
                  {(f.type === "select" || f.type === "checklist") && (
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

// ═══════════════════════════════════════════════════════════════════════════
// Role Access Modal — lets super_admin toggle role_access on any module
// ═══════════════════════════════════════════════════════════════════════════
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

// ═══════════════════════════════════════════════════════════════════════════
// Send Batch Modal — admin names the module bundle, picks forms & roles,
// then sends ONE notification per user (not one per form).
// ═══════════════════════════════════════════════════════════════════════════
function SendBatchModal({ modules, preselectedModule, onClose, onSend, showToast }) {
  const [batchName,     setBatchName]     = useState("");
  const [selectedIds,   setSelectedIds]   = useState(() =>
    preselectedModule ? [preselectedModule.moduleId] : modules.map(m => m.moduleId)
  );
  const [selectedRoles, setSelectedRoles] = useState(["faculty"]);
  const [sending,       setSending]       = useState(false);

  const toggleModule = (id) =>
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const toggleRole = (r) =>
    setSelectedRoles(prev => prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]);

  const handleSend = async () => {
    if (!batchName.trim()) { showToast?.("Please enter a Module Name", "error"); return; }
    if (selectedIds.length === 0) { showToast?.("Select at least one form", "error"); return; }
    if (selectedRoles.length === 0) { showToast?.("Select at least one role", "error"); return; }
    setSending(true);
    try {
      await onSend(batchName.trim(), selectedIds, selectedRoles);
    } finally {
      setSending(false);
    }
  };

  const ROLE_CFG = [
    { key: "faculty", label: "Faculty",  desc: "All faculty members in your institute",  color: "#6366f1" },
    { key: "student", label: "Student",  desc: "All students in your institute",          color: "#10b981" },
  ];

  return (
    <div className="modal-overlay animate-fade-in" onClick={onClose}>
      <div
        className="modal-box glass-form mm-modal-scale"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: 520, maxHeight: "90vh", overflowY: "auto" }}
      >
        {/* Header */}
        <h3 style={{ marginBottom: "6px" }}>📤 Send Module</h3>
        <p style={{ color: "var(--text-muted)", fontSize: "0.82rem", marginBottom: "20px" }}>
          All selected forms will be grouped under one module name. Users receive a single notification.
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
                key={s}
                type="button"
                onClick={() => setBatchName(s)}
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
            maxHeight: "200px", overflowY: "auto",
            border: "1px solid var(--surface-border)", borderRadius: "var(--radius-sm)",
            background: "var(--bg-primary)"
          }}>
            {/* Select All / Clear */}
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
              <label
                key={mod.moduleId}
                style={{
                  display: "flex", alignItems: "center", gap: "10px",
                  padding: "9px 12px",
                  borderBottom: "1px solid var(--surface-border)",
                  cursor: "pointer",
                  background: selectedIds.includes(mod.moduleId) ? "rgba(59,130,246,0.06)" : "transparent",
                  transition: "background 0.15s"
                }}
              >
                <input
                  type="checkbox"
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

        {/* ── Target Roles ── */}
        <div style={{ marginBottom: "20px" }}>
          <label style={{ display: "block", fontWeight: 600, fontSize: "0.88rem", marginBottom: "8px", color: "var(--text-secondary)" }}>
            Send To
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {ROLE_CFG.map(r => (
              <label
                key={r.key}
                className={`mm-role-toggle-lg ${selectedRoles.includes(r.key) ? "active" : ""}`}
                style={selectedRoles.includes(r.key)
                  ? { borderColor: r.color, background: r.color + "12", cursor: "pointer" }
                  : { cursor: "pointer" }}
              >
                <input
                  type="checkbox"
                  checked={selectedRoles.includes(r.key)}
                  onChange={() => toggleRole(r.key)}
                  style={{ display: "none" }}
                />
                <span
                  className="mm-role-toggle-dot-lg"
                  style={selectedRoles.includes(r.key) ? { background: r.color } : {}}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{r.label}</div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{r.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        {/* Info box */}
        <div style={{
          padding: "10px 14px", borderRadius: "var(--radius-sm)",
          background: "rgba(16,185,129,0.08)", border: "1px solid rgba(16,185,129,0.2)",
          fontSize: "0.8rem", color: "#10b981", marginBottom: "20px"
        }}>
          ✅ Users will receive <strong>one notification</strong> for the module "<em>{batchName.trim() || "…"}</em>" containing all {selectedIds.length} selected form(s).
        </div>

        <div className="modal-actions">
          <button className="btn icon-btn" onClick={onClose} disabled={sending}>Cancel</button>
          <button
            className="btn primary-btn small-btn"
            style={{ background: "linear-gradient(135deg,#3b82f6,#2563eb)" }}
            onClick={handleSend}
            disabled={sending || !batchName.trim() || selectedIds.length === 0 || selectedRoles.length === 0}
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

export default ModuleManager;
