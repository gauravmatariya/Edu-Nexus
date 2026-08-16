import React, { useState, useEffect, useRef } from "react";
import backendApi from "../../services/api";
import { fetchEnterpriseStats } from "../../services/api";
import "./CyberpunkDashboard.css";

// ── Animated number counter ──
function AnimatedCounter({ value, duration = 1200 }) {
  const [display, setDisplay] = useState(0);
  const ref = useRef(null);
  useEffect(() => {
    if (value === 0) { setDisplay(0); return; }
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
function UsersIcon() { return (<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>); }
function FacultyIcon() { return (<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>); }
function StudentIcon() { return (<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 2 2 3 6 3s6-1 6-3v-5"/></svg>); }
function DatabaseIcon() { return (<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>); }
function BellIcon() { return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>); }
function SearchIcon() { return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>); }


function AdminDashboard({ setCurrentView }) {
  // 1. Check for cached stats in sessionStorage
  const [stats, setStats] = useState(() => {
    const cached = sessionStorage.getItem("admin_dashboard_stats");
    return cached ? JSON.parse(cached) : null;
  });
  const [loading, setLoading] = useState(!stats); // Only true if no cache
  const [greeting, setGreeting] = useState("");

  // Enterprise AI stats
  const [aiStats, setAiStats] = useState(null);
  const [aiStatsLoading, setAiStatsLoading] = useState(true);

  const role = localStorage.getItem("auth_role");
  const displayName = localStorage.getItem("auth_name") || localStorage.getItem("auth_username") || "Super Admin";

  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 12) setGreeting("Good Morning");
    else if (hour < 17) setGreeting("Good Afternoon");
    else setGreeting("Good Evening");
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const statsRes = await backendApi.get("/api/dashboard/stats");
        setStats(statsRes.data);
        sessionStorage.setItem("admin_dashboard_stats", JSON.stringify(statsRes.data));
      } catch (err) {
        console.error("Stats fetch error:", err);
        if (!stats) setStats({ totalUsers: 0, facultyCount: 0, studentCount: 0, totalActivityRecords: 0 });
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch enterprise AI stats
  useEffect(() => {
    (async () => {
      try {
        const res = await fetchEnterpriseStats();
        if (res.success) {
          setAiStats(res);
        }
      } catch (err) {
        console.error("Enterprise stats fetch error:", err);
      } finally {
        setAiStatsLoading(false);
      }
    })();
  }, []);

  const handleNav = (view) => {
    setCurrentView(view);
  };

  return (
    <div className="cyber-dashboard-wrapper">
      {/* ── LEFT SIDEBAR ── */}
      <aside className="cyber-sidebar">
        <div className="cyber-logo">
          <div className="cyber-logo-icon"></div>
          NEXUS AI
        </div>

        <div className="cyber-user-profile">
          <div className="cyber-user-avatar"></div>
          <div className="cyber-user-info">
            <h4>Gaurav Patel</h4>
            <p>User - Mechanics</p>
          </div>
        </div>

        <nav className="cyber-nav">
          <a className="cyber-nav-item active" onClick={() => handleNav("adminDashboard")}>Home</a>
          <a className="cyber-nav-item" onClick={() => handleNav("premium")}>Premium</a>
          <a className="cyber-nav-item" onClick={() => handleNav("userManagement")}>Users</a>
          <a className="cyber-nav-item" onClick={() => handleNav("traiets")}>Traiets</a>
          <a className="cyber-nav-item" onClick={() => handleNav("accounts")}>Accounts</a>
          <a className="cyber-nav-item" onClick={() => handleNav("settings")}>Settings</a>
        </nav>
      </aside>

      {/* ── MAIN CONTENT ── */}
      <main className="cyber-main">
        {/* ── TOP HEADER ── */}
        <header className="cyber-header">
          <div className="cyber-breadcrumb">
            Super Admin / <span>Dashboard</span>
          </div>
          <div className="cyber-header-actions">
            <button className="cyber-icon-btn"><SearchIcon /></button>
            <button className="cyber-icon-btn"><BellIcon /></button>
            <div className="cyber-header-profile">
              <div className="cyber-header-profile-img"></div>
              Super Admin
            </div>
          </div>
        </header>

        {/* ── HERO SECTION ── */}
        <div className="cyber-hero-grid">
          <div className="cyber-welcome-card cyber-glass-panel">
            <h1>WELCOME TO THE NEXUS</h1>
            <p>Initialize protocol. Secure connection established. Accessing global enterprise node data streams. All systems nominal. Ready to deploy automated modules.</p>
            <button className="cyber-btn-glow">Learn More</button>
          </div>
          <div className="cyber-profile-overview cyber-glass-panel">
            <img src="https://ui-avatars.com/api/?name=Gaurav+Patel&background=A200FF&color=fff" alt="Profile" />
            <h3>Gaurav Patel</h3>
            <p>User - Mechanics</p>
          </div>
        </div>

        {/* ── KPI CARDS ── */}
        <div className="cyber-kpi-grid">
          <div className="cyber-kpi-card cyan cyber-glass-panel">
            <div className="cyber-kpi-icon"><UsersIcon /></div>
            <div className="cyber-kpi-info">
              <h4>Total Users</h4>
              <p className="value"><AnimatedCounter value={stats?.totalUsers ?? 1836} /></p>
            </div>
          </div>
          <div className="cyber-kpi-card purple cyber-glass-panel">
            <div className="cyber-kpi-icon"><FacultyIcon /></div>
            <div className="cyber-kpi-info">
              <h4>Faculty Members</h4>
              <p className="value"><AnimatedCounter value={stats?.facultyCount ?? 282} /></p>
            </div>
          </div>
          <div className="cyber-kpi-card blue cyber-glass-panel">
            <div className="cyber-kpi-icon"><StudentIcon /></div>
            <div className="cyber-kpi-info">
              <h4>Active Students</h4>
              <p className="value"><AnimatedCounter value={stats?.studentCount ?? 1084} /></p>
            </div>
          </div>
          <div className="cyber-kpi-card orange cyber-glass-panel">
            <div className="cyber-kpi-icon"><DatabaseIcon /></div>
            <div className="cyber-kpi-info">
              <h4>Stored Records</h4>
              <p className="value"><AnimatedCounter value={stats?.totalActivityRecords ?? 1081} /></p>
            </div>
          </div>
        </div>

        {/* ── ENTERPRISE AI ANALYTICS ── */}
        <div className="cyber-ai-section cyber-glass-panel">
          <h3 className="cyber-section-title">Enterprise AI Analytics</h3>
          
          <div className="cyber-progress-container">
            <div className="cyber-progress-header">
              <span>AI SUCCESS RATE</span>
              <span>{aiStats?.aiSuccessRate ?? 100}%</span>
            </div>
            <div className="cyber-progress-bar-bg">
              <div className="cyber-progress-bar-fill"></div>
            </div>
          </div>

          <div className="cyber-ai-grid">
            <div className="cyber-donut-chart">
              <div className="cyber-donut-circle">
                <div className="cyber-donut-text">
                  <h3>{aiStats?.aiSuccessRate ?? 100}%</h3>
                  <p>OPTIMAL</p>
                </div>
              </div>
            </div>
            <div className="cyber-metric-boxes">
              <div className="cyber-metric-box">
                <h4>Avg Auto Fill</h4>
                <p className="value cyan-text">{aiStats?.avgAutoFillPct ?? 8}%</p>
              </div>
              <div className="cyber-metric-box">
                <h4>Avg Processing</h4>
                <p className="value cyan-text">{aiStats?.avgProcessingTimeMs ? Math.round(aiStats.avgProcessingTimeMs / 1000) : 0}s</p>
              </div>
              <div className="cyber-metric-box">
                <h4>Docs Processed</h4>
                <p className="value cyan-text">{aiStats?.documentsProcessed ?? 13}</p>
              </div>
            </div>
          </div>
        </div>

        {/* ── CHARTS & QUICK OPERATIONS ── */}
        <div className="cyber-bottom-grid">
          <div>
            <div className="cyber-chart-area cyber-glass-panel">
              <h3 className="cyber-section-title">Knowledge Growth</h3>
              <div className="cyber-bar-chart">
                <div className="cyber-bar c-cyan" data-value="120" style={{ height: '40%' }}></div>
                <div className="cyber-bar c-purple" data-value="340" style={{ height: '70%' }}></div>
                <div className="cyber-bar c-green" data-value="510" style={{ height: '100%' }}></div>
                <div className="cyber-bar c-cyan" data-value="280" style={{ height: '60%' }}></div>
                <div className="cyber-bar c-purple" data-value="450" style={{ height: '85%' }}></div>
              </div>
            </div>

            <div className="cyber-mini-metrics">
              <div className="cyber-mini-metric cyber-glass-panel">
                <span>Failed Jobs</span>
                <strong>0</strong>
              </div>
              <div className="cyber-mini-metric cyber-glass-panel">
                <span>Retry Queue</span>
                <strong>0</strong>
              </div>
            </div>
          </div>

          <div className="cyber-quick-ops">
            <button className="cyber-quick-op-btn cyber-glass-panel" onClick={() => handleNav("userManagement")}>
              Manage Users <i>→</i>
            </button>
            <button className="cyber-quick-op-btn cyber-glass-panel" onClick={() => handleNav("excelManager")}>
              Data Manager <i>→</i>
            </button>
            <button className="cyber-quick-op-btn cyber-glass-panel" onClick={() => handleNav("moduleManager")}>
              Module Manager <i>→</i>
            </button>
            <button className="cyber-quick-op-btn cyber-glass-panel" onClick={() => handleNav("queueDashboard")}>
              Processing Queue <i>→</i>
            </button>
          </div>
        </div>

      </main>
    </div>
  );
}

export default AdminDashboard;
