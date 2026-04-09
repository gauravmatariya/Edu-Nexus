import React, { useState, useEffect } from "react";
import axios from "axios";

const API = process.env.REACT_APP_API_URL || "http://localhost:5000";
const getHeaders = () => {
  const token = localStorage.getItem("auth_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

function UsersIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>); }
function FacultyIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>); }
function StudentIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 2 2 3 6 3s6-1 6-3v-5"/></svg>); }
function DatabaseIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>); }
function ClipboardCheckIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M9 14l2 2 4-4"/></svg>); }

function AdminDashboard({ setCurrentView }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  const role = localStorage.getItem("auth_role");

  useEffect(() => {
    (async () => {
      try {
        const statsRes = await axios.get(`${API}/api/dashboard/stats`, { headers: getHeaders() });
        setStats({ ...statsRes.data });
      } catch (err) {
        console.error("Stats fetch error:", err);
        setStats({ totalUsers: 0, facultyCount: 0, studentCount: 0, totalActivityRecords: 0 });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (<div className="dashboard-loading"><span className="spinner" /><p>Initializing System Stats...</p></div>);
  }

  const cards = [
    { icon: <UsersIcon />, label: "Total Users", value: stats?.totalUsers ?? 0, color: "indigo", path: "/users", view: "userManagement" },
    { icon: <FacultyIcon />, label: "Faculty Members", value: stats?.facultyCount ?? 0, color: "cyan", path: "/faculty", view: "userManagement" },
    { icon: <StudentIcon />, label: "Active Students", value: stats?.studentCount ?? 0, color: "blue", path: "/students", view: "userManagement" },
    { icon: <DatabaseIcon />, label: "Stored Records", value: stats?.totalActivityRecords ?? 0, color: "purple", path: "/records", view: "excelManager" },
  ];

  const handleCardClick = (path, targetView) => {
    if (!targetView) return;
    if (targetView === "userManagement" && role !== "super_admin") return;
    
    window.history.pushState(null, '', path);
    setCurrentView(targetView);
  };

  return (
    <div className="dashboard-content-view animate-fade-in">
      <div className="dashboard-intro">
        <h2>{role === "super_admin" ? "System Overview" : "Admin Console"}</h2>
        <p>Real-time analytics and management for the academic portal.</p>
      </div>

      <div className="stats-grid">
        {cards.map((card, i) => {
          const isClickable = card.view !== "userManagement" || role === "super_admin";
          return (
            <div 
              key={i} 
              className={`stat-card accent-${card.color} ${isClickable ? 'clickable-card' : ''}`}
              onClick={() => isClickable && handleCardClick(card.path, card.view)}
              role={isClickable ? "button" : "presentation"}
              tabIndex={isClickable ? 0 : -1}
              onKeyDown={(e) => {
                if (isClickable && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  handleCardClick(card.path, card.view);
                }
              }}
            >
              <div className="stat-card-header">
                <span className="stat-icon">{card.icon}</span>
                <span className="stat-label">{card.label}</span>
              </div>
            <div className="stat-value">{card.value.toLocaleString()}</div>
            <div className="stat-trend">Academic Year 2026</div>
          </div>
          );
        })}
      </div>

      <div className="dashboard-actions-section">
        <h3 className="section-title">Quick Operations</h3>
        <div className="dashboard-action-grid">
          {role === "super_admin" && (
            <button className="dashboard-action-card" onClick={() => setCurrentView("userManagement")}>
              <div className="action-card-icon"><UsersIcon /></div>
              <div className="action-card-info">
                <h4>Manage Users</h4>
                <p>Add, edit, and control system-wide user permissions.</p>
              </div>
            </button>
          )}
          <button className="dashboard-action-card" onClick={() => setCurrentView("excelManager")}>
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
