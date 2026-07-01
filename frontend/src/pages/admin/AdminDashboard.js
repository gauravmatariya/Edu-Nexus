import React, { useState, useEffect, useRef } from "react";
import axios from "axios";

const API = process.env.REACT_APP_API_URL || "http://localhost:5000";
const getHeaders = () => {
  const token = localStorage.getItem("auth_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

// ── Animated number counter ──
function AnimatedCounter({ value, duration = 1200 }) {
  const [display, setDisplay] = useState(0);
  const ref = useRef(null);
  useEffect(() => {
    if (value === 0) { setDisplay(0); return; }
    // let start = 0; // Unused
    const startTime = performance.now();
    const step = (now) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      setDisplay(Math.floor(eased * value));
      if (progress < 1) ref.current = requestAnimationFrame(step);
    };
    ref.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(ref.current);
  }, [value, duration]);
  return <>{display.toLocaleString()}</>;
}

// ── SVG Icons ──
function UsersIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>); }
function FacultyIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>); }
function StudentIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 2 2 3 6 3s6-1 6-3v-5"/></svg>); }
function DatabaseIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>); }
function ArrowIcon() { return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>); }
function ModuleIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>); }
function ChartIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>); }


function AdminDashboard({ setCurrentView }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [greeting, setGreeting] = useState("");

  const role = localStorage.getItem("auth_role");
  const displayName = "gaurav patel";

  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 12) setGreeting("Good Morning");
    else if (hour < 17) setGreeting("Good Afternoon");
    else setGreeting("Good Evening");
  }, []);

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
    return (
      <div className="admin-dash-loading">
        <div className="admin-dash-loading-inner">
          <span className="spinner" style={{ width: 36, height: 36, borderWidth: 3 }} />
          <p>Loading dashboard analytics...</p>
        </div>
      </div>
    );
  }

  const cards = [
    { icon: <UsersIcon />, label: "Total Users", value: stats?.totalUsers ?? 0, color: "indigo", gradient: "linear-gradient(135deg, #6366f1, #818cf8)", glowColor: "rgba(99,102,241,0.35)", path: "/manage-users", view: "userManagement" },
    { icon: <FacultyIcon />, label: "Faculty Members", value: stats?.facultyCount ?? 0, color: "cyan", gradient: "linear-gradient(135deg, #06b6d4, #22d3ee)", glowColor: "rgba(6,182,212,0.35)", path: "/manage-users?role=faculty", view: "userManagement" },
    { icon: <StudentIcon />, label: "Active Students", value: stats?.studentCount ?? 0, color: "blue", gradient: "linear-gradient(135deg, #3b82f6, #60a5fa)", glowColor: "rgba(59,130,246,0.35)", path: "/manage-users?role=student", view: "userManagement" },
    { icon: <DatabaseIcon />, label: "Stored Records", value: stats?.totalActivityRecords ?? 0, color: "purple", gradient: "linear-gradient(135deg, #8b5cf6, #a78bfa)", glowColor: "rgba(139,92,246,0.35)", path: "/data-manager", view: "excelManager" },
  ];

  const handleCardClick = (path, targetView) => {
    if (!targetView) return;
    window.history.pushState(null, '', path);
    setCurrentView(targetView);
  };

  const quickActions = [
    ...(role === "super_admin" || role === "university_admin" || role === "institute_admin" ? [
      { icon: <UsersIcon />, title: "Manage Users", desc: "Add, edit, and control user permissions.", view: "userManagement", gradient: "linear-gradient(135deg, rgba(99,102,241,0.12), rgba(139,92,246,0.08))", iconColor: "#818cf8" }
    ] : []),
    { icon: <DatabaseIcon />, title: "Data Manager", desc: "Process and audit academic data exports.", view: "excelManager", gradient: "linear-gradient(135deg, rgba(139,92,246,0.12), rgba(168,85,247,0.08))", iconColor: "#a78bfa" },
    { icon: <ModuleIcon />, title: "Module Manager", desc: "Create and manage academic form modules.", view: "moduleManager", gradient: "linear-gradient(135deg, rgba(6,182,212,0.12), rgba(34,211,238,0.08))", iconColor: "#22d3ee" },
    { icon: <ChartIcon />, title: "AI Analytics", desc: "Intelligent data analysis and insights.", view: "aiExcelManager", gradient: "linear-gradient(135deg, rgba(16,185,129,0.12), rgba(52,211,153,0.08))", iconColor: "#34d399" },
  ];

  return (
    <div className="admin-dash animate-fade-in">
      {/* ── Welcome Banner ── */}
      <div className="admin-dash-welcome">
        <div className="admin-dash-welcome-content">
          <div className="admin-dash-welcome-text">
            <p className="admin-dash-greeting">{greeting} 👋</p>
            <h2 className="admin-dash-welcome-name">{displayName}</h2>
            <p className="admin-dash-welcome-sub">
              {role === "super_admin" ? "System-wide overview and management" : 
               role === "institute_admin" ? "Institute analytics and operations" :
               "University analytics and management"}
            </p>
          </div>
          <div className="admin-dash-welcome-badge">
            <span className="admin-dash-date">
              {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </span>
          </div>
        </div>
        <div className="admin-dash-welcome-glow" />
      </div>

      {/* ── Stats Grid ── */}
      <div className="admin-dash-stats">
        {cards.map((card, i) => (
          <div
            key={i}
            className="admin-dash-stat-card"
            onClick={() => handleCardClick(card.path, card.view)}
            role="button"
            tabIndex={0}
            style={{ "--card-glow": card.glowColor, animationDelay: `${i * 0.08}s` }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleCardClick(card.path, card.view);
              }
            }}
          >
            <div className="admin-dash-stat-top">
              <div className="admin-dash-stat-icon" style={{ background: card.gradient }}>
                {card.icon}
              </div>
              <div className="admin-dash-stat-arrow">
                <ArrowIcon />
              </div>
            </div>
            <div className="admin-dash-stat-value">
              <AnimatedCounter value={card.value} />
            </div>
            <div className="admin-dash-stat-label">{card.label}</div>
            <div className="admin-dash-stat-bar">
              <div className="admin-dash-stat-bar-fill" style={{ background: card.gradient, width: `${Math.min(100, (card.value / Math.max(1, stats?.totalUsers || 1)) * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>

      {/* ── Quick Actions ── */}
      <div className="admin-dash-section">
        <div className="admin-dash-section-header">
          <h3>Quick Operations</h3>
          <span className="admin-dash-section-badge">{quickActions.length} available</span>
        </div>
        <div className="admin-dash-actions">
          {quickActions.map((action, i) => (
            <button
              key={i}
              className="admin-dash-action-card"
              onClick={() => setCurrentView(action.view)}
              style={{ animationDelay: `${0.3 + i * 0.06}s` }}
            >
              <div className="admin-dash-action-icon" style={{ background: action.gradient, color: action.iconColor }}>
                {action.icon}
              </div>
              <div className="admin-dash-action-info">
                <h4>{action.title}</h4>
                <p>{action.desc}</p>
              </div>
              <div className="admin-dash-action-arrow">
                <ArrowIcon />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;
