import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";

const API_BASE_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

// --- SVG Icons ---
function UsersIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function FacultyIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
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

function DatabaseIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    </svg>
  );
}

function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  let currentUser = null;
  try { currentUser = JSON.parse(localStorage.getItem("authUser") || "null"); } catch { currentUser = null; }

  useEffect(() => {
    (async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/api/dashboard/stats`);
        setStats(res.data);
      } catch (err) {
        console.error("Stats fetch error:", err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="dashboard-loading">
        <span className="spinner" /> 
        <p>Initializing System Stats...</p>
      </div>
    );
  }

  const cards = [
    { icon: <UsersIcon />, label: "Total Users", value: stats?.totalUsers ?? 0, color: "indigo" },
    { icon: <FacultyIcon />, label: "Faculty Members", value: stats?.facultyCount ?? 0, color: "cyan" },
    { icon: <StudentIcon />, label: "Active Students", value: stats?.studentCount ?? 0, color: "blue" },
    { icon: <DatabaseIcon />, label: "Stored Records", value: stats?.totalActivityRecords ?? 0, color: "purple" },
  ];

  return (
    <div className="dashboard-content-view animate-fade-in">
      <div className="dashboard-intro">
        <h2>{currentUser?.role === "super_admin" ? "System Overview" : "Admin Console"}</h2>
        <p>Real-time analytics and management for the academic portal.</p>
      </div>

      <div className="stats-grid">
        {cards.map((card, i) => (
          <div key={i} className={`stat-card accent-${card.color}`}>
            <div className="stat-card-header">
              <span className="stat-icon">{card.icon}</span>
              <span className="stat-label">{card.label}</span>
            </div>
            <div className="stat-value">{card.value.toLocaleString()}</div>
            <div className="stat-trend">+2.4% this week</div>
          </div>
        ))}
      </div>

      <div className="dashboard-actions-section">
        <h3 className="section-title">Critical Operations</h3>
        <div className="dashboard-action-grid">
          {currentUser?.role === "super_admin" && (
            <button className="dashboard-action-card" onClick={() => navigate("/admin/users")}>
              <div className="action-card-icon"><UsersIcon /></div>
              <div className="action-card-info">
                <h4>Manage Users</h4>
                <p>Add, edit, and control system-wide user permissions.</p>
              </div>
            </button>
          )}
          <button className="dashboard-action-card" onClick={() => navigate("/admin/data")}>
            <div className="action-card-icon"><DatabaseIcon /></div>
            <div className="action-card-info">
              <h4>Excel Manager</h4>
              <p>Process and audit academic activity data exports.</p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;
