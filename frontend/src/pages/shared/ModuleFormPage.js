import React, { useState, useEffect, useCallback } from "react";
import axios from "axios";
import "./ModuleFormPage.css"; // Keep specific CSS alongside if needed, or put in App.css

const API_BASE_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

const DEFAULT_MODULES = [
  // 21 default modules (abbreviated definition for the component logic, 
  // we'll actually import ACTIVITY_TYPES from App if possible, or duplicate carefully.
  // We'll pass ACTIVITY_TYPES as a prop from App.js to avoid circular deps if needed).
];

export default function ModuleFormPage({ defaultModules }) {
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  
  const [currentUser, setCurrentUser] = useState(null);

  // Form states
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [currentModule, setCurrentModule] = useState(null);
  const [formData, setFormData] = useState({});

  // Session Cart
  const [sessionCart, setSessionCart] = useState([]);
  const [fileName, setFileName] = useState("");

  // Create/Edit Module states (Super Admin)
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [manageMode, setManageMode] = useState("create"); // 'create' | 'edit'
  const [manageModuleData, setManageModuleData] = useState({
    title: "", icon: "📄", fields: [{ name: "", label: "", type: "text" }]
  });

  useEffect(() => {
    const user = JSON.parse(localStorage.getItem("authUser") || "null");
    setCurrentUser(user);
    fetchModules();
  }, []);

  const fetchModules = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE_URL}/api/modules`);
      const customModules = res.data.map(m => ({ ...m, isCustom: true }));
      setModules([...defaultModules, ...customModules]);
    } catch (err) {
      console.error("Failed to fetch custom modules", err);
      // Fallback to only defaults if network fails
      setModules([...defaultModules]);
    } finally {
      setLoading(false);
    }
  };

  const isSuperAdmin = currentUser?.role === "super_admin";

  // ---- Form Filling Logic ----
  const handleOpenForm = (mod) => {
    setCurrentModule(mod);
    setFormData({});
    setIsFormModalOpen(true);
  };

  const handleFieldChange = (name, value) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handeSubmitTemporary = (e) => {
    e.preventDefault();
    if (!currentModule) return;
    
    // In actual implementation we might need to match the ordered values expected by excel bulk insert
    // But since order is guaranteed in the module field list, we can extract them in order.
    const valuesArray = currentModule.fields.map(f => formData[f.name] || "");
    
    setSessionCart(prev => [
      ...prev, 
      { 
        section: currentModule.sheetSection || currentModule.title,
        moduleName: currentModule.title,
        rows: [valuesArray] 
      }
    ]);
    setIsFormModalOpen(false);
  };

  const removeFromCart = (index) => {
    setSessionCart(prev => prev.filter((_, i) => i !== index));
  };

  const submitFinalData = async () => {
    if (!fileName.trim()) return alert("Please specify a File Name");
    if (!sessionCart.length) return alert("Please fill at least one module");

    try {
      // Group rows by section
      const groupedData = [];
      sessionCart.forEach(cartItem => {
        let existing = groupedData.find(g => g.section === cartItem.section);
        if (existing) {
          existing.rows.push(cartItem.rows[0]);
        } else {
          groupedData.push({ section: cartItem.section, rows: [cartItem.rows[0]] });
        }
      });

      await axios.post(`${API_BASE_URL}/activity/bulk`, {
        fileName,
        parsedData: groupedData
      });

      alert("Data successfully saved!");
      setSessionCart([]);
      setFileName("");
    } catch (err) {
      console.error("Bulk submission failed", err);
      alert("Submission failed. Try again.");
    }
  };

  // ---- Manage Module Logic (Super Admin) ----
  const openCreateModal = () => {
    setManageMode("create");
    setManageModuleData({ title: "", icon: "📄", fields: [{ name: "", label: "", type: "text" }] });
    setIsManageModalOpen(true);
  };

  const openEditModal = (mod, e) => {
    e.stopPropagation();
    if (!mod.isCustom) return;
    setManageMode("edit");
    setManageModuleData(mod);
    setIsManageModalOpen(true);
  };

  const handleDeleteModule = async (mod, e) => {
    e.stopPropagation();
    if (window.confirm(`Delete module ${mod.title}?`)) {
      try {
        await axios.delete(`${API_BASE_URL}/api/modules/${mod._id}`);
        fetchModules();
      } catch (err) {
        alert("Delete failed");
      }
    }
  };

  const handleAddField = () => {
    setManageModuleData(prev => ({
      ...prev,
      fields: [...prev.fields, { name: "", label: "", type: "text" }]
    }));
  };

  const handleRemoveField = (index) => {
    setManageModuleData(prev => ({
      ...prev,
      fields: prev.fields.filter((_, i) => i !== index)
    }));
  };

  const handleManageFieldChange = (index, attr, value) => {
    setManageModuleData(prev => {
      const newFields = [...prev.fields];
      newFields[index][attr] = value;
      // Auto-generate name from label if name is empty
      if (attr === 'label' && !newFields[index].name) {
          newFields[index].name = value.toLowerCase().replace(/[^a-z0-9]/g, '');
      }
      return { ...prev, fields: newFields };
    });
  };

  const submitManageModule = async (e) => {
    e.preventDefault();
    try {
      if (manageMode === "create") {
        await axios.post(`${API_BASE_URL}/api/modules`, manageModuleData);
      } else {
        await axios.put(`${API_BASE_URL}/api/modules/${manageModuleData._id}`, manageModuleData);
      }
      setIsManageModalOpen(false);
      fetchModules();
    } catch (err) {
      console.error("Module save failed", err);
      alert(err.response?.data?.error || "Failed to save module");
    }
  };


  return (
    <div className="module-form-page animate-fade-in">
      <div className="dashboard-intro">
        <h2>Data Entry Modules</h2>
        <p>Select a module to add records to your session, then submit all at once.</p>
      </div>

      {isSuperAdmin && (
        <div className="admin-controls">
          <button className="btn primary-btn" onClick={openCreateModal}>
            + Create Custom Module
          </button>
        </div>
      )}

      {loading ? (
        <div className="dashboard-loading"><span className="spinner" /></div>
      ) : (
        <div className="module-grid">
          {modules.map((mod, i) => (
            <div key={mod._id || mod.id || i} className="module-card animate-slide-up" style={{ animationDelay: `${i * 0.05}s`}} onClick={() => handleOpenForm(mod)}>
              <div className="module-card-icon">{mod.icon || "📁"}</div>
              <div className="module-card-content">
                <h3>{mod.title}</h3>
                <p>{mod.fields?.length || 0} fields</p>
              </div>
              {isSuperAdmin && mod.isCustom && (
                <div className="module-card-actions">
                  <button onClick={(e) => openEditModal(mod, e)}>✏️</button>
                  <button onClick={(e) => handleDeleteModule(mod, e)} className="text-red">🗑️</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* --- Session Cart Section --- */}
      {sessionCart.length > 0 && (
        <div className="session-cart animate-fade-in">
          <h3>Current Session Cart ({sessionCart.length} items)</h3>
          <div className="cart-items">
            {sessionCart.map((item, i) => (
              <div key={i} className="cart-item">
                <span className="cart-item-title">{item.moduleName}</span>
                <span className="cart-item-badge">1 Record</span>
                <button className="remove-btn" onClick={() => removeFromCart(i)}>✕</button>
              </div>
            ))}
          </div>
          <div className="cart-footer form-group">
            <label>Final Output File Name (without extension)</label>
            <input type="text" value={fileName} onChange={e => setFileName(e.target.value)} placeholder="e.g. My_Annual_Report_2026" />
            <button className="btn primary-btn submit-cart-btn" onClick={submitFinalData}>
              Submit All Data
            </button>
          </div>
        </div>
      )}

      {/* --- Fill Form Modal --- */}
      {isFormModalOpen && currentModule && (
        <div className="modal-overlay" onClick={() => setIsFormModalOpen(false)}>
          <div className="modal-content dynamic-form-modal animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{currentModule.icon} {currentModule.title}</h3>
              <button className="close-btn" onClick={() => setIsFormModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={handeSubmitTemporary} className="dynamic-form">
              <div className="form-grid">
                {currentModule.fields.map((field, i) => (
                  <div key={i} className="form-group">
                    <label>{field.label} {field.required && <span className="text-red">*</span>}</label>
                    {field.type === "select" ? (
                      <select required={field.required} value={formData[field.name] || ""} onChange={e => handleFieldChange(field.name, e.target.value)}>
                        <option value="">Select option...</option>
                        {(field.options || []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                      </select>
                    ) : field.type === "textarea" ? (
                      <textarea required={field.required} value={formData[field.name] || ""} onChange={e => handleFieldChange(field.name, e.target.value)} />
                    ) : (
                      <input type={field.type || "text"} required={field.required} value={formData[field.name] || ""} onChange={e => handleFieldChange(field.name, e.target.value)} />
                    )}
                  </div>
                ))}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn secondary-btn" onClick={() => setIsFormModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn primary-btn">Add to Session</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- Create/Edit Module Modal (Super Admin) --- */}
      {isManageModalOpen && isSuperAdmin && (
        <div className="modal-overlay" onClick={() => setIsManageModalOpen(false)}>
          <div className="modal-content manage-module-modal animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{manageMode === "create" ? "Create Custom Module" : "Edit Module"}</h3>
              <button className="close-btn" onClick={() => setIsManageModalOpen(false)}>✕</button>
            </div>
            <form onSubmit={submitManageModule} className="dynamic-form">
              <div className="form-group">
                <label>Module Title</label>
                <input required type="text" value={manageModuleData.title} onChange={e => setManageModuleData(prev => ({...prev, title: e.target.value}))} placeholder="e.g. Workshop Details"/>
              </div>
              <div className="form-group">
                <label>Module Icon (Emoji)</label>
                <input type="text" value={manageModuleData.icon} onChange={e => setManageModuleData(prev => ({...prev, icon: e.target.value}))} />
              </div>

              <div className="fields-builder">
                <h4>Dynamic Fields</h4>
                {manageModuleData.fields.map((f, i) => (
                  <div key={i} className="field-row animate-fade-in">
                    <div className="form-group">
                      <input placeholder="Field Label (e.g. Faculty Name)" required value={f.label} onChange={e => handleManageFieldChange(i, 'label', e.target.value)} />
                    </div>
                    <div className="form-group">
                      <select value={f.type} onChange={e => handleManageFieldChange(i, 'type', e.target.value)}>
                        <option value="text">Text / Short Answer</option>
                        <option value="textarea">Textarea / Long Answer</option>
                        <option value="number">Number</option>
                        <option value="date">Date</option>
                        <option value="url">URL Link</option>
                      </select>
                    </div>
                    {manageModuleData.fields.length > 1 && (
                      <button type="button" className="remove-field-btn" onClick={() => handleRemoveField(i)}>✕</button>
                    )}
                  </div>
                ))}
                <button type="button" className="btn outline-btn add-field-btn" onClick={handleAddField}>
                  + Add Another Field
                </button>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn secondary-btn" onClick={() => setIsManageModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn primary-btn">Save Module</button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
