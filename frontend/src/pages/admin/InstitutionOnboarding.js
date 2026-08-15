/**
 * pages/admin/InstitutionOnboarding.js — Multi-step institution onboarding wizard.
 *
 * Steps:
 *  1. Basic Information (name, branding, region)
 *  2. Academic Structure (departments, programs, calendar)
 *  3. Accreditation Frameworks (select from catalog)
 *  4. Document & Naming Standards
 *  5. Operational Policies
 *  6. Review & Activate
 *
 * Phase 11: Institutional Onboarding
 */

import React, { useState, useEffect, useCallback } from "react";
import "./InstitutionOnboarding.css";

const API_URL = process.env.REACT_APP_API_URL || process.env.REACT_APP_BACKEND_URL || "";

function authHeaders() {
  const token = localStorage.getItem("auth_token");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

// ── Step components ────────────────────────────────────────────────────────

function StepBasicInfo({ data, onChange }) {
  return (
    <div className="onboarding-step-content">
      <h3>Basic Institution Information</h3>
      <p className="step-description">Set up the core identity of your institution.</p>

      <div className="form-grid">
        <label>
          Institution ID <span className="required">*</span>
          <input
            type="text"
            value={data.institutionId || ""}
            onChange={e => onChange("institutionId", e.target.value.toLowerCase().replace(/\s+/g, "-"))}
            placeholder="e.g. iit-bombay"
            pattern="[a-z0-9-]+"
          />
          <small>Unique identifier — lowercase, hyphens only. Cannot be changed after activation.</small>
        </label>

        <label>
          Display Name <span className="required">*</span>
          <input
            type="text"
            value={data.displayName || ""}
            onChange={e => onChange("displayName", e.target.value)}
            placeholder="e.g. Indian Institute of Technology Bombay"
          />
        </label>

        <label>
          Short Name
          <input
            type="text"
            value={data.shortName || ""}
            onChange={e => onChange("shortName", e.target.value)}
            placeholder="e.g. IIT-B"
          />
        </label>

        <label>
          Website URL
          <input
            type="url"
            value={data.websiteUrl || ""}
            onChange={e => onChange("websiteUrl", e.target.value)}
            placeholder="https://www.iitb.ac.in"
          />
        </label>

        <label>
          Country
          <select value={data.country || "India"} onChange={e => onChange("country", e.target.value)}>
            <option>India</option>
            <option>United States</option>
            <option>United Kingdom</option>
            <option>Australia</option>
            <option>Malaysia</option>
            <option>Other</option>
          </select>
        </label>

        <label>
          Timezone
          <select value={data.timezone || "Asia/Kolkata"} onChange={e => onChange("timezone", e.target.value)}>
            <option value="Asia/Kolkata">IST (Asia/Kolkata)</option>
            <option value="America/New_York">EST (America/New_York)</option>
            <option value="America/Los_Angeles">PST (America/Los_Angeles)</option>
            <option value="Europe/London">GMT (Europe/London)</option>
            <option value="Australia/Sydney">AEST (Australia/Sydney)</option>
          </select>
        </label>

        <div className="color-row">
          <label>
            Primary Color
            <div className="color-input-wrap">
              <input type="color" value={data.primaryColor || "#2563eb"} onChange={e => onChange("primaryColor", e.target.value)} />
              <span>{data.primaryColor || "#2563eb"}</span>
            </div>
          </label>
          <label>
            Secondary Color
            <div className="color-input-wrap">
              <input type="color" value={data.secondaryColor || "#1e40af"} onChange={e => onChange("secondaryColor", e.target.value)} />
              <span>{data.secondaryColor || "#1e40af"}</span>
            </div>
          </label>
        </div>
      </div>
    </div>
  );
}

function StepAcademicStructure({ data, onChange }) {
  const [newDept, setNewDept] = useState({ id: "", name: "", code: "" });

  function addDept() {
    if (!newDept.id || !newDept.name) return;
    const existing = data.departments || [];
    onChange("departments", [...existing, { ...newDept }]);
    setNewDept({ id: "", name: "", code: "" });
  }

  function removeDept(id) {
    onChange("departments", (data.departments || []).filter(d => d.id !== id));
  }

  const programOptions = ["UG", "PG", "PhD", "Diploma", "Certificate", "MBA"];

  return (
    <div className="onboarding-step-content">
      <h3>Academic Structure</h3>
      <p className="step-description">Define departments, programs, and academic calendar.</p>

      <section className="subsection">
        <h4>Departments</h4>
        <div className="dept-list">
          {(data.departments || []).map(d => (
            <div key={d.id} className="dept-chip">
              <span>{d.name}</span>
              {d.code && <code>{d.code}</code>}
              <button onClick={() => removeDept(d.id)} className="remove-btn">×</button>
            </div>
          ))}
        </div>
        <div className="add-dept-row">
          <input value={newDept.id}   onChange={e => setNewDept(p => ({...p, id: e.target.value.toLowerCase().replace(/\s+/g,"-")}))} placeholder="dept-id" />
          <input value={newDept.name} onChange={e => setNewDept(p => ({...p, name: e.target.value}))} placeholder="Department Name" />
          <input value={newDept.code} onChange={e => setNewDept(p => ({...p, code: e.target.value}))} placeholder="Code (opt)" />
          <button onClick={addDept} className="add-btn">+ Add</button>
        </div>
      </section>

      <section className="subsection">
        <h4>Program Types</h4>
        <div className="checkbox-group">
          {programOptions.map(opt => (
            <label key={opt} className="checkbox-label">
              <input
                type="checkbox"
                checked={(data.programTypes || []).includes(opt)}
                onChange={e => {
                  const curr = data.programTypes || [];
                  onChange("programTypes", e.target.checked ? [...curr, opt] : curr.filter(p => p !== opt));
                }}
              />
              {opt}
            </label>
          ))}
        </div>
      </section>

      <section className="subsection">
        <h4>Academic Calendar</h4>
        <div className="form-grid">
          <label>
            Year Type
            <select value={(data.academicCalendar || {}).yearType || "semester"} onChange={e => onChange("academicCalendar", {...(data.academicCalendar||{}), yearType: e.target.value})}>
              <option value="semester">Semester</option>
              <option value="trimester">Trimester</option>
              <option value="annual">Annual</option>
            </select>
          </label>
          <label>
            Current Academic Year
            <input type="text" value={(data.academicCalendar || {}).currentYear || ""} onChange={e => onChange("academicCalendar", {...(data.academicCalendar||{}), currentYear: e.target.value})} placeholder="e.g. 2025-26" />
          </label>
        </div>
      </section>
    </div>
  );
}

function StepAccreditation({ data, onChange, frameworks }) {
  function toggleFramework(fw) {
    const current = data.accreditationFrameworks || [];
    const exists  = current.find(f => f.id === fw.id);
    if (exists) {
      onChange("accreditationFrameworks", current.filter(f => f.id !== fw.id));
    } else {
      onChange("accreditationFrameworks", [...current, { id: fw.id, name: fw.name, region: fw.region, active: true }]);
    }
  }

  const selectedIds = new Set((data.accreditationFrameworks || []).map(f => f.id));
  const byRegion    = frameworks.reduce((acc, f) => { (acc[f.region] = acc[f.region] || []).push(f); return acc; }, {});

  return (
    <div className="onboarding-step-content">
      <h3>Accreditation Frameworks</h3>
      <p className="step-description">Select the accreditation bodies applicable to your institution. You can configure multiple frameworks.</p>

      {Object.entries(byRegion).map(([region, fws]) => (
        <section key={region} className="subsection">
          <h4>{region}</h4>
          <div className="framework-grid">
            {fws.map(fw => (
              <div
                key={fw.id}
                className={`framework-card ${selectedIds.has(fw.id) ? "selected" : ""}`}
                onClick={() => toggleFramework(fw)}
              >
                <div className="fw-badge">{fw.shortName}</div>
                <div className="fw-name">{fw.name}</div>
                <div className="fw-cycle">📅 {fw.reportingCycles}</div>
                {selectedIds.has(fw.id) && <div className="fw-check">✓ Selected</div>}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function StepDocumentStandards({ data, onChange }) {
  return (
    <div className="onboarding-step-content">
      <h3>Document & Naming Standards</h3>
      <p className="step-description">Configure document categories and naming conventions.</p>

      <section className="subsection">
        <h4>Naming Conventions</h4>
        <div className="form-grid">
          <label>
            Module Pattern
            <input type="text" value={(data.namingConventions || {}).modulePattern || "{dept}-{type}-{year}"} onChange={e => onChange("namingConventions", {...(data.namingConventions||{}), modulePattern: e.target.value})} />
            <small>Use: {"{dept}"}, {"{type}"}, {"{year}"}, {"{seq}"}</small>
          </label>
          <label>
            Record Pattern
            <input type="text" value={(data.namingConventions || {}).recordPattern || "{dept}-{year}-{seq}"} onChange={e => onChange("namingConventions", {...(data.namingConventions||{}), recordPattern: e.target.value})} />
          </label>
        </div>
      </section>

      <section className="subsection">
        <h4>Operational Policies</h4>
        <div className="form-grid">
          <label>
            Max File Size (MB)
            <input type="number" value={(data.policies || {}).maxFileSizeMb || 20} min={1} max={100} onChange={e => onChange("policies", {...(data.policies||{}), maxFileSizeMb: parseInt(e.target.value, 10)})} />
          </label>
          <label>
            Document Retention (days)
            <input type="number" value={(data.policies || {}).documentRetentionDays || 1825} min={90} onChange={e => onChange("policies", {...(data.policies||{}), documentRetentionDays: parseInt(e.target.value, 10)})} />
            <small>1825 days = 5 years</small>
          </label>
        </div>
      </section>
    </div>
  );
}

function StepReviewActivate({ data, onActivate, saving, activationResult }) {
  return (
    <div className="onboarding-step-content review-step">
      <h3>Review & Activate</h3>
      <p className="step-description">Review your configuration before activating the institution.</p>

      <div className="review-grid">
        <div className="review-section">
          <h4>Basic Information</h4>
          <dl>
            <dt>Institution ID</dt><dd>{data.institutionId || "—"}</dd>
            <dt>Display Name</dt><dd>{data.displayName || "—"}</dd>
            <dt>Country</dt><dd>{data.country || "—"}</dd>
            <dt>Timezone</dt><dd>{data.timezone || "—"}</dd>
          </dl>
        </div>

        <div className="review-section">
          <h4>Academic Structure</h4>
          <dl>
            <dt>Departments</dt><dd>{(data.departments || []).length} configured</dd>
            <dt>Program Types</dt><dd>{(data.programTypes || []).join(", ") || "—"}</dd>
            <dt>Year Type</dt><dd>{(data.academicCalendar || {}).yearType || "—"}</dd>
          </dl>
        </div>

        <div className="review-section">
          <h4>Accreditation</h4>
          <dl>
            <dt>Frameworks</dt>
            <dd>{(data.accreditationFrameworks || []).map(f => f.name).join(", ") || "None selected"}</dd>
          </dl>
        </div>
      </div>

      {activationResult && (
        <div className={`activation-result ${activationResult.success ? "success" : "error"}`}>
          {activationResult.success
            ? "✅ Institution activated successfully! Users can now be onboarded."
            : `❌ Activation failed: ${activationResult.error}`}
        </div>
      )}

      <button
        className="activate-btn"
        onClick={onActivate}
        disabled={saving || activationResult?.success}
      >
        {saving ? "Activating…" : activationResult?.success ? "✅ Activated" : "🚀 Activate Institution"}
      </button>
    </div>
  );
}

// ── Main Wizard Component ──────────────────────────────────────────────────
const STEPS = [
  "Basic Info",
  "Academic Structure",
  "Accreditation",
  "Doc Standards",
  "Review & Activate",
];

export default function InstitutionOnboarding() {
  const [currentStep, setCurrentStep]     = useState(0);
  const [formData, setFormData]           = useState({});
  const [frameworks, setFrameworks]       = useState([]);
  const [saving, setSaving]               = useState(false);
  const [institutionId, setInstitutionId] = useState(null);
  const [activationResult, setActivationResult] = useState(null);
  const [error, setError]                 = useState(null);

  useEffect(() => {
    fetch(`${API_URL}/api/onboarding/frameworks`, { headers: authHeaders() })
      .then(r => r.json())
      .then(d => setFrameworks(d.data || []))
      .catch(() => {});
  }, []);

  const handleChange = useCallback((field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  }, []);

  async function saveProgress() {
    setSaving(true);
    setError(null);
    try {
      if (!institutionId) {
        // Create institution on first save
        const res  = await fetch(`${API_URL}/api/onboarding/institutions`, {
          method:  "POST",
          headers: authHeaders(),
          body:    JSON.stringify(formData),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to create institution");
        setInstitutionId(data.data.institutionId);
      } else {
        // Update
        const res  = await fetch(`${API_URL}/api/onboarding/institutions/${institutionId}`, {
          method:  "PATCH",
          headers: authHeaders(),
          body:    JSON.stringify({ ...formData, onboardingStep: currentStep + 1, onboardingCompletedSteps: Array.from({length: currentStep + 1}, (_, i) => i + 1) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to save");
      }
      setCurrentStep(s => s + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleActivate() {
    if (!institutionId) return;
    setSaving(true);
    try {
      const res  = await fetch(`${API_URL}/api/onboarding/institutions/${institutionId}/activate`, {
        method:  "POST",
        headers: authHeaders(),
      });
      const data = await res.json();
      setActivationResult(data.success ? { success: true } : { success: false, error: data.error });
    } catch (err) {
      setActivationResult({ success: false, error: err.message });
    } finally {
      setSaving(false);
    }
  }

  const isLastStep = currentStep === STEPS.length - 1;

  return (
    <div className="onboarding-wizard">
      <div className="wizard-header">
        <h1>Institution Onboarding</h1>
        <p>Configure your institution for EduNexus in {STEPS.length} steps</p>
      </div>

      <div className="wizard-steps">
        {STEPS.map((label, i) => (
          <div key={i} className={`wizard-step-indicator ${i === currentStep ? "active" : i < currentStep ? "completed" : ""}`}>
            <div className="step-circle">{i < currentStep ? "✓" : i + 1}</div>
            <span>{label}</span>
          </div>
        ))}
      </div>

      <div className="wizard-body">
        {currentStep === 0 && <StepBasicInfo          data={formData} onChange={handleChange} />}
        {currentStep === 1 && <StepAcademicStructure  data={formData} onChange={handleChange} />}
        {currentStep === 2 && <StepAccreditation      data={formData} onChange={handleChange} frameworks={frameworks} />}
        {currentStep === 3 && <StepDocumentStandards  data={formData} onChange={handleChange} />}
        {currentStep === 4 && <StepReviewActivate     data={formData} onActivate={handleActivate} saving={saving} activationResult={activationResult} />}
      </div>

      {error && <div className="wizard-error">⚠️ {error}</div>}

      <div className="wizard-footer">
        {currentStep > 0 && !activationResult?.success && (
          <button className="btn-secondary" onClick={() => setCurrentStep(s => s - 1)}>← Back</button>
        )}
        {!isLastStep && (
          <button className="btn-primary" onClick={saveProgress} disabled={saving}>
            {saving ? "Saving…" : "Save & Continue →"}
          </button>
        )}
      </div>
    </div>
  );
}
