import React, { useState, useEffect, useRef } from "react";
import backendApi from "../../services/api";
import { fetchEnterpriseStats } from "../../services/api";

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
function UsersIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>); }
function FacultyIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>); }
function StudentIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 2 2 3 6 3s6-1 6-3v-5"/></svg>); }
function DatabaseIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>); }
function ArrowIcon() { return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>); }
function ModuleIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>); }
function BrainIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.5 2A5.5 5.5 0 0 0 4 7.5c0 1.58.7 3 1.8 4L12 21l6.2-9.5A5.5 5.5 0 0 0 14.5 2a5.5 5.5 0 0 0-5 0z"/><path d="M12 2v6"/></svg>); }
function SparkleIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/></svg>); }
function ClockIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>); }
function AlertIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>); }
function QueueIcon() { return (<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>); }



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
  const displayName = localStorage.getItem("auth_name") || localStorage.getItem("auth_username") || "User";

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
    { icon: <QueueIcon />, title: "Processing Queue", desc: "Monitor background jobs and retry failed tasks.", view: "queueDashboard", gradient: "linear-gradient(135deg, rgba(245,158,11,0.12), rgba(251,191,36,0.08))", iconColor: "#f59e0b" },
  ];

  // Enterprise AI metric cards
  const aiMetricCards = [
    {
      icon: <SparkleIcon />,
      label: "AI Success Rate",
      value: aiStats?.aiSuccessRate ?? 0,
      suffix: "%",
      gradient: "linear-gradient(135deg, #10b981, #34d399)",
      glowColor: "rgba(16,185,129,0.35)",
    },
    {
      icon: <BrainIcon />,
      label: "Avg Auto Fill",
      value: aiStats?.avgAutoFillPct ?? 0,
      suffix: "%",
      gradient: "linear-gradient(135deg, #8b5cf6, #a78bfa)",
      glowColor: "rgba(139,92,246,0.35)",
    },
    {
      icon: <ClockIcon />,
      label: "Avg Processing",
      value: aiStats?.avgProcessingTimeMs ? Math.round(aiStats.avgProcessingTimeMs / 1000) : 0,
      suffix: "s",
      gradient: "linear-gradient(135deg, #3b82f6, #60a5fa)",
      glowColor: "rgba(59,130,246,0.35)",
    },
    {
      icon: <DatabaseIcon />,
      label: "Docs Processed",
      value: aiStats?.documentsProcessed ?? 0,
      suffix: "",
      gradient: "linear-gradient(135deg, #06b6d4, #22d3ee)",
      glowColor: "rgba(6,182,212,0.35)",
    },
    {
      icon: <BrainIcon />,
      label: "Knowledge Growth",
      value: aiStats?.knowledgeGrowth30d ?? 0,
      suffix: "",
      gradient: "linear-gradient(135deg, #f59e0b, #fbbf24)",
      glowColor: "rgba(245,158,11,0.35)",
    },
    {
      icon: <ModuleIcon />,
      label: "Templates",
      value: aiStats?.templateCount ?? 0,
      suffix: "",
      gradient: "linear-gradient(135deg, #ec4899, #f472b6)",
      glowColor: "rgba(236,72,153,0.35)",
    },
    {
      icon: <AlertIcon />,
      label: "Failed Jobs",
      value: aiStats?.failedJobs ?? 0,
      suffix: "",
      gradient: "linear-gradient(135deg, #ef4444, #f87171)",
      glowColor: "rgba(239,68,68,0.35)",
    },
    {
      icon: <QueueIcon />,
      label: "Retry Queue",
      value: aiStats?.retryQueue ?? 0,
      suffix: "",
      gradient: "linear-gradient(135deg, #f97316, #fb923c)",
      glowColor: "rgba(249,115,22,0.35)",
    },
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
            className={`admin-dash-stat-card ${loading ? 'skeleton-card' : ''}`}
            onClick={() => !loading && handleCardClick(card.path, card.view)}
            role="button"
            tabIndex={0}
            style={{ "--card-glow": card.glowColor, animationDelay: `${i * 0.08}s` }}
            onKeyDown={(e) => {
              if (!loading && (e.key === "Enter" || e.key === " ")) {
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
              {loading ? <span className="skeleton-text skeleton-value"></span> : <AnimatedCounter value={card.value} />}
            </div>
            <div className="admin-dash-stat-label">
              {loading ? <span className="skeleton-text skeleton-label"></span> : card.label}
            </div>
            <div className="admin-dash-stat-bar">
              <div className="admin-dash-stat-bar-fill" style={{ background: card.gradient, width: loading ? '0%' : `${Math.min(100, (card.value / Math.max(1, stats?.totalUsers || 1)) * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>

      {/* ── Enterprise AI Analytics ── */}
      <div className="admin-dash-section">
        <div className="admin-dash-section-header">
          <h3>
            <span style={{ marginRight: "8px" }}>🤖</span>
            Enterprise AI Analytics
          </h3>
          <span className="admin-dash-section-badge">
            {aiStatsLoading ? "Loading..." : "Live"}
          </span>
        </div>
        <div className="admin-dash-ai-grid">
          {aiMetricCards.map((card, i) => (
            <div
              key={card.label}
              className={`admin-dash-ai-card ${aiStatsLoading ? 'skeleton-card' : ''}`}
              style={{ "--card-glow": card.glowColor, animationDelay: `${0.2 + i * 0.05}s` }}
            >
              <div className="admin-dash-ai-card-icon" style={{ background: card.gradient }}>
                {card.icon}
              </div>
              <div className="admin-dash-ai-card-value">
                {aiStatsLoading ? (
                  <span className="skeleton-text skeleton-value"></span>
                ) : (
                  <>
                    <AnimatedCounter value={card.value} />
                    {card.suffix && <span className="admin-dash-ai-suffix">{card.suffix}</span>}
                  </>
                )}
              </div>
              <div className="admin-dash-ai-card-label">{card.label}</div>
            </div>
          ))}
        </div>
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
