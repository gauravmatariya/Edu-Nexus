import React, { useState, useEffect, useCallback } from "react";
import { fetchMyProfile, updateMyProfile, changeMyPassword, deactivateMyAccount } from "../../lib/api";

/**
 * UserProfile — full-featured profile management page.
 *
 * Props:
 *  showToast  — (msg, type?) => void
 *  onLogout   — () => void
 *  onBack     — () => void — navigate back to dashboard
 */
function UserProfile({ showToast, onLogout, onBack }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({});

  // Password form
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [pwForm, setPwForm] = useState({ oldPassword: "", newPassword: "", confirmPassword: "" });
  const [pwSaving, setPwSaving] = useState(false);

  // Deactivation
  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false);

  // Active section for animation
  const [activeSection, setActiveSection] = useState("personal");

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchMyProfile();
      setProfile(data);
      setForm({
        fullName:       data.fullName || "",
        institute:      data.institute || "",
        department:     data.department || "",
        designation:    data.designation || "",
        employeeCode:   data.employeeCode || "",
        profilePicture: data.profilePicture || "",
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
      // Sync display name in localStorage for navbar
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

  const handlePasswordChange = async () => {
    if (!pwForm.oldPassword || !pwForm.newPassword || !pwForm.confirmPassword) {
      showToast("Please fill all password fields", "error");
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      showToast("New passwords do not match", "error");
      return;
    }
    if (pwForm.newPassword.length < 6) {
      showToast("Password must be at least 6 characters", "error");
      return;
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
    if (file.size > 2 * 1024 * 1024) {
      showToast("Image must be under 2MB", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, profilePicture: reader.result }));
    };
    reader.readAsDataURL(file);
  };

  const isFaculty = profile && ["faculty", "admin", "super_admin"].includes(profile.role);
  const isStudent = profile && profile.role === "student";

  const ROLE_COLORS = {
    super_admin: "#f87171", admin: "#a5b4fc", faculty: "#6ee7b7", student: "#fcd34d",
  };
  const ROLE_LABELS = {
    super_admin: "Super Admin", admin: "Administrator", faculty: "Faculty", student: "Student",
  };

  if (loading) {
    return (
      <div className="user-profile-page">
        <div className="up-header">
          <div className="skeleton-box" style={{ width: 80, height: 36 }} />
          <div className="skeleton-box" style={{ width: 150, height: 36 }} />
          <div style={{ width: 80 }} />
        </div>
        <div className="up-split-layout">
          <div className="up-left-panel">
            <div className="up-card up-hero-card skeleton-box" style={{ height: 400 }} />
          </div>
          <div className="up-right-panel">
            <div className="skeleton-box" style={{ height: 40, marginBottom: 24, width: '40%' }} />
            <div className="up-card skeleton-box" style={{ height: 300 }} />
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="up-loading">
        <p>Could not load profile.</p>
        <button className="btn primary-btn" onClick={loadProfile}>Retry</button>
      </div>
    );
  }

  const roleColor = ROLE_COLORS[profile.role] || "#94a3b8";
  const initial = (profile.displayName || profile.username || "U").charAt(0).toUpperCase();

  return (
    <div className="user-profile-page animate-fade-in">
      {/* Header */}
      <div className="up-header">
        <button className="btn icon-btn up-back-btn" onClick={onBack}>← Back</button>
        <h2 className="up-title">My Profile</h2>
        <div style={{ width: 80 }} />
      </div>

      {/* Split Layout Container */}
      <div className="up-split-layout">
        
        {/* Left Side: Profile Card */}
        <div className="up-left-panel">
          <div className="up-card up-hero-card">
        <div className="up-hero-bg" />
        <div className="up-hero-content">
          {/* Avatar */}
          <div className="up-avatar-container">
            <div className="up-avatar" style={{ borderColor: roleColor }}>
              {(editing ? form.profilePicture : profile.profilePicture) ? (
                <img
                  src={editing ? form.profilePicture : profile.profilePicture}
                  alt="Profile"
                  className="up-avatar-img"
                />
              ) : (
                <span className="up-avatar-initial">{initial}</span>
              )}
              {editing && (
                <label className="up-avatar-upload" title="Change Photo">
                  📷
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} hidden />
                </label>
              )}
            </div>
            {editing && form.profilePicture && (
              <button
                className="up-remove-photo"
                onClick={() => setForm((p) => ({ ...p, profilePicture: "" }))}
              >
                Remove Photo
              </button>
            )}
          </div>

          {/* Name & Role Badge */}
          <div className="up-hero-details">
            <h3 className="up-hero-name">{profile.displayName || profile.username}</h3>
            <span className="up-role-badge" style={{ background: roleColor + "22", color: roleColor, borderColor: roleColor + "44" }}>
              {ROLE_LABELS[profile.role] || profile.role}
            </span>
            <p className="up-hero-username">@{profile.username}</p>
            {profile.email && <p className="up-hero-email">{profile.email}</p>}
          </div>

          {/* Edit / Save buttons */}
          <div className="up-hero-actions">
            {editing ? (
              <>
                <button className="btn up-save-btn" onClick={handleSave} disabled={saving}>
                  {saving ? "Saving…" : "💾 Save Changes"}
                </button>
                <button className="btn up-cancel-btn" onClick={() => { setEditing(false); setForm({
                  fullName: profile.fullName || "", institute: profile.institute || "",
                  department: profile.department || "", designation: profile.designation || "",
                  employeeCode: profile.employeeCode || "", profilePicture: profile.profilePicture || "",
                }); }}>
                  Cancel
                </button>
              </>
            ) : (
              <button className="btn up-edit-btn" onClick={() => setEditing(true)}>
                ✏️ Edit Profile
              </button>
            )}
          </div>
        </div>
      </div>

          </div>

        {/* Right Side: Tab Navigation & Content */}
        <div className="up-right-panel">
          <div className="up-tabs">
        <button className={`up-tab ${activeSection === "personal" ? "active" : ""}`} onClick={() => setActiveSection("personal")}>
          👤 Personal Info
        </button>
        <button className={`up-tab ${activeSection === "account" ? "active" : ""}`} onClick={() => setActiveSection("account")}>
          🔐 Account & Security
        </button>
      </div>

      {/* Personal Info Section */}
      {activeSection === "personal" && (
        <div className="up-card up-section-card slide-in-up">
          <h4 className="up-section-title">Personal Information</h4>
          <div className="up-fields-grid">
            {/* Name */}
            <div className="up-field">
              <label className="up-field-label">Full Name</label>
              {editing ? (
                <input className="up-field-input" value={form.fullName} onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))} placeholder="Enter full name" />
              ) : (
                <p className="up-field-value">{profile.fullName || "—"}</p>
              )}
            </div>

            {/* Username — read only */}
            <div className="up-field">
              <label className="up-field-label">Username</label>
              <p className="up-field-value">@{profile.username}</p>
            </div>

            {/* Email */}
            <div className="up-field">
              <label className="up-field-label">Email</label>
              <p className="up-field-value">{profile.email || "—"}</p>
            </div>

            {/* Mobile */}
            <div className="up-field">
              <label className="up-field-label">Mobile</label>
              <p className="up-field-value">{profile.mobile || "—"}</p>
            </div>

            {/* Institute */}
            <div className="up-field">
              <label className="up-field-label">Institute</label>
              {editing ? (
                <input className="up-field-input" value={form.institute} onChange={(e) => setForm((p) => ({ ...p, institute: e.target.value }))} placeholder="Enter institute" />
              ) : (
                <p className="up-field-value">{profile.institute || "—"}</p>
              )}
            </div>

            {/* Department */}
            <div className="up-field">
              <label className="up-field-label">Department</label>
              {editing ? (
                <input className="up-field-input" value={form.department} onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))} placeholder="Enter department" />
              ) : (
                <p className="up-field-value">{profile.department || "—"}</p>
              )}
            </div>

            {/* Faculty-specific: Designation */}
            {isFaculty && (
              <div className="up-field">
                <label className="up-field-label">Designation</label>
                {editing ? (
                  <input className="up-field-input" value={form.designation} onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))} placeholder="e.g. Assistant Professor" />
                ) : (
                  <p className="up-field-value">{profile.designation || "—"}</p>
                )}
              </div>
            )}

            {/* Faculty-specific: Employee Code */}
            {isFaculty && (
              <div className="up-field">
                <label className="up-field-label">Employee Code</label>
                {editing ? (
                  <input className="up-field-input" value={form.employeeCode} onChange={(e) => setForm((p) => ({ ...p, employeeCode: e.target.value }))} placeholder="Enter employee code" />
                ) : (
                  <p className="up-field-value">{profile.employeeCode || "—"}</p>
                )}
              </div>
            )}

            {/* Student-specific: Enrollment Number */}
            {isStudent && (
              <div className="up-field">
                <label className="up-field-label">Enrollment Number</label>
                <p className="up-field-value">{profile.enrollmentNumber || "—"}</p>
              </div>
            )}

            {/* Date of Birth */}
            <div className="up-field">
              <label className="up-field-label">Date of Birth</label>
              <p className="up-field-value">{profile.dateOfBirth || "—"}</p>
            </div>

            {/* Joined */}
            <div className="up-field">
              <label className="up-field-label">Member Since</label>
              <p className="up-field-value">
                {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" }) : "—"}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Account & Security Section */}
      {activeSection === "account" && (
        <div className="up-card up-section-card slide-in-up">
          <h4 className="up-section-title">Account & Security</h4>

          {/* Change Password */}
          <div className="up-account-block">
            <div className="up-account-row">
              <div>
                <h5 className="up-account-label">🔒 Password</h5>
                <p className="up-account-desc">Change your login password</p>
              </div>
              <button className="btn up-action-btn" onClick={() => setShowPasswordForm((v) => !v)}>
                {showPasswordForm ? "Cancel" : "Change Password"}
              </button>
            </div>

            {showPasswordForm && (
              <div className="up-pw-form slide-in-up">
                <div className="up-field">
                  <label className="up-field-label">Current Password</label>
                  <input
                    className="up-field-input"
                    type="password"
                    value={pwForm.oldPassword}
                    onChange={(e) => setPwForm((p) => ({ ...p, oldPassword: e.target.value }))}
                    placeholder="Enter current password"
                  />
                </div>
                <div className="up-field">
                  <label className="up-field-label">New Password</label>
                  <input
                    className="up-field-input"
                    type="password"
                    value={pwForm.newPassword}
                    onChange={(e) => setPwForm((p) => ({ ...p, newPassword: e.target.value }))}
                    placeholder="Enter new password (min 6 chars)"
                  />
                </div>
                <div className="up-field">
                  <label className="up-field-label">Confirm New Password</label>
                  <input
                    className="up-field-input"
                    type="password"
                    value={pwForm.confirmPassword}
                    onChange={(e) => setPwForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                    placeholder="Confirm new password"
                  />
                </div>
                <button className="btn up-save-btn" onClick={handlePasswordChange} disabled={pwSaving}>
                  {pwSaving ? "Updating…" : "🔐 Update Password"}
                </button>
              </div>
            )}
          </div>

          {/* Deactivate Account */}
          {profile.role !== "super_admin" && (
            <div className="up-account-block up-danger-block">
              <div className="up-account-row">
                <div>
                  <h5 className="up-account-label">⚠️ Danger Zone</h5>
                  <p className="up-account-desc">Deactivate your account — this will log you out and disable access</p>
                </div>
                <button className="btn up-danger-btn" onClick={() => setShowDeactivateConfirm(true)}>
                  Deactivate Account
                </button>
              </div>
            </div>
          )}

          {/* Logout */}
          <div className="up-account-block">
            <div className="up-account-row">
              <div>
                <h5 className="up-account-label">🚪 Session</h5>
                <p className="up-account-desc">Sign out of your current session</p>
              </div>
              <button className="btn up-action-btn" onClick={onLogout}>
                Logout
              </button>
            </div>
          </div>
        </div>
      )}
      
      </div>
      </div>

      {/* Deactivation Confirmation Modal */}
      {showDeactivateConfirm && (
        <div className="up-modal-overlay" onClick={() => setShowDeactivateConfirm(false)}>
          <div className="up-modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="up-modal-title">⚠️ Deactivate Account?</h3>
            <p className="up-modal-desc">
              Are you sure you want to deactivate your account? This will log you out and you will not be able to sign in until an administrator re-activates your account.
            </p>
            <div className="up-modal-actions">
              <button className="btn up-cancel-btn" onClick={() => setShowDeactivateConfirm(false)}>Cancel</button>
              <button className="btn up-danger-btn" onClick={handleDeactivate}>Yes, Deactivate</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default UserProfile;
