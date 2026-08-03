import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import backendApi from "../../services/api";
import HealthScoreGauge from "../../components/analytics/HealthScoreGauge";
import AccreditationRadar from "../../components/analytics/AccreditationRadar";
import TrendChart from "../../components/analytics/TrendChart";
import InsightCard from "../../components/analytics/InsightCard";
import DepartmentHeatmap from "../../components/analytics/DepartmentHeatmap";
import "./InstitutionalIntelligence.css";

// ── Tab config ───────────────────────────────────────────────────────────────
const TABS = ["Overview", "Accreditation", "Departments", "Trends", "Insights", "Data Quality"];

const TAB_ICONS = {
  Overview:      "🏛️",
  Accreditation: "🎯",
  Departments:   "🏢",
  Trends:        "📈",
  Insights:      "✨",
  "Data Quality":"🔍",
};

// ── Animated metric card ─────────────────────────────────────────────────────
function MetricCard({ label, value, suffix = "", trend, icon, color = "var(--primary-600)", onClick }) {
  const isUp = typeof trend === "number" && trend > 0;
  const isDown = typeof trend === "number" && trend < 0;

  return (
    <motion.div
      className={`ii-metric-card ${onClick ? "clickable" : ""}`}
      style={{ "--accent": color }}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={onClick}
      whileHover={onClick ? { y: -2 } : {}}
    >
      <div className="ii-metric-icon">{icon}</div>
      <div className="ii-metric-content">
        <span className="ii-metric-value">
          {typeof value === "number" ? Math.round(value).toLocaleString() : (value ?? "—")}
          <span className="ii-metric-suffix">{suffix}</span>
        </span>
        <span className="ii-metric-label">{label}</span>
        {trend != null && (
          <span className={`ii-trend ${isUp ? "up" : isDown ? "down" : "flat"}`}>
            {isUp ? "▲" : isDown ? "▼" : "●"} {Math.abs(trend)}%
          </span>
        )}
      </div>
      <div className="ii-metric-accent" />
    </motion.div>
  );
}

// ── Risk flag badge ──────────────────────────────────────────────────────────
function RiskBadge({ risk }) {
  const SEV = { critical: "#ef4444", high: "#f97316", medium: "#f59e0b", low: "#10b981" };
  const color = SEV[risk.severity] || "#6b7280";
  return (
    <div className="ii-risk-badge" style={{ borderLeftColor: color }}>
      <span className="risk-sev" style={{ color }}>{risk.severity?.toUpperCase()}</span>
      <p className="risk-desc">{risk.description}</p>
    </div>
  );
}

// ── Accreditation progress bar ───────────────────────────────────────────────
function FrameworkBar({ name, score, color, onClick }) {
  return (
    <div className="fw-bar-row" onClick={onClick} style={{ cursor: "pointer" }}>
      <div className="fw-bar-header">
        <span className="fw-name">{name}</span>
        <span className="fw-score" style={{ color }}>{score}%</span>
      </div>
      <div className="fw-track">
        <motion.div
          className="fw-fill"
          style={{ background: color }}
          initial={{ width: 0 }}
          animate={{ width: `${score}%` }}
          transition={{ duration: 1, ease: "easeOut" }}
        />
      </div>
    </div>
  );
}

