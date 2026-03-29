import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";

const API_BASE_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

// --- SVG Icons ---
function DashboardIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" />
    </svg>
  );
}

function DatabaseIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    </svg>
  );
}

function StudentIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 10v6M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c0 2 2 3 6 3s6-1 6-3v-5" />
    </svg>
  );
}

function FacultyDashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    (async () => {
      try {
        const [statsRes, profileRes] = await Promise.all([
          axios.get(`${API_BASE_URL}/api/dashboard/stats`),
          axios.get(`${API_BASE_URL}/api/users/me`)
        ]);
        setStats(statsRes.data);
        setProfile(profileRes.data);
      } catch (err) {
        console.error("Dashboard load error:", err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="dashboard-loading">
        <span className="spinner" /> 
        <p>Loading Faculty Workspace...</p>
      </div>
    );
  }

  const cards = [
    { icon: <DashboardIcon />, label: "Total Submissions", value: stats?.myRecords ?? 0, color: "indigo" },
    { icon: <DatabaseIcon />, label: "Active Sections", value: stats?.mySections ?? 0, color: "cyan" },
    { icon: <StudentIcon />, label: "Enrolled Students", value: stats?.myStudents ?? 0, color: "blue" },
    { icon: <DatabaseIcon />, label: "Global Sections", value: stats?.totalAvailableSections ?? 0, color: "purple" },
  ];

  return (
    <div className="dashboard-content-view animate-fade-in">
      <div className="dashboard-intro">
        <h2>Faculty Workspace</h2>
        <p>Manage your academic records and student performance data.</p>
      </div>

      {/* Profile Header Card */}
      {profile && (
        <div className="profile-hero-card">
          <div className="profile-hero-avatar">
            {profile.fullName?.charAt(0) || profile.username?.charAt(0) || "F"}
          </div>
          <div className="profile-hero-info">
            <h3>{profile.fullName || profile.username}</h3>
            <p>{profile.email || "Faculty Member"}</p>
            <span className="role-badge faculty">Faculty</span>
          </div>
          <div className="profile-hero-actions">
             <button className="btn primary-btn small-btn" onClick={() => navigate("/faculty/data")}>
                Maintain Records
             </button>
          </div>
        </div>
      )}

      {/* Stats Grid */}
      <div className="stats-grid">
        {cards.map((card, i) => (
          <div key={i} className={`stat-card accent-${card.color}`}>
            <div className="stat-card-header">
              <span className="stat-icon">{card.icon}</span>
              <span className="stat-label">{card.label}</span>
            </div>
            <div className="stat-value">{card.value.toLocaleString()}</div>
            <div className="stat-trend">Managed by you</div>
          </div>
        ))}
      </div>

      <div className="dashboard-actions-section">
        <h3 className="section-title">Quick Operations</h3>
        <div className="dashboard-action-grid">
          <button className="dashboard-action-card" onClick={() => navigate("/faculty/data")}>
            <div className="action-card-icon"><DatabaseIcon /></div>
            <div className="action-card-info">
              <h4>Manage Activity Data</h4>
              <p>Add, edit, and audit your student activity records.</p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}

export default FacultyDashboard;
