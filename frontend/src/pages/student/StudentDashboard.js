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

function StudentDashboard() {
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
        <p>Loading Your Academic Profile...</p>
      </div>
    );
  }

  const cards = [
    { icon: <DashboardIcon />, label: "Total Submissions", value: stats?.myRecords ?? 0, color: "indigo" },
    { icon: <DatabaseIcon />, label: "Academic Records", value: stats?.myStudentRecords ?? 0, color: "cyan" },
    { icon: <DatabaseIcon />, label: "Global Sections", value: stats?.totalAvailableSections ?? 0, color: "purple" },
  ];

  return (
    <div className="dashboard-content-view animate-fade-in">
      <div className="dashboard-intro">
        <h2>Student Dashboard</h2>
        <p>Your academic performance and activity history.</p>
      </div>

      {/* Profile Header Card */}
      {profile && (
        <div className="profile-hero-card">
          <div className="profile-hero-avatar student-bg">
            {profile.fullName?.charAt(0) || profile.username?.charAt(0) || "S"}
          </div>
          <div className="profile-hero-info">
            <h3>{profile.fullName || profile.username}</h3>
            <p>{profile.email || "Student Portal Account"}</p>
            <div className="hero-meta-tags">
               <span className="role-badge student">Student</span>
               {profile.enrollmentNumber && <span className="enrollment-chip"># {profile.enrollmentNumber}</span>}
            </div>
          </div>
          <div className="profile-hero-actions">
             <button className="btn primary-btn small-btn" onClick={() => navigate("/student/records")}>
                View My Records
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
            <div className="stat-trend">Academic Year 2024</div>
          </div>
        ))}
      </div>

      <div className="dashboard-actions-section">
        <h3 className="section-title">Academic Actions</h3>
        <div className="dashboard-action-grid">
          <button className="dashboard-action-card" onClick={() => navigate("/student/records")}>
            <div className="action-card-icon"><DatabaseIcon /></div>
            <div className="action-card-info">
              <h4>Browse Records</h4>
              <p>Review your academic performance and historical submissions.</p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}

export default StudentDashboard;
