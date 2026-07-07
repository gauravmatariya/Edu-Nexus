import React, { useState, useRef, useEffect } from "react";

/**
 * ProfileDropdown — renders a dropdown menu anchored to the navbar avatar.
 *
 * Props:
 *  user       — { displayName, username, role }
 *  onNavigate — (viewName) => void
 *  onLogout   — () => void
 */
function ProfileDropdown({ user, onNavigate, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const ROLE_COLORS = {
    super_admin:      "#f87171",
    university_admin: "#f472b6",
    institute_admin:  "#c084fc",
    admin:            "#a5b4fc",
    faculty:          "#6ee7b7",
    student:          "#fcd34d",
  };

  const ROLE_LABELS = {
    super_admin:      "Super Admin",
    university_admin: "University Admin",
    institute_admin:  "Institute Admin",
    admin:            "Administrator",
    faculty:          "Faculty",
    student:          "Student",
  };

  const initial = (user?.displayName || user?.username || "U").charAt(0).toUpperCase();
  const color = ROLE_COLORS[user?.role] || "#94a3b8";

  const menuItems = [
    { icon: "👤", label: "View Profile",      action: () => { setOpen(false); onNavigate("userProfile"); } },
    { icon: "✏️", label: "Edit Profile",      action: () => { setOpen(false); onNavigate("userProfile"); } },
    { icon: "🔒", label: "Change Password",   action: () => { setOpen(false); onNavigate("userProfile"); } },
    { divider: true },
    { icon: "⚙️", label: "Settings",          action: () => { setOpen(false); onNavigate("userProfile"); } },
    { icon: "⛔", label: "Deactivate Account", action: () => { setOpen(false); onNavigate("userProfile"); }, danger: true },
    { divider: true },
    { icon: "🚪", label: "Logout",            action: () => { setOpen(false); onLogout(); }, danger: true },
  ];

  return (
    <div className="profile-dropdown-wrapper" ref={ref}>
      {/* Clickable Avatar + Name */}
      <button
        className="profile-dropdown-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
      >
        <div className="pd-user-info">
          <span className="pd-user-name">{user?.displayName || user?.username || "User"}</span>
          <span className="pd-user-role" style={{ color }}>{ROLE_LABELS[user?.role] || "User"}</span>
        </div>
        <div className="pd-avatar" style={{ borderColor: color }}>
          {user?.profilePicture ? (
            <img src={user.profilePicture} alt="avatar" className="pd-avatar-img" />
          ) : (
            initial
          )}
        </div>
      </button>

      {/* Dropdown Menu */}
      {open && (
        <div className="profile-dropdown-menu">
          {/* Header */}
          <div className="pdm-header">
            <div className="pdm-avatar" style={{ borderColor: color }}>
              {user?.profilePicture ? (
                <img src={user.profilePicture} alt="avatar" className="pd-avatar-img" />
              ) : (
                initial
              )}
            </div>
            <div className="pdm-header-info">
              <span className="pdm-name">{user?.displayName || user?.username}</span>
              <span className="pdm-email" style={{ color }}>{ROLE_LABELS[user?.role]}</span>
            </div>
          </div>

          <div className="pdm-divider" />

          {/* Menu Items */}
          {menuItems.map((item, i) =>
            item.divider ? (
              <div key={`div-${i}`} className="pdm-divider" />
            ) : (
              <button
                key={item.label}
                className={`pdm-item ${item.danger ? "pdm-danger" : ""}`}
                onClick={item.action}
              >
                <span className="pdm-item-icon">{item.icon}</span>
                <span className="pdm-item-label">{item.label}</span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

export default ProfileDropdown;
