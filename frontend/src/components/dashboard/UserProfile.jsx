import React, { useState, useEffect, useCallback, useMemo } from "react";
import { fetchMyProfile, updateMyProfile, changeMyPassword, deactivateMyAccount } from "../../services/api";
import Portal from "../common/Portal";

/**
 * UserProfile — Premium redesigned profile management page.
 * Props:
 *  showToast  — (msg, type?) => void
 *  onLogout   — () => void
 *  onBack     — () => void
 */
function UserProfile({ showToast, onLogout, onBack }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({});

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [pwForm, setPwForm] = useState({ oldPassword: "", newPassword: "", confirmPassword: "" });
  const [pwSaving, setPwSaving] = useState(false);

  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false);
  const [activeSection, setActiveSection] = useState("personal");
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setTimeout(() => setMounted(true), 50); }, []);

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchMyProfile();
      setProfile(data);
      setForm({
        fullName:       data.name || data.fullName || "",
        instituteName:  data.instituteName || "",
        department:     data.department || "",
        designation:    data.designation || "",
        employeeCode:   data.employeeCode || "",
        profilePicture: data.profilePicture || "",
        mobile:         data.mobile || "",
        dateOfBirth:    data.dob ? new Date(data.dob).toISOString().split('T')[0] : data.dateOfBirth || "",
      });
    } catch (err) {
      showToast("Failed to load profile", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const updated = await updateMyProfile(form);
      setProfile(updated);
      setEditing(false);
      showToast("Profile updated successfully!", "success");
      if (form.fullName) {
        localStorage.setItem("auth_displayName", form.fullName);
        window.dispatchEvent(new Event("auth_changed"));
      }
    } catch (err) {
      showToast(err.response?.data?.error || "Failed to update profile", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setEditing(false);
    setForm({
      fullName: profile.name || profile.fullName || "",
      instituteName: profile.instituteName || "",
      department: profile.department || "",
      designation: profile.designation || "",
      employeeCode: profile.employeeCode || "",
      profilePicture: profile.profilePicture || "",
      mobile: profile.mobile || "",
      dateOfBirth: profile.dob ? new Date(profile.dob).toISOString().split('T')[0] : profile.dateOfBirth || "",
    });
  };

  const handlePasswordChange = async () => {
    if (!pwForm.oldPassword || !pwForm.newPassword || !pwForm.confirmPassword) {
      showToast("Please fill all password fields", "error"); return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      showToast("New passwords do not match", "error"); return;
    }
    if (pwForm.newPassword.length < 6) {
      showToast("Password must be at least 6 characters", "error"); return;
    }
    try {
      setPwSaving(true);
      await changeMyPassword(pwForm.oldPassword, pwForm.newPassword);
      showToast("Password changed successfully!", "success");
      setShowPasswordForm(false);
      setPwForm({ oldPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      showToast(err.response?.data?.error || "Failed to change password", "error");
    } finally {
      setPwSaving(false);
    }
  };

  const handleDeactivate = async () => {
    try {
      await deactivateMyAccount();
      showToast("Account deactivated. You'll be logged out.", "success");
      setTimeout(() => onLogout(), 1500);
    } catch (err) {
      showToast(err.response?.data?.error || "Failed to deactivate", "error");
    }
    setShowDeactivateConfirm(false);
  };

  const handlePhotoUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { showToast("Image must be under 2MB", "error"); return; }
    const reader = new FileReader();
    reader.onload = () => setForm((prev) => ({ ...prev, profilePicture: reader.result }));
    reader.readAsDataURL(file);
  };

  const isFaculty = profile && ["faculty", "admin", "super_admin", "university_admin", "institute_admin"].includes(profile.role);
  const isStudent = profile && profile.role === "student";

  const ROLE_CONFIG = {
    super_admin: { label: "Super Admin", color: "#f87171", gradient: "linear-gradient(135deg,#f87171,#fb923c)", icon: "👑" },
    university_admin: { label: "University Admin", color: "#f472b6", gradient: "linear-gradient(135deg,#f472b6,#db2777)", icon: "🏛️" },
    institute_admin:  { label: "Institute Admin", color: "#c084fc", gradient: "linear-gradient(135deg,#c084fc,#9333ea)", icon: "🏫" },
    admin:       { label: "Administrator", color: "#a5b4fc", gradient: "linear-gradient(135deg,#a5b4fc,#818cf8)", icon: "🛡️" },
    faculty:     { label: "Faculty", color: "#6ee7b7", gradient: "linear-gradient(135deg,#6ee7b7,#34d399)", icon: "🎓" },
    student:     { label: "Student", color: "#fcd34d", gradient: "linear-gradient(135deg,#fcd34d,#fbbf24)", icon: "📚" },
  };

  // Profile completeness calculation
  const completeness = useMemo(() => {
    if (!profile) return 0;
    const fields = [
      profile.name || profile.fullName,
      profile.email,
      profile.mobile,
      profile.instituteName,
      profile.department,
      profile.profilePicture,
      profile.dob || profile.dateOfBirth,
      isFaculty ? profile.designation : profile.enrollmentNumber,
    ];
    const filled = fields.filter(Boolean).length;
    return Math.round((filled / fields.length) * 100);
  }, [profile, isFaculty]);

  if (loading) {
    return (
      <div className="up2-page">
        <div className="up2-skeleton-header">
          <div className="up2-skeleton-btn" />
          <div className="up2-skeleton-title" />
          <div style={{ width: 80 }} />
        </div>
        <div className="up2-layout">
          <div className="up2-skeleton-left" />
          <div className="up2-skeleton-right">
            <div className="up2-skeleton-tab" />
            <div className="up2-skeleton-card" />
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="up2-page up2-error-state">
        <div className="up2-error-icon">⚠️</div>
        <p className="up2-error-text">Could not load profile.</p>
        <button className="up2-btn up2-btn-primary" onClick={loadProfile}>Retry</button>
      </div>
    );
  }

  const roleConf = ROLE_CONFIG[profile.role] || { label: profile.role, color: "#94a3b8", gradient: "linear-gradient(135deg,#94a3b8,#64748b)", icon: "👤" };
  const initial = (profile.displayName || profile.username || "U").charAt(0).toUpperCase();
  const displayPic = editing ? form.profilePicture : profile.profilePicture;

  return (
    <div className={`up2-page ${mounted ? "up2-mounted" : ""}`}>

      {/* ── Page Header ── */}
      <div className="up2-page-header">
        <button className="up2-back-btn" onClick={onBack}>
          <span className="up2-back-icon">←</span> Back
        </button>
        <div className="up2-page-title-wrap">
          <h2 className="up2-page-title">My Profile</h2>
          <span className="up2-page-subtitle">Manage your personal information</span>
        </div>
        <button className="up2-btn up2-btn-primary up2-edit-trigger" onClick={() => setEditing(true)}>
          <span>✏️</span> Edit Profile
        </button>
      </div>

      {/* ── Main Layout ── */}
      <div className="up2-layout">

        {/* ── LEFT: Profile Card ── */}
        <aside className="up2-left">

          {/* Hero Card */}
          <div className="up2-hero-card">
            <div className="up2-hero-banner">
              <div className="up2-hero-banner-orb up2-orb1" />
              <div className="up2-hero-banner-orb up2-orb2" />
            </div>

            <div className="up2-hero-body">
              {/* Avatar */}
              <div className="up2-avatar-ring" style={{ "--role-color": roleConf.color }}>
                <div className="up2-avatar-inner">
                  {displayPic
                    ? <img src={displayPic} alt="avatar" className="up2-avatar-img" />
                    : <span className="up2-avatar-initial">{initial}</span>
                  }
                </div>
                <div className="up2-avatar-glow" style={{ background: roleConf.color }} />
              </div>

              {/* Name & Role */}
              <h3 className="up2-hero-name">{profile.displayName || profile.username}</h3>
              <span className="up2-role-pill" style={{ background: roleConf.gradient }}>
                {roleConf.icon} {roleConf.label}
              </span>
              <p className="up2-hero-username">@{profile.username}</p>
              {profile.email && <p className="up2-hero-email">{profile.email}</p>}

              {/* Profile Completeness */}
              <div className="up2-completeness">
                <div className="up2-completeness-header">
                  <span className="up2-completeness-label">Profile Completeness</span>
                  <span className="up2-completeness-pct" style={{ color: completeness === 100 ? "#6ee7b7" : completeness >= 60 ? "#fcd34d" : "#f87171" }}>
                    {completeness}%
                  </span>
                </div>
                <div className="up2-progress-track">
                  <div
                    className="up2-progress-fill"
                    style={{
                      width: `${completeness}%`,
                      background: completeness === 100 ? "linear-gradient(90deg,#6ee7b7,#34d399)"
                        : completeness >= 60 ? "linear-gradient(90deg,#fcd34d,#f59e0b)"
                        : "linear-gradient(90deg,#f87171,#ef4444)"
                    }}
                  />
                </div>
                {completeness < 100 && (
                  <p className="up2-completeness-hint">Complete your profile to unlock all features</p>
                )}
              </div>

              {/* Quick stats */}
              <div className="up2-stats-row">
                <div className="up2-stat">
                  <span className="up2-stat-icon">🏛️</span>
                  <span className="up2-stat-val">{profile.instituteName || "—"}</span>
                  <span className="up2-stat-label">Institute</span>
                </div>
                <div className="up2-stat-divider" />
                <div className="up2-stat">
                  <span className="up2-stat-icon">📅</span>
                  <span className="up2-stat-val">
                    {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "—"}
                  </span>
                  <span className="up2-stat-label">Joined</span>
                </div>
              </div>
            </div>
          </div>

        </aside>

        {/* ── RIGHT: Tabs + Content ── */}
        <div className="up2-right">

          {/* Tab Bar */}
          <div className="up2-tab-bar">
            {[
              { id: "personal", icon: "👤", label: "Personal Info" },
              { id: "account",  icon: "🔐", label: "Account & Security" },
            ].map(tab => (
              <button
                key={tab.id}
                className={`up2-tab ${activeSection === tab.id ? "up2-tab-active" : ""}`}
                onClick={() => setActiveSection(tab.id)}
              >
                <span className="up2-tab-icon">{tab.icon}</span>
                {tab.label}
                {activeSection === tab.id && <span className="up2-tab-underline" />}
              </button>
            ))}
          </div>

          {/* ── Personal Info ── */}
          {activeSection === "personal" && (
            <div className="up2-section-card up2-slide-in">
              <div className="up2-section-header">
                <div>
                  <h4 className="up2-section-title">Personal Information</h4>
                  <p className="up2-section-subtitle">Your personal details and profile data</p>
                </div>
              </div>

              <div className="up2-fields-grid">
                <InfoField icon="👤" label="Full Name" value={profile.name || profile.fullName} />
                <InfoField icon="🔑" label="Username" value={`@${profile.username}`} />
                <InfoField icon="📧" label="Email Address" value={profile.email} />
                <InfoField icon="📱" label="Mobile Number" value={profile.mobile} />
                <InfoField icon="🏛️" label="Institute" value={profile.instituteName} />
                <InfoField icon="🏢" label="Department" value={profile.department} />
                {isFaculty && <InfoField icon="💼" label="Designation" value={profile.designation} />}
                {isFaculty && <InfoField icon="🪪" label="Employee Code" value={profile.employeeCode} />}
                {isStudent && <InfoField icon="🎫" label="Enrollment Number" value={profile.enrollmentNumber} readOnly />}
                <InfoField icon="🎂" label="Date of Birth"
                  value={profile.dob ? new Date(profile.dob).toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" }) : profile.dateOfBirth}
                />
                <InfoField icon="📅" label="Member Since"
                  value={profile.createdAt ? new Date(profile.createdAt).toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" }) : null}
                />
              </div>
            </div>
          )}

          {/* ── Account & Security ── */}
          {activeSection === "account" && (
            <div className="up2-section-card up2-slide-in">
              <div className="up2-section-header">
                <div>
                  <h4 className="up2-section-title">Account & Security</h4>
                  <p className="up2-section-subtitle">Manage your password and account settings</p>
                </div>
              </div>

              {/* Change Password */}
              <div className="up2-account-block">
                <div className="up2-account-row">
                  <div className="up2-account-icon-wrap" style={{ background: "rgba(99,102,241,0.15)" }}>
                    🔒
                  </div>
                  <div className="up2-account-info">
                    <h5 className="up2-account-label">Password</h5>
                    <p className="up2-account-desc">Change your login password securely</p>
                  </div>
                  <button className="up2-btn up2-btn-secondary" onClick={() => setShowPasswordForm(v => !v)}>
                    {showPasswordForm ? "Cancel" : "Change"}
                  </button>
                </div>

                {showPasswordForm && (
                  <div className="up2-pw-form up2-slide-in">
                    <div className="up2-pw-grid">
                      <PasswordField label="Current Password" value={pwForm.oldPassword}
                        onChange={v => setPwForm(p => ({ ...p, oldPassword: v }))} placeholder="Enter current password" />
                      <PasswordField label="New Password" value={pwForm.newPassword}
                        onChange={v => setPwForm(p => ({ ...p, newPassword: v }))} placeholder="Min 6 characters" />
                      <PasswordField label="Confirm Password" value={pwForm.confirmPassword}
                        onChange={v => setPwForm(p => ({ ...p, confirmPassword: v }))} placeholder="Confirm new password" />
                    </div>
                    <button className="up2-btn up2-btn-primary up2-pw-save" onClick={handlePasswordChange} disabled={pwSaving}>
                      {pwSaving ? <><span className="up2-spinner" /> Updating…</> : "🔐 Update Password"}
                    </button>
                  </div>
                )}
              </div>

              {/* Logout */}
              <div className="up2-account-block">
                <div className="up2-account-row">
                  <div className="up2-account-icon-wrap" style={{ background: "rgba(100,116,139,0.15)" }}>
                    🚪
                  </div>
                  <div className="up2-account-info">
                    <h5 className="up2-account-label">Session</h5>
                    <p className="up2-account-desc">Sign out of your current session</p>
                  </div>
                  <button className="up2-btn up2-btn-secondary" onClick={onLogout}>Logout</button>
                </div>
              </div>

              {/* Danger Zone */}
              {profile.role !== "super_admin" && (
                <div className="up2-account-block up2-danger-block">
                  <div className="up2-account-row">
                    <div className="up2-account-icon-wrap" style={{ background: "rgba(239,68,68,0.15)" }}>
                      ⚠️
                    </div>
                    <div className="up2-account-info">
                      <h5 className="up2-account-label up2-danger-label">Danger Zone</h5>
                      <p className="up2-account-desc">Deactivate your account and lose access</p>
                    </div>
                    <button className="up2-btn up2-btn-danger" onClick={() => setShowDeactivateConfirm(true)}>
                      Deactivate
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Edit Profile Modal ── */}
      {editing && (
        <Portal>
        <div className="up2-modal-overlay" onClick={handleCancelEdit}>
          <div className="up2-modal up2-edit-modal" onClick={e => e.stopPropagation()}>
            <div className="up2-modal-header">
              <div>
                <h3 className="up2-modal-title">Edit Profile</h3>
                <p className="up2-modal-subtitle">Update your personal information</p>
              </div>
              <button className="up2-modal-close" onClick={handleCancelEdit}>✕</button>
            </div>

            <div className="up2-modal-body">
              {/* Avatar Upload */}
              <div className="up2-modal-avatar-row">
                <div className="up2-modal-avatar">
                  {form.profilePicture
                    ? <img src={form.profilePicture} alt="avatar" className="up2-avatar-img" />
                    : <span className="up2-avatar-initial">{initial}</span>
                  }
                  <label className="up2-modal-avatar-overlay" title="Change Photo">
                    📷
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} hidden />
                  </label>
                </div>
                <div>
                  <p className="up2-modal-avatar-hint">Click the avatar to upload a photo</p>
                  {form.profilePicture && (
                    <button className="up2-remove-photo" onClick={() => setForm(p => ({ ...p, profilePicture: "" }))}>
                      Remove Photo
                    </button>
                  )}
                </div>
              </div>

              {/* Form Fields */}
              <div className="up2-modal-grid">
                <EditField label="Full Name" icon="👤" value={form.fullName}
                  onChange={v => setForm(p => ({ ...p, fullName: v }))} placeholder="Enter full name" />
                <EditField label="Mobile Number" icon="📱" value={form.mobile}
                  onChange={v => setForm(p => ({ ...p, mobile: v }))} placeholder="Enter mobile number" />
                <div className="up2-edit-field">
                  <label className="up2-edit-label"><span>🏛️</span> Institute</label>
                  <select className="up2-edit-input" value={form.instituteName}
                    onChange={e => setForm(p => ({ ...p, instituteName: e.target.value }))}>
                    <option value="">Select Institute</option>
                    <option value="UVPCE">UVPCE</option>
                    <option value="BSPP">BSPP</option>
                    <option value="VMPatel">VMPatel</option>
                  </select>
                </div>
                <EditField label="Department" icon="🏢" value={form.department}
                  onChange={v => setForm(p => ({ ...p, department: v }))} placeholder="Enter department" />
                {isFaculty && (
                  <EditField label="Designation" icon="💼" value={form.designation}
                    onChange={v => setForm(p => ({ ...p, designation: v }))} placeholder="e.g. Assistant Professor" />
                )}
                {isFaculty && (
                  <EditField label="Employee Code" icon="🪪" value={form.employeeCode}
                    onChange={v => setForm(p => ({ ...p, employeeCode: v }))} placeholder="Enter employee code" />
                )}
                <div className="up2-edit-field">
                  <label className="up2-edit-label"><span>🎂</span> Date of Birth</label>
                  <input type="date" className="up2-edit-input" value={form.dateOfBirth}
                    onChange={e => setForm(p => ({ ...p, dateOfBirth: e.target.value }))} />
                </div>
              </div>
            </div>

            <div className="up2-modal-footer">
              <button className="up2-btn up2-btn-ghost" onClick={handleCancelEdit}>Cancel</button>
              <button className="up2-btn up2-btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? <><span className="up2-spinner" /> Saving…</> : "💾 Save Changes"}
              </button>
            </div>
          </div>
        </div>
        </Portal>
      )}

      {/* ── Deactivate Confirm Modal ── */}
      {showDeactivateConfirm && (
        <Portal>
        <div className="up2-modal-overlay" onClick={() => setShowDeactivateConfirm(false)}>
          <div className="up2-modal up2-confirm-modal" onClick={e => e.stopPropagation()}>
            <div className="up2-confirm-icon">⚠️</div>
            <h3 className="up2-modal-title">Deactivate Account?</h3>
            <p className="up2-modal-desc">
              Are you sure? You will be logged out and won't be able to sign in until an administrator re-activates your account.
            </p>
            <div className="up2-confirm-actions">
              <button className="up2-btn up2-btn-ghost" onClick={() => setShowDeactivateConfirm(false)}>Cancel</button>
              <button className="up2-btn up2-btn-danger" onClick={handleDeactivate}>Yes, Deactivate</button>
            </div>
          </div>
        </div>
        </Portal>
      )}
    </div>
  );
}

/* ── Helper Components ── */
function InfoField({ icon, label, value }) {
  const isEmpty = !value || value === "—";
  return (
    <div className={`up2-info-field ${isEmpty ? "up2-info-field-empty" : ""}`}>
      <div className="up2-info-icon">{icon}</div>
      <div className="up2-info-content">
        <span className="up2-info-label">{label}</span>
        <span className={`up2-info-value ${isEmpty ? "up2-info-missing" : ""}`}>
          {isEmpty ? "Not Provided" : value}
        </span>
      </div>
      {isEmpty && <span className="up2-missing-dot" title="Missing" />}
    </div>
  );
}

function EditField({ label, icon, value, onChange, placeholder }) {
  return (
    <div className="up2-edit-field">
      <label className="up2-edit-label"><span>{icon}</span> {label}</label>
      <input className="up2-edit-input" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

function PasswordField({ label, value, onChange, placeholder }) {
  const [show, setShow] = useState(false);
  return (
    <div className="up2-edit-field">
      <label className="up2-edit-label">🔑 {label}</label>
      <div className="up2-pw-input-wrap">
        <input
          className="up2-edit-input up2-pw-input"
          type={show ? "text" : "password"}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
        />
        <button type="button" className="up2-pw-toggle" onClick={() => setShow(s => !s)}>
          {show ? "🙈" : "👁️"}
        </button>
      </div>
    </div>
  );
}

export default UserProfile;