// ── Data quality meter ───────────────────────────────────────────────────────
function QualityMeter({ label, value, max = 100, color }) {
  const pct = Math.round((value / max) * 100);
  return (
    <div className="quality-meter">
      <div className="qm-header">
        <span>{label}</span>
        <span style={{ color, fontWeight: 700 }}>{value}{max === 100 ? "%" : ` / ${max}`}</span>
      </div>
      <div className="qm-track">
        <motion.div
          className="qm-fill"
          style={{ background: color }}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.8, ease: "easeOut" }}
        />
      </div>
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────
export default function InstitutionalIntelligence({ user, onBack }) {
  const [activeTab, setActiveTab] = useState("Overview");
  const [loading, setLoading]     = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Data states
  const [institution, setInstitution]     = useState(null);
  const [trends, setTrends]               = useState([]);
  const [departments, setDepartments]     = useState([]);
  const [accreditation, setAccreditation] = useState(null);
  const [quality, setQuality]             = useState(null);
  const [insights, setInsights]           = useState(null);
  const [selectedDept, setSelectedDept]   = useState(null);
  const [selectedFramework, setSelectedFramework] = useState("naac");

  const role = user?.role || localStorage.getItem("auth_role") || "";
  const isAdmin = ["super_admin", "university_admin", "institute_admin", "admin"].includes(role);

  // ── Data loaders ────────────────────────────────────────────────────────────
  const loadInstitution = useCallback(async (forceRefresh = false) => {
    try {
      const res = await backendApi.get(`/api/analytics/institution${forceRefresh ? "?refresh=true" : ""}`);
      setInstitution(res.data?.data);
    } catch (e) { console.error("Institution load error:", e); }
  }, []);

  const loadTrends = useCallback(async () => {
    try {
      const res = await backendApi.get("/api/analytics/trends?months=12");
      setTrends(res.data?.data || []);
    } catch (e) { console.error("Trends load error:", e); }
  }, []);

  const loadDepartments = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await backendApi.get("/api/analytics/departments");
      setDepartments(res.data?.data || []);
    } catch (e) { console.error("Departments load error:", e); }
  }, [isAdmin]);

  const loadAccreditation = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await backendApi.get("/api/analytics/accreditation");
      setAccreditation(res.data?.data);
    } catch (e) { console.error("Accreditation load error:", e); }
  }, [isAdmin]);

  const loadQuality = useCallback(async () => {
    try {
      const res = await backendApi.get("/api/analytics/data-quality");
      setQuality(res.data?.data);
    } catch (e) { console.error("Quality load error:", e); }
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await backendApi.post("/api/analytics/refresh");
      await Promise.all([loadInstitution(true), loadDepartments(), loadAccreditation()]);
    } finally {
      setRefreshing(false);
    }
  };

  // ── Initial load ─────────────────────────────────────────────────────────
  useEffect(() => {
    const init = async () => {
      setLoading(true);
      await Promise.all([
        loadInstitution(),
        loadTrends(),
        loadDepartments(),
        loadAccreditation(),
        loadQuality(),
      ]);
      setLoading(false);
    };
    init();
  }, [loadInstitution, loadTrends, loadDepartments, loadAccreditation, loadQuality]);

  const metrics   = institution?.metrics  || {};
  const riskFlags = institution?.riskFlags || [];
  const deptBreak = institution?.departmentBreakdown || departments;

  const frameScore = (fw) => accreditation?.[fw]?.overallScore ?? 0;
  const frameCriteria = (fw) => accreditation?.[fw]?.criteria || accreditation?.[fw]?.parameters || [];

  // ── Loading state ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="ii-loading">
        <div className="ii-loading-spinner" />
        <p>Building institutional intelligence…</p>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="ii-page">
      {/* Header */}
      <div className="ii-header">
        <div className="ii-header-left">
          {onBack && (
            <button className="ii-back-btn" onClick={onBack}>← Back</button>
          )}
          <div>
            <h1 className="ii-title ii-executive-header ii-page-title">Institutional Intelligence</h1>
            <p className="ii-subtitle">
              {user?.instituteName || "Your Institution"} · Last updated {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
            </p>
          </div>
        </div>
        <div className="ii-header-right">
          {isAdmin && (
            <button
              className={`ii-refresh-btn ${refreshing ? "refreshing" : ""}`}
              onClick={handleRefresh}
              disabled={refreshing}
            >
              {refreshing ? "Refreshing…" : "⟳ Refresh"}
            </button>
          )}
        </div>
      </div>

      {/* Tab navigation */}
      <motion.div
        className="ii-tabs"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
      >
        {TABS.map((tab, i) => (
          <motion.button
            key={tab}
            className={`ii-tab ${activeTab === tab ? "active" : ""}`}
            onClick={() => setActiveTab(tab)}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: i * 0.05, ease: "easeOut" }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.95 }}
          >
            <span className="tab-icon">{TAB_ICONS[tab]}</span>
            {tab}
          </motion.button>
        ))}
      </motion.div>

      {/* Tab content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          className="ii-content"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.25 }}
        >

          {/* ── OVERVIEW TAB ─────────────────────────────────────────────── */}
          {activeTab === "Overview" && (
            <div className="ii-overview">

              {/* Top row: Health Score + Quick KPIs */}
              <div className="ii-overview-top">

                {/* Health Score Widget */}
                <div className="ii-health-widget">
                  <HealthScoreGauge
                    score={metrics.institutionalHealthScore ?? 0}
                    size={160}
                    label="Institutional Health"
                  />
                  <div className="health-widget-meta">
                    <h3>Overall Health</h3>
                    <p className="health-description">
                      Composite score across submission rates, data quality, AI effectiveness, and knowledge growth.
                    </p>
                    {riskFlags.length > 0 && (
                      <div className="risk-summary">
                        <span className="risk-count">{riskFlags.length} risk{riskFlags.length > 1 ? "s" : ""} detected</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Accreditation mini summary */}
                {isAdmin && accreditation && (
                  <div className="ii-accred-mini">
                    <h3>Accreditation Readiness</h3>
                    {[
                      { name: "NAAC", fw: "naac", color: "#6366f1" },
                      { name: "NIRF", fw: "nirf", color: "#10b981" },
                      { name: "NBA",  fw: "nba",  color: "#f59e0b" },
                    ].map(({ name, fw, color }) => (
                      <FrameworkBar
                        key={fw}
                        name={name}
                        score={frameScore(fw)}
                        color={color}
                        onClick={() => { setActiveTab("Accreditation"); setSelectedFramework(fw); }}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* KPI Grid */}
              <div className="ii-kpi-grid">
                <MetricCard label="Faculty" value={metrics.totalFaculty} icon="👨‍🏫" color="#6366f1" />
                <MetricCard label="Students" value={metrics.totalStudents} icon="🎓" color="#8b5cf6" />
                <MetricCard label="Submission Rate" value={metrics.submissionRate} suffix="%" icon="📬" color="#10b981" />
                <MetricCard label="Data Quality" value={metrics.dataQualityScore} suffix="/100" icon="✅" color="#f59e0b" />
                <MetricCard label="KB Records" value={metrics.knowledgeRecords} icon="🧠" color="#ec4899" />
                <MetricCard label="KB Growth (30d)" value={metrics.knowledgeGrowth} icon="📈" color="#3b82f6" />
                <MetricCard label="AI Success Rate" value={metrics.aiSuccessRate} suffix="%" icon="🤖" color="#f97316" />
                <MetricCard label="Profile Completeness" value={metrics.profileCompleteness} suffix="%" icon="👤" color="#14b8a6" />
              </div>

              {/* Risk flags */}
              {riskFlags.length > 0 && (
                <div className="ii-section">
                  <h2 className="ii-section-title">⚠️ Active Risk Flags</h2>
                  <div className="risk-grid">
                    {riskFlags.map((r, i) => <RiskBadge key={i} risk={r} />)}
                  </div>
                </div>
              )}

              {/* Top modules */}
              {institution?.topModules?.length > 0 && (
                <div className="ii-section">
                  <h2 className="ii-section-title">📋 Top Modules by Submission</h2>
                  <div className="top-modules-grid">
                    {institution.topModules.map((m, i) => (
                      <div key={i} className="top-module-item">
                        <span className="tm-rank">#{i + 1}</span>
                        <span className="tm-name">{m.moduleName || m.moduleId}</span>
                        <span className="tm-count">{m.count} submissions</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── ACCREDITATION TAB ────────────────────────────────────────── */}
          {activeTab === "Accreditation" && (
            <div className="ii-accreditation">
              {/* Framework selector */}
              <div className="fw-selector">
                {["naac", "nirf", "nba"].map(fw => (
                  <button
                    key={fw}
                    className={`fw-btn ${selectedFramework === fw ? "active" : ""}`}
                    onClick={() => setSelectedFramework(fw)}
                  >
                    {fw.toUpperCase()}
                    <span className="fw-score-badge">
                      {frameScore(fw)}%
                    </span>
                  </button>
                ))}
              </div>

              {accreditation ? (
                <div className="fw-detail">
                  <AccreditationRadar
                    framework={selectedFramework.toUpperCase()}
                    criteria={frameCriteria(selectedFramework)}
                    overallScore={frameScore(selectedFramework)}
                    color={selectedFramework === "naac" ? "#6366f1" : selectedFramework === "nirf" ? "#10b981" : "#f59e0b"}
                  />

                  {/* Criterion drill-down */}
                  <div className="ii-section">
                    <h2 className="ii-section-title">Criterion Breakdown</h2>
                    <div className="criterion-list">
                      {frameCriteria(selectedFramework).map(c => (
                        <div key={c.id} className={`criterion-row ${c.status}`}>
                          <div className="cr-left">
                            <span className="cr-id" style={{ color: c.color }}>{c.id}</span>
                            <span className="cr-name">{c.name}</span>
                          </div>
                          <div className="cr-right">
                            <div className="cr-bar-track">
                              <motion.div
                                className="cr-bar-fill"
                                style={{ background: c.color || "#6366f1" }}
                                initial={{ width: 0 }}
                                animate={{ width: `${c.readinessScore ?? 0}%` }}
                                transition={{ duration: 0.8 }}
                              />
                            </div>
                            <span className="cr-pct">{c.readinessScore ?? 0}%</span>
                            <span className={`cr-status ${c.status}`}>{c.status}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Summary counts */}
                  {accreditation[selectedFramework]?.summary && (
                    <div className="fw-summary-cards">
                      {[
                        { label: "Compliant", key: "compliant", color: "#10b981", icon: "✅" },
                        { label: "Partial",   key: "partial",   color: "#f59e0b", icon: "⚡" },
                        { label: "Gaps",      key: "gaps",      color: "#ef4444", icon: "❌" },
                      ].map(({ label, key, color, icon }) => (
                        <div key={key} className="fw-summary-card" style={{ borderColor: color }}>
                          <span className="fsc-icon">{icon}</span>
                          <span className="fsc-count" style={{ color }}>
                            {accreditation[selectedFramework].summary[key] ?? 0}
                          </span>
                          <span className="fsc-label">{label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="ii-empty-state">
                  <span>🎯</span>
                  <p>Accreditation data is loading. Ensure Knowledge Base records exist.</p>
                </div>
              )}
            </div>
          )}

          {/* ── DEPARTMENTS TAB ───────────────────────────────────────────── */}
          {activeTab === "Departments" && (
            <div className="ii-departments">
              {selectedDept ? (
                <div>
                  <button className="ii-back-btn small" onClick={() => setSelectedDept(null)}>← All Departments</button>
                  <div className="ii-section" style={{ marginTop: "var(--spacing-4)" }}>
                    <h2 className="ii-section-title">🏢 {selectedDept.department}</h2>
                    <div className="dept-detail-grid">
                      <MetricCard label="Faculty" value={selectedDept.faculty} icon="👨‍🏫" color="#6366f1" />
                      <MetricCard label="Students" value={selectedDept.students} icon="🎓" color="#8b5cf6" />
                      <MetricCard label="Submission Rate" value={selectedDept.submissionRate} suffix="%" icon="📬" color="#10b981" />
                      <MetricCard label="Modules Assigned" value={selectedDept.modulesAssigned} icon="📋" color="#f59e0b" />
                      <MetricCard label="Modules Submitted" value={selectedDept.modulesSubmitted} icon="✅" color="#10b981" />
                      <MetricCard label="KB Records" value={selectedDept.knowledgeRecords} icon="🧠" color="#ec4899" />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="ii-section">
                  <div className="ii-section-header">
                    <h2 className="ii-section-title">🏢 Department Performance Benchmark</h2>
                    <p className="ii-section-subtitle">Click a department bar to drill down</p>
                  </div>
                  <DepartmentHeatmap
                    departments={departments.length > 0 ? departments : deptBreak}
                    onSelect={(d) => setSelectedDept(d)}
                  />
                </div>
              )}
            </div>
          )}

          {/* ── TRENDS TAB ───────────────────────────────────────────────── */}
          {activeTab === "Trends" && (
            <div className="ii-trends">
              <div className="ii-section">
                <div className="ii-section-header">
                  <h2 className="ii-section-title">📈 12-Month Performance Trends</h2>
                  <p className="ii-section-subtitle">Monthly snapshot of key institutional indicators</p>
                </div>

                <div className="trend-panels">
                  <div className="trend-panel">
                    <h3>Health & Submissions</h3>
                    <TrendChart
                      data={trends}
                      metrics={["institutionalHealthScore", "submissionRate"]}
                    />
                  </div>
                  <div className="trend-panel">
                    <h3>Data Quality & AI</h3>
                    <TrendChart
                      data={trends}
                      metrics={["dataQualityScore", "aiSuccessRate"]}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── INSIGHTS TAB ─────────────────────────────────────────────── */}
          {activeTab === "Insights" && (
            <div className="ii-insights">
              {!isAdmin ? (
                <div className="ii-empty-state">
                  <span>✨</span>
                  <p>Executive insights are available to administrators.</p>
                </div>
              ) : insights ? (
                <div>
                  {insights.executiveSummary && (
                    <div className="exec-summary">
                      <h3>📋 Executive Summary</h3>
                      <p>{insights.executiveSummary}</p>
                    </div>
                  )}
                  <div className="insights-grid">
                    {(insights.insights || []).map((ins, i) => (
                      <InsightCard key={i} insight={ins} index={i} />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="ii-section">
                  <p className="ii-section-subtitle" style={{ marginBottom: "var(--spacing-4)" }}>
                    AI-powered insights are generated from your institutional data. Click below to generate.
                  </p>
                  <button
                    className="ii-generate-btn"
                    onClick={async () => {
                      try {
                        const payload = {
                          institute_id: user?.instituteName || "",
                          metrics,
                          accreditation: {
                            naac: { overallScore: frameScore("naac") },
                            nirf: { overallScore: frameScore("nirf") },
                            nba: { overallScore: frameScore("nba") },
                          },
                          risk_flags: riskFlags,
                          dept_breakdown: departments.slice(0, 5),
                        };
                        const res = await backendApi.post("/api/ai/analytics/insights", payload);
                        setInsights(res.data?.data);
                      } catch (e) {
                        console.error(e);
                      }
                    }}
                  >
                    ✨ Generate AI Executive Insights
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ── DATA QUALITY TAB ─────────────────────────────────────────── */}
          {activeTab === "Data Quality" && (
            <div className="ii-quality">
              {quality ? (
                <div className="ii-section">
                  <h2 className="ii-section-title">🔍 Data Quality Monitor</h2>

                  <div className="quality-overview">
                    <MetricCard label="Total Active Records" value={quality.totalActiveRecords} icon="🗃️" color="#6366f1" />
                    <MetricCard label="Archived Records" value={quality.archivedRecords} icon="📦" color="#6b7280" />
                    <MetricCard label="Overall Quality Score" value={quality.overallQualityScore} suffix="/100" icon="✅" color="#10b981" />
                    <MetricCard label="Low-Confidence Records" value={quality.lowConfidenceCount} icon="⚠️" color="#ef4444" />
                  </div>

                  <div className="quality-meters">
                    <QualityMeter
                      label="Submission Completeness"
                      value={quality.submissionCompleteness}
                      color="#10b981"
                    />
                    <QualityMeter
                      label="Data Confidence Score"
                      value={quality.confidenceScore}
                      color="#6366f1"
                    />
                    <QualityMeter
                      label="Overall Quality Index"
                      value={quality.overallQualityScore}
                      color="#f59e0b"
                    />
                  </div>

                  {quality.dataSourceBreakdown?.length > 0 && (
                    <div className="quality-breakdown">
                      <h3>Records by Source</h3>
                      <div className="source-list">
                        {quality.dataSourceBreakdown.map((s, i) => (
                          <div key={i} className="source-row">
                            <span className="source-name">{s.source}</span>
                            <div className="source-bar-track">
                              <div
                                className="source-bar-fill"
                                style={{
                                  width: `${Math.round((s.count / quality.totalActiveRecords) * 100)}%`,
                                  background: ["#6366f1","#10b981","#f59e0b","#ec4899"][i % 4]
                                }}
                              />
                            </div>
                            <span className="source-count">{s.count.toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="ii-empty-state">
                  <span>🔍</span>
                  <p>Data quality metrics are being computed…</p>
                </div>
              )}
            </div>
          )}

        </motion.div>
      </AnimatePresence>
    </div>
  );
}
