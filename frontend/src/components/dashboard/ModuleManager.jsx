import React, { useState, useEffect, useCallback } from "react";
import { fetchModules, createModule, updateModule, deleteModule, submitBulkActivity, updateModuleRoleAccess, fetchRecords, fetchDataByModule, createRecord, updateRecord } from "../../lib/api";

// ── Icons ──
function PlusIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>; }
function CheckIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>; }
function TrashIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>; }
function EditIcon() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>; }
function ShieldIcon() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>; }
function SettingsIcon() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>; }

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
  const [submitting, setSubmitting] = useState(false);
  const [roleAccessEditing, setRoleAccessEditing] = useState(null); // module being edited for role_access
  const [customizeMode, setCustomizeMode] = useState(false);

  const role = localStorage.getItem("auth_role");
  const isSuperAdmin = role === "super_admin";
  const isStudent = role === "student";

  const loadModules = useCallback(async () => {
    try { setLoading(true); const data = await fetchModules(); setModules(data); }
    catch (e) { console.error("Failed to load modules:", e); showToast?.("Failed to load modules", "error"); }
    finally { setLoading(false); }
  }, [showToast]);

  useEffect(() => { loadModules(); }, [loadModules]);

  // ── Form handling ──
  const handleFormSave = async (moduleData, formValues, updatedFields, editingRecordId = null) => {
    try {
      if (editingRecordId) {
        await updateRecord(editingRecordId, { formFields: formValues });
        showToast?.(`✅ ${moduleData.name} updated successfully`);
        onRefresh?.();
        window.dispatchEvent(new Event("records_changed"));
        return editingRecordId;
      } else {
        const res = await createRecord({ moduleName: moduleData.name, sheetSection: moduleData.sheetSection, formFields: formValues });
        console.log("Saved data from Add New Form:", res);
        showToast?.(`✅ ${moduleData.name} saved successfully`);
        onRefresh?.();
        window.dispatchEvent(new Event("records_changed"));
        return res.record?._id;
      }
      // Notice: We purposefully keep data available in form and do NOT call setActiveModule(null)
    } catch (e) {
      showToast?.(e.response?.data?.error || "Failed to save data", "error");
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
        <DynamicForm module={activeModule} existingValues={filledModules[activeModule.moduleId]?.values}
          onSave={(values, updatedFields, editingId) => handleFormSave(activeModule, values, updatedFields, editingId)} onCancel={() => setActiveModule(null)} isSuperAdmin={isSuperAdmin} role={role} />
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

          {isSuperAdmin && (
            <button className={`btn small-btn ${customizeMode ? "primary-btn" : "outline-btn"}`}
              style={{
                transition: "all 0.2s ease",
                transform: customizeMode ? "scale(1.05)" : "scale(1)",
                border: customizeMode ? "none" : "1px solid var(--surface-border)",
                background: customizeMode ? "var(--primary-color)" : "transparent"
              }}
              onClick={() => setCustomizeMode(!customizeMode)}>
              {customizeMode ? "✅ Done" : "⚙️ Customize"}
            </button>
          )}

          {isSuperAdmin && (
            <button className="btn primary-btn small-btn" style={{background:"linear-gradient(135deg,#10b981,#059669)"}} onClick={() => setShowCreateModal(true)}>
              <PlusIcon/> Create Form
            </button>
          )}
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
              className={`mm-card ${isFilled ? "mm-card-filled" : ""} ${isStudent ? "mm-card-student" : ""}`}
              onClick={() => setActiveModule(mod)} style={{ cursor: "pointer" }}
            >
              {isFilled && <div className="mm-card-check"><CheckIcon/></div>}
              {customizeMode && !isStudent && (
                <div className="mm-card-controls" style={{opacity: 1, animation: "fadeIn 0.2s ease"}}>
                  <button className="mm-ctrl-btn mm-ctrl-edit" title="Customize Module" style={{background: "var(--text-secondary)", color: "white"}}
                    onClick={e => { e.stopPropagation(); setEditingModule(mod); }}><SettingsIcon/></button>
                  <button className="mm-ctrl-btn mm-ctrl-delete" title="Delete Module"
                    onClick={e => { e.stopPropagation(); handleDeleteModule(mod._id); }}><TrashIcon/></button>
                </div>
              )}

              {/* Role access badges — super admin only */}
              {isSuperAdmin && (
                <div className="mm-card-role-badges">
                  <button className="mm-role-edit-btn" title="Edit role access" onClick={e => {
                    e.stopPropagation();
                    setRoleAccessEditing(mod);
                  }}><ShieldIcon/></button>
                </div>
              )}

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
      {(customModules.length > 0 || isSuperAdmin) && (
        <>
        <div className="mm-section-label" style={{marginTop:"28px"}}>
          <span className="mm-section-dot custom"></span>
          Custom Modules <span className="mm-section-count">{customModules.length}</span>
          {isSuperAdmin && <span style={{fontSize:"0.72rem",color:"var(--text-muted)",marginLeft:"auto"}}>Super Admin • Full Control</span>}
        </div>
        {customModules.length === 0 ? (
          <div className="mm-empty-custom">
            <p>No custom modules yet.</p>
            {isSuperAdmin && <p style={{fontSize:"0.8rem",color:"var(--text-muted)"}}>Click "Create Form" above to add one.</p>}
          </div>
        ) : (
          <div className={`mm-grid ${isStudent ? "mm-grid-student" : ""}`}>
            {customModules.map((mod, idx) => {
              const isFilled = !!filledModules[mod.moduleId];
              return (
                <div key={mod._id} className={`mm-card ${isFilled ? "mm-card-filled" : ""} ${isStudent ? "mm-card-student" : ""}`} onClick={() => setActiveModule(mod)} style={{ animationDelay: `${idx * 0.04}s`, cursor: "pointer" }}>
                  {isFilled && <div className="mm-card-check"><CheckIcon/></div>}
                  {customizeMode && !isStudent && (
                    <div className="mm-card-controls" style={{opacity: 1, animation: "fadeIn 0.2s ease"}}>
                      <button className="mm-ctrl-btn mm-ctrl-edit" title="Customize Module" style={{background: "var(--text-secondary)", color: "white"}}
                        onClick={e => { e.stopPropagation(); setEditingModule(mod); }}><SettingsIcon/></button>
                      <button className="mm-ctrl-btn mm-ctrl-delete" title="Delete Module"
                        onClick={e => { e.stopPropagation(); handleDeleteModule(mod._id); }}><TrashIcon/></button>
                    </div>
                  )}
                  {/* Role access badges for super admin */}
                  {isSuperAdmin && (
                    <div className="mm-card-role-badges">
                      <button className="mm-role-edit-btn" title="Edit role access" onClick={e => {
                        e.stopPropagation();
                        setRoleAccessEditing(mod);
                      }}><ShieldIcon/></button>
                    </div>
                  )}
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
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Dynamic Form — renders fields based on module definition
// ═══════════════════════════════════════════════════════════════════════════
export function DynamicForm({ module, existingValues, onSave, onCancel, isSuperAdmin, role }) {
  const [fields, setFields] = useState(() => [...(module.fields || [])]);
  const [values, setValues] = useState(() => {
    if (existingValues) return { ...existingValues };
    const savedDraft = localStorage.getItem(`draft_${module.name}`);
    if (savedDraft) {
      try {
        return JSON.parse(savedDraft);
      } catch (e) {}
    }
    const init = {};
    module.fields.forEach(f => {
      init[f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
    });
    return init;
  });

  const [dbRecords, setDbRecords] = useState([]);
  const [editingRecordId, setEditingRecordId] = useState("");

  useEffect(() => {
    fetchDataByModule(module.name).then(all => {
      setDbRecords(all);
    }).catch(console.error);
  }, [module.name]);

  const loadDbRecords = () => {
    fetchDataByModule(module.name).then(all => {
      setDbRecords(all);
    }).catch(console.error);
  };

  const loadRecord = (id) => {
    setEditingRecordId(id);
    if (!id) {
      // Reset form
      const init = {};
      module.fields.forEach(f => { init[f.name] = f.type === "select" && f.options?.length ? f.options[0] : ""; });
      setValues(init);
      localStorage.setItem(`draft_${module.name}`, JSON.stringify(init));
    } else {
      const rec = dbRecords.find(r => r._id === id);
      const recFields = rec?.formFields || rec?.fields;
      if (rec && recFields) {
        setValues(recFields);
        localStorage.setItem(`draft_${module.name}`, JSON.stringify(recFields));
      }
    }
  };

  const [showFieldBuilder, setShowFieldBuilder] = useState(false);
  const [editingFieldIndex, setEditingFieldIndex] = useState(null);
  const [newField, setNewField] = useState({ label: "", type: "text", required: false, options: "" });

  const handleChange = (name, val) => {
    setValues(prev => {
      const next = { ...prev, [name]: val };
      localStorage.setItem(`draft_${module.name}`, JSON.stringify(next));
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    console.log("== FORM DATA BEFORE SUBMIT ==");
    console.log("Values:", values);

    // Trim all values and find any missing required field
    const missing = fields.find(f => {
      if (!f.required) return false;
      
      const val = values[f.name];
      // Instead of !val, check for null/undefined/empty
      if (val === null || val === undefined || String(val).trim() === "") {
        return true;
      }
      return false;
    });

    if (missing) { 
      const exactName = missing.label || missing.name;
      if (missing.type === "date" || missing.type === "month") {
        alert(`Please enter a valid date in '${exactName}'`);
      } else {
        alert(`Please fill: ${exactName}`); 
      }
      return; 
    }
    
    try {
      // Ensure all sent values are trimmed
      const trimmedValues = {};
      Object.keys(values).forEach(k => {
        trimmedValues[k] = values[k] !== null && values[k] !== undefined ? String(values[k]).trim() : values[k];
      });

      const newId = await onSave(trimmedValues, fields, editingRecordId);
      console.log("== DEBUG LOG ==");
      console.log("moduleName:", module.name);
      console.log("Saved data (formFields):", trimmedValues);
      console.log("API response ID:", newId);
      
      loadDbRecords(); // Immediately update state
      if (newId && !editingRecordId) {
        setEditingRecordId(newId);
      }
    } catch(err) {
      console.error("Save error:", err);
    }
  };

  const handleReset = () => {
    if (window.confirm("Clear all data in this form? This cannot be undone.")) {
      const init = {};
      module.fields.forEach(f => { init[f.name] = f.type === "select" && f.options?.length ? f.options[0] : ""; });
      setValues(init);
      setEditingRecordId("");
      localStorage.removeItem(`draft_${module.name}`);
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
          <select value={editingRecordId} onChange={e => loadRecord(e.target.value)} style={{padding: "4px 8px", borderRadius: "4px", background: "var(--bg-secondary)", color: "var(--text-primary)", border: "1px solid var(--surface-border)"}}>
            <option value="">➕ Create New Record</option>
            {dbRecords.map((r, idx) => (
               <option key={r._id} value={r._id}>✏️ Edit: Record {dbRecords.length - idx} ({new Date(r.createdAt).toLocaleDateString()})</option>
            ))}
          </select>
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
              <textarea value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} rows={3} className="mm-textarea" disabled={role !== "super_admin" && role !== "admin"} />
            ) : field.type === "select" ? (
              <select value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} disabled={role !== "super_admin" && role !== "admin"}>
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
                      }} disabled={role !== "super_admin" && role !== "admin"} />
                      {opt}
                    </label>
                  );
                })}
              </div>
            ) : field.type === "file" ? (
              <input type="file" onChange={e => handleChange(field.name, e.target.files[0] ? e.target.files[0].name : "")} disabled={role !== "super_admin" && role !== "admin"} />
            ) : field.type === "year" ? (
              <input type="number" min="1900" max="2100" value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)} placeholder={field.label} disabled={role !== "super_admin" && role !== "admin"} />
            ) : (
              <input type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "month" ? "month" : field.type === "url" ? "url" : field.type === "email" ? "email" : "text"}
                value={values[field.name] || ""} onChange={e => handleChange(field.name, e.target.value)}
                placeholder={field.label} disabled={role !== "super_admin" && role !== "admin"} />
            )}
          </div>
        ))}
      </div>
      <div className="module-form-actions">
        <div style={{ display: "flex", gap: "10px" }}>
          <button type="button" className="btn small-btn cancel-btn" onClick={onCancel}>← Back</button>
          <button type="button" className="btn small-btn" onClick={handleReset} style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }}>🧹 Clear Form</button>
        </div>
          <button type="submit" className="btn primary-btn module-submit-btn">
            💾 {editingRecordId ? "Update Module Data" : "Save Module Data"}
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
    try { await onSubmit({ name: name.trim(), icon, fields: cleanFields, role_access: roleAccess }); }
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
          Admin & Super Admin always have full access regardless of this setting.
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

export default ModuleManager;
