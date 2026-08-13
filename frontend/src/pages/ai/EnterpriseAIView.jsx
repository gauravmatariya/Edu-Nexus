import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import axios from "axios";
import {
  fetchSuggestions,
  fetchRecommendations,
  fetchInsights,
  updateInsightStatus,
  generateReport,
  fetchReportTypes,
  createBackup,
  listBackups,
  restoreBackup,
} from "../../services/api";
import { useSemanticSearch } from "../../hooks/useSemanticSearch";
import "./EnterpriseAIView.css";

const TABS = {
  SEARCH: "Search",
  CHAT: "Chat",
  ANOMALIES: "Anomalies",
  PREDICTIONS: "Predictions",
  ACCREDITATION: "Accreditation",
  SUGGESTIONS: "Suggestions",
  REPORTS: "Reports",
  INSIGHTS: "Insights",
  BACKUP: "Backup",
};

const SEVERITY_COLORS = {
  Critical: { bg: "rgba(239,68,68,0.12)",  border: "#ef4444", text: "#fca5a5" },
  High:     { bg: "rgba(249,115,22,0.12)", border: "#f97316", text: "#fdba74" },
  Medium:   { bg: "rgba(234,179,8,0.12)",  border: "#eab308", text: "#fde047" },
  Low:      { bg: "rgba(34,197,94,0.12)",  border: "#22c55e", text: "#86efac" },
};

const READINESS_COLOR = (score) =>
  score >= 70 ? "#22c55e" : score >= 40 ? "#eab308" : score >= 15 ? "#f97316" : "#ef4444";

// ⚡ Animation variants — snappy stagger (30ms) + fast spring
const containerVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: { 
    opacity: 1, 
    y: 0,
    transition: { staggerChildren: 0.03, ease: "easeOut", duration: 0.2 } 
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 420, damping: 30 } },
};

export default function EnterpriseAIView({ user, showToast }) {
  const [activeTab, setActiveTab] = useState(TABS.SEARCH);
  const [loading, setLoading] = useState(false);
  const isAdmin = ["super_admin", "university_admin", "institute_admin", "admin"].includes(user?.role);

  // ── Semantic Search ──
  const [searchQuery, setSearchQuery] = useState("");
  const { results: semanticResults, loading: searchLoading, expandedTerms, searchMethod, search: doSemanticSearch, clearResults } = useSemanticSearch();

  // ── Recommendations & Suggestions ──
  const [recommendations, setRecommendations] = useState([]);
  const [suggestions, setSuggestions] = useState([]);

  // ── Insights ──
  const [insights, setInsights] = useState([]);

  // ── Reports ──
  const [reportTypes, setReportTypes] = useState({});
  const [selectedReport, setSelectedReport] = useState("");
  const [reportResult, setReportResult] = useState(null);

  // ── Backup ──
  const [backups, setBackups] = useState([]);

  // ── Anomalies & Predictions ──
  const [anomalies, setAnomalies] = useState([]);
  const [expandedAnomaly, setExpandedAnomaly] = useState(null);
  const [predictions, setPredictions] = useState([]);

  // ── Accreditation Readiness ──
  const [accReport, setAccReport] = useState(null);
  const [accLoading, setAccLoading] = useState(false);
  const [accFramework, setAccFramework] = useState("naac");

  useEffect(() => {
    if (activeTab === TABS.SUGGESTIONS) {
      loadSuggestions();
    } else if (activeTab === TABS.INSIGHTS && isAdmin) {
      loadInsights();
    } else if (activeTab === TABS.REPORTS) {
      loadReportTypes();
    } else if (activeTab === TABS.BACKUP && isAdmin) {
      loadBackups();
    } else if (activeTab === TABS.SEARCH) {
      loadRecommendations();
    } else if (activeTab === TABS.ANOMALIES) {
      loadAnomalies();
    } else if (activeTab === TABS.PREDICTIONS) {
      loadPredictions();
    } else if (activeTab === TABS.ACCREDITATION && isAdmin) {
      loadAccreditation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isAdmin]);

  const loadAnomalies = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await axios.get("/api/ai/anomalies?scan=false", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAnomalies(res.data.anomalies || []);
    } catch (e) {
      showToast("Failed to load anomalies", "error");
    }
    setLoading(false);
  };

  const scanAnomalies = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await axios.get("/api/ai/anomalies?scan=true", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAnomalies(res.data.anomalies || []);
      showToast(`Scan complete — ${res.data.anomalies?.length || 0} anomalies found`, "success");
    } catch (e) {
      showToast("Scan failed", "error");
    }
    setLoading(false);
  };

  const loadPredictions = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await axios.get("/api/ai/predictions", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setPredictions(res.data.predictions || []);
    } catch (e) {
      showToast("Failed to load predictions", "error");
    }
    setLoading(false);
  };

  const loadAccreditation = async () => {
    setAccLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await axios.get("/api/ai/accreditation-readiness?frameworks=NAAC,NIRF,NBA", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAccReport(res.data.report || null);
    } catch (e) {
      showToast("Failed to load accreditation report", "error");
    }
    setAccLoading(false);
  };

  const loadSuggestions = async () => {
    setLoading(true);
    try {
      const res = await fetchSuggestions();
      setSuggestions(res.suggestions || []);
    } catch (e) {
      showToast("Failed to load suggestions", "error");
    }
    setLoading(false);
  };

  const loadRecommendations = async () => {
    try {
      const res = await fetchRecommendations();
      setRecommendations(res.recommendations || []);
    } catch (e) {
      console.error(e);
    }
  };

  const loadInsights = async () => {
    setLoading(true);
    try {
      const res = await fetchInsights();
      setInsights(res.insights || []);
    } catch (e) {
      showToast("Failed to load insights", "error");
    }
    setLoading(false);
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim() || searchQuery.trim().length < 2) {
      showToast("Query must be at least 2 characters", "info");
      return;
    }
    await doSemanticSearch(searchQuery);
  };

  const handleInsightAction = async (id, status) => {
    try {
      await updateInsightStatus(id, status);
      showToast("Insight updated", "success");
      loadInsights();
    } catch (e) {
      showToast("Update failed", "error");
    }
  };

  const loadReportTypes = async () => {
    try {
      const res = await fetchReportTypes();
      setReportTypes(res.types || {});
      if (Object.keys(res.types || {}).length > 0) {
        setSelectedReport(Object.keys(res.types)[0]);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleGenerateReport = async () => {
    if (!selectedReport) return;
    setLoading(true);
    try {
      const res = await generateReport(selectedReport);
      setReportResult(res.report);
      showToast("Report generated", "success");
    } catch (e) {
      showToast("Failed to generate report", "error");
    }
    setLoading(false);
  };

  const loadBackups = async () => {
    setLoading(true);
    try {
      const res = await listBackups();
      setBackups(res.backups || []);
    } catch (e) {
      showToast("Failed to load backups", "error");
    }
    setLoading(false);
  };

  const handleCreateBackup = async () => {
    setLoading(true);
    try {
      await createBackup();
      showToast("Backup created successfully", "success");
      loadBackups();
    } catch (e) {
      showToast("Backup failed", "error");
    }
    setLoading(false);
  };

  const handleRestoreBackup = async (filename) => {
    if (!window.confirm(`Are you sure you want to restore ${filename}? This is an additive restore.`)) return;
    setLoading(true);
    try {
      const res = await restoreBackup(filename);
      showToast(`Restored ${res.restoredKB} KB records and ${res.restoredTemplates} templates.`, "success");
    } catch (e) {
      showToast("Restore failed", "error");
    }
    setLoading(false);
  };

  return (
    <div className="ai-copilot-container ai-animate-fade">
      {/* Header */}
      <div className="ai-header-section">
        <div>
          <h2 className="ai-header-title">Enterprise AI Copilot</h2>
          <p className="ai-header-subtitle">Intelligent automation and insights for your institution.</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="ai-tabs-nav">
        {Object.values(TABS).map(tab => {
          if ((tab === TABS.INSIGHTS || tab === TABS.BACKUP) && !isAdmin) return null;
          return (
            <button
              key={tab}
              onClick={() => { setActiveTab(tab); }}
              className={`ai-tab-btn ${activeTab === tab ? "active" : ""}`}
            >
              {tab}
              {activeTab === tab && (
                <motion.span
                  layoutId="activeAiTabBorder"
                  style={{
                    position: "absolute",
                    bottom: -2,
                    left: 0,
                    right: 0,
                    height: 2,
                    background: "#818cf8",
                  }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Content Panels */}
      <div style={{ minHeight: "400px" }}>
        {/* mode="sync" = exit+enter run simultaneously — ~2x faster perceived tab switch */}
        <AnimatePresence mode="sync">
          {activeTab === TABS.CHAT && (
            <motion.div
              key="chat-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
            >
              <div className="ai-empty-state">
                <span className="ai-empty-icon">💬</span>
                <h3>AI Chat Assistant</h3>
                <p>Use the floating Copilot button on the right to start a conversation.</p>
              </div>
            </motion.div>
          )}
          {activeTab === TABS.ANOMALIES && (
            <motion.div key="anomalies-tab" variants={containerVariants} initial="hidden" animate="visible" exit="hidden">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <h3 style={{ color: "var(--text-secondary)", fontSize: "1rem", fontWeight: 700 }}>
                  {anomalies.length} Anomal{anomalies.length === 1 ? "y" : "ies"} Detected
                </h3>
                <button className="btn primary-btn" onClick={scanAnomalies} disabled={loading}
                  style={{ padding: "8px 18px", fontSize: "0.82rem" }}>
                  {loading ? "Scanning..." : "🔍 Run Full Scan"}
                </button>
              </div>
              {loading ? (
                <div className="ai-loading">Scanning all institutional data…</div>
              ) : anomalies.length === 0 ? (
                <div className="ai-empty-state">
                  <span className="ai-empty-icon">🛡️</span>
                  <h3>No Anomalies Detected</h3>
                  <p>Your institutional data is clean. Run a full scan to check.</p>
                </div>
              ) : (
                <div className="ai-cards-list">
                  {anomalies.map((anom) => {
                    const cfg = SEVERITY_COLORS[anom.severity] || SEVERITY_COLORS.Low;
                    const isExp = expandedAnomaly === anom.anomaly_id;
                    return (
                      <motion.div key={anom.anomaly_id} variants={itemVariants}
                        style={{ background: cfg.bg, border: `1px solid ${cfg.border}`, borderRadius: 12, overflow: "hidden" }}>
                        <div style={{ padding: "14px 16px", cursor: "pointer" }}
                          onClick={() => setExpandedAnomaly(isExp ? null : anom.anomaly_id)}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                            <div>
                              <span style={{ fontSize: "0.68rem", fontWeight: 800, textTransform: "uppercase",
                                letterSpacing: "0.8px", color: cfg.text }}>{anom.category?.replace(/_/g, " ")}</span>
                              <p style={{ margin: "6px 0 0", color: "var(--text-primary)", fontWeight: 600, fontSize: "0.88rem" }}>
                                {anom.description}
                              </p>
                            </div>
                            <span style={{ padding: "3px 10px", borderRadius: 20, background: cfg.border + "22",
                              color: cfg.text, fontSize: "0.72rem", fontWeight: 700, flexShrink: 0, marginLeft: 12 }}>
                              {anom.severity}
                            </span>
                          </div>
                        </div>
                        <AnimatePresence>
                          {isExp && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
                              style={{ borderTop: `1px solid ${cfg.border}30`, padding: "14px 16px" }}>
                              {anom.explanation && (
                                <div style={{ marginBottom: 12 }}>
                                  <div style={{ fontSize: "0.7rem", fontWeight: 800, textTransform: "uppercase",
                                    letterSpacing: "0.7px", color: "var(--text-secondary)", marginBottom: 4 }}>Why this is unusual</div>
                                  <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-primary)", lineHeight: 1.5 }}>
                                    {anom.explanation}
                                  </p>
                                </div>
                              )}
                              {anom.investigation_steps?.length > 0 && (
                                <div>
                                  <div style={{ fontSize: "0.7rem", fontWeight: 800, textTransform: "uppercase",
                                    letterSpacing: "0.7px", color: "var(--text-secondary)", marginBottom: 6 }}>Investigation Steps</div>
                                  <ol style={{ margin: 0, paddingLeft: 18 }}>
                                    {anom.investigation_steps.map((step, i) => (
                                      <li key={i} style={{ fontSize: "0.82rem", color: "var(--text-primary)",
                                        marginBottom: 4, lineHeight: 1.4 }}>{step}</li>
                                    ))}
                                  </ol>
                                </div>
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === TABS.PREDICTIONS && (
            <motion.div key="predictions-tab" variants={containerVariants} initial="hidden" animate="visible" exit="hidden">
              {loading ? (
                <div className="ai-loading">Running predictive analysis…</div>
              ) : predictions.length === 0 ? (
                <div className="ai-empty-state">
                  <span className="ai-empty-icon">🔮</span>
                  <h3>No Critical Predictions</h3>
                  <p>All forecasts look stable.</p>
                </div>
              ) : (
                <div className="ai-cards-list">
                  {predictions.map((pred) => {
                    const urgency = pred.mitigation_urgency || "medium";
                    const urgencyColor = urgency === "critical" || urgency === "high" ? "#ef4444"
                      : urgency === "medium" ? "#eab308" : "#22c55e";
                    return (
                      <motion.div key={pred.prediction_id} variants={itemVariants}
                        style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)",
                          borderRadius: 12, padding: "16px", borderLeft: `3px solid ${urgencyColor}` }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                          <span style={{ fontSize: "0.68rem", fontWeight: 800, textTransform: "uppercase",
                            letterSpacing: "0.8px", color: urgencyColor }}>
                            {pred.target?.replace(/_/g, " ")}
                          </span>
                          <span style={{ fontSize: "0.75rem", fontWeight: 700, color: urgencyColor }}>
                            {pred.confidence}% confidence
                          </span>
                        </div>
                        <p style={{ margin: "0 0 8px", fontWeight: 600, color: "var(--text-primary)", fontSize: "0.88rem" }}>
                          {pred.forecast}
                        </p>
                        <p style={{ margin: "0 0 10px", fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                          {pred.reasoning}
                        </p>
                        {pred.recommended_action && (
                          <div style={{ padding: "8px 12px", background: urgencyColor + "11", borderRadius: 8,
                            fontSize: "0.8rem", color: "var(--text-primary)", fontWeight: 500 }}>
                            💡 {pred.recommended_action}
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === TABS.ACCREDITATION && isAdmin && (
            <motion.div key="accreditation-tab" variants={containerVariants} initial="hidden" animate="visible" exit="hidden">
              {accLoading ? (
                <div className="ai-loading">Computing accreditation readiness…</div>
              ) : !accReport ? (
                <div className="ai-empty-state">
                  <span className="ai-empty-icon">🎓</span>
                  <h3>No Accreditation Data</h3>
                  <p>Click the button above to compute readiness scores.</p>
                  <button className="btn primary-btn" onClick={loadAccreditation} style={{ marginTop: 16 }}>
                    Compute Now
                  </button>
                </div>
              ) : (
                <div>
                  {/* Framework Selector */}
                  <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
                    {["naac", "nirf", "nba"].filter(fw => accReport[fw]).map(fw => (
                      <button key={fw} onClick={() => setAccFramework(fw)}
                        style={{ padding: "6px 16px", borderRadius: 20, border: "1px solid",
                          borderColor: accFramework === fw ? "#818cf8" : "var(--surface-border)",
                          background: accFramework === fw ? "rgba(129,140,248,0.15)" : "transparent",
                          color: accFramework === fw ? "#c7d2fe" : "var(--text-secondary)",
                          fontWeight: 700, fontSize: "0.8rem", cursor: "pointer", textTransform: "uppercase",
                          letterSpacing: "0.5px" }}>
                        {fw.toUpperCase()}
                      </button>
                    ))}
                  </div>

                  {accReport[accFramework] && (() => {
                    const fw = accReport[accFramework];
                    return (
                      <div>
                        {/* Overall Score */}
                        <motion.div variants={itemVariants}
                          style={{ display: "flex", alignItems: "center", gap: 20, padding: "20px 24px",
                            background: "var(--bg-secondary)", borderRadius: 14,
                            border: "1px solid var(--surface-border)", marginBottom: 20 }}>
                          <div style={{ textAlign: "center" }}>
                            <div style={{ fontSize: "2.8rem", fontWeight: 800, letterSpacing: "-2px",
                              color: READINESS_COLOR(fw.overall_score) }}>
                              {fw.overall_score}%
                            </div>
                            <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", textTransform: "capitalize" }}>
                              {fw.readiness_level}
                            </div>
                          </div>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase",
                              letterSpacing: "0.7px", color: "var(--text-secondary)", marginBottom: 8 }}>
                              {accFramework.toUpperCase()} Overall Score
                            </div>
                            <div style={{ height: 8, background: "rgba(255,255,255,0.07)", borderRadius: 99, overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${fw.overall_score}%`,
                                background: `linear-gradient(90deg, ${READINESS_COLOR(fw.overall_score)}, ${READINESS_COLOR(fw.overall_score)}88)`,
                                borderRadius: 99, transition: "width 1s ease" }} />
                            </div>
                            <div style={{ marginTop: 8, fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                              {fw.total_modules} modules · {fw.total_records} records · {fw.gaps?.length || 0} gaps
                            </div>
                          </div>
                        </motion.div>

                        {/* Criteria Grid */}
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                          {Object.entries(fw.criteria || {}).map(([criterion, data]) => (
                            <motion.div key={criterion} variants={itemVariants}
                              style={{ padding: "12px 14px", background: "var(--bg-secondary)",
                                border: `1px solid ${READINESS_COLOR(data.score)}33`,
                                borderRadius: 10 }}>
                              <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--text-secondary)",
                                marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.4px" }}>
                                {criterion.replace(/_/g, " ")}
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <div style={{ flex: 1, height: 4, background: "rgba(255,255,255,0.06)", borderRadius: 99, overflow: "hidden" }}>
                                  <div style={{ height: "100%", width: `${data.score}%`,
                                    background: READINESS_COLOR(data.score), borderRadius: 99, transition: "width 0.8s ease" }} />
                                </div>
                                <span style={{ fontSize: "0.78rem", fontWeight: 700, color: READINESS_COLOR(data.score), flexShrink: 0 }}>
                                  {data.score}%
                                </span>
                              </div>
                              <span style={{ fontSize: "0.68rem", color: "var(--text-secondary)", textTransform: "capitalize" }}>
                                {data.status}
                              </span>
                            </motion.div>
                          ))}
                        </div>

                        {/* Gaps */}
                        {fw.gaps?.length > 0 && (
                          <motion.div variants={itemVariants} style={{ marginTop: 20 }}>
                            <h4 style={{ color: "#ef4444", marginBottom: 12, fontSize: "0.9rem" }}>
                              ⚠ {fw.gaps.length} Critical Gap{fw.gaps.length > 1 ? "s" : ""} Requiring Action
                            </h4>
                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                              {fw.gaps.map(gap => (
                                <div key={gap.criterion} style={{ padding: "12px 14px",
                                  background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)",
                                  borderRadius: 10 }}>
                                  <div style={{ fontWeight: 700, fontSize: "0.82rem", color: "#fca5a5", marginBottom: 4 }}>
                                    {gap.criterion?.replace(/_/g, " ")} ({gap.score}%)
                                  </div>
                                  <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-secondary)", lineHeight: 1.4 }}>
                                    {gap.recommended_action}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </motion.div>
          )}
          {activeTab === TABS.SEARCH && (
            <motion.div key="search-tab" variants={containerVariants} initial="hidden" animate="visible" exit="hidden">
              <motion.form variants={itemVariants} onSubmit={handleSearch} className="ai-search-form">
                <input
                  type="text"
                  placeholder="Semantic search — e.g. 'research publications', 'placement data'..."
                  value={searchQuery}
                  onChange={e => { setSearchQuery(e.target.value); if (!e.target.value) clearResults(); }}
                  className="ai-search-input"
                />
                <button type="submit" className="btn primary-btn" disabled={searchLoading} style={{ padding: "0 28px" }}>
                  {searchLoading ? "Searching..." : "Search"}
                </button>
              </motion.form>

              {/* Expanded terms badge row */}
              {expandedTerms.length > 0 && (
                <motion.div variants={itemVariants}
                  style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
                  <span style={{ fontSize: "0.72rem", color: "var(--text-secondary)", fontWeight: 600 }}>AI expanded:</span>
                  {expandedTerms.map(t => (
                    <span key={t} style={{ padding: "2px 8px", borderRadius: 20, background: "rgba(129,140,248,0.12)",
                      color: "#a5b4fc", fontSize: "0.72rem", fontWeight: 600 }}>{t}</span>
                  ))}
                  {searchMethod === "keyword_fallback" && (
                    <span style={{ padding: "2px 8px", borderRadius: 20, background: "rgba(234,179,8,0.12)",
                      color: "#fde047", fontSize: "0.72rem", fontWeight: 600 }}>Keyword fallback</span>
                  )}
                </motion.div>
              )}

              {!semanticResults && recommendations.length > 0 && (
                <motion.div variants={itemVariants}>
                  <h3 style={{ marginBottom: "20px", color: "var(--text-secondary)", fontSize: "1.1rem", fontWeight: 700 }}>Recommended for you</h3>
                  <div className="ai-recs-grid">
                    {recommendations.map(rec => (
                      <div key={rec.id} className="ai-rec-card">
                        <div className="ai-rec-icon">{rec.icon}</div>
                        <h4 className="ai-rec-title">{rec.title}</h4>
                        <ul className="ai-rec-list">
                          {(rec.items || []).slice(0, 3).map((item, i) => <li key={i}>{item.name || item}</li>)}
                        </ul>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {semanticResults && (
                <motion.div variants={itemVariants} className="ai-cards-list">
                  {semanticResults.length === 0 ? (
                    <p style={{ color: "var(--text-secondary)", textAlign: "center", padding: "40px" }}>No results found.</p>
                  ) : (
                    semanticResults.map((r, idx) => (
                      <div key={r.id || idx}
                        style={{ padding: "14px 16px", background: "var(--bg-secondary)",
                          borderRadius: 10, border: "1px solid var(--surface-border)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                          <span style={{ fontSize: "0.7rem", fontWeight: 800, textTransform: "uppercase",
                            letterSpacing: "0.7px", color: "#818cf8" }}>{r.type?.replace(/_/g, " ")}</span>
                          <span style={{ fontSize: "0.72rem", color: "var(--text-secondary)" }}>
                            {Math.round((r.score || 0) * 100)}% match
                          </span>
                        </div>
                        <p style={{ margin: "0 0 6px", fontWeight: 600, color: "var(--text-primary)", fontSize: "0.9rem" }}>
                          {r.name}
                        </p>
                        {r.snippet && (
                          <p style={{ margin: "0 0 6px", fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                            {r.snippet}
                          </p>
                        )}
                        {r.relevance_explanation && (
                          <p style={{ margin: 0, fontSize: "0.75rem", color: "#a5b4fc", fontStyle: "italic" }}>
                            {r.relevance_explanation}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </motion.div>
              )}
            </motion.div>
          )}

          {activeTab === TABS.SUGGESTIONS && (
            <motion.div
              key="suggestions-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
              className="ai-cards-list"
            >
              {loading ? (
                <p style={{ color: "var(--text-secondary)" }}>Loading suggestions...</p>
              ) : suggestions.length === 0 ? (
                <p style={{ color: "var(--text-secondary)" }}>No new suggestions.</p>
              ) : (
                suggestions.map((s, idx) => (
                  <motion.div
                    key={s.id || idx}
                    variants={itemVariants}
                    className={`ai-item-card priority-${s.priority || "medium"}`}
                  >
                    <div className="ai-item-icon">{s.icon || "💡"}</div>
                    <div className="ai-item-content">
                      <h4 className="ai-item-title">{s.title}</h4>
                      <p className="ai-item-desc">{s.description}</p>
                    </div>
                  </motion.div>
                ))
              )}
            </motion.div>
          )}

          {activeTab === TABS.REPORTS && (
            <motion.div
              key="reports-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
            >
              <motion.div variants={itemVariants} className="ai-reports-control">
                <select value={selectedReport} onChange={e => setSelectedReport(e.target.value)} className="ai-select">
                  {Object.entries(reportTypes).map(([key, type]) => (
                    <option key={key} value={key}>{type.name}</option>
                  ))}
                </select>
                <button onClick={handleGenerateReport} className="btn primary-btn" disabled={loading || !selectedReport} style={{ height: "46px" }}>
                  {loading ? "Generating..." : "Generate AI Report"}
                </button>
              </motion.div>

              {reportResult && (
                <motion.div variants={itemVariants} className="ai-report-view">
                  <div className="ai-report-header">
                    <h3 className="ai-report-title">{reportResult.name}</h3>
                    <span className="ai-report-date">Generated: {new Date(reportResult.generatedAt).toLocaleString()}</span>
                  </div>
                  <div className="ai-report-grid">
                    {reportResult.sections.map(sec => (
                      <div key={sec.id}>
                        <h4 className="ai-report-section-title">
                          <span>{sec.icon}</span> {sec.title}
                          <span className="ai-section-count">{sec.count}</span>
                        </h4>
                        {sec.id === 'departments' && sec.data.map((d, i) => (
                          <div key={i} className="ai-dept-row">
                            <span>{d.department}</span>
                            <span style={{ color: "var(--text-secondary)", fontWeight: 600 }}>
                              {d.faculty} Faculty, {d.students} Students
                            </span>
                          </div>
                        ))}
                        {sec.id === 'submissions' && (
                          <div className="ai-submission-stats">
                            <div>
                              <div className="ai-stat-item-num" style={{ color: "#10b981" }}>{sec.data.submitted}</div>
                              <div className="ai-stat-item-lbl">Submitted</div>
                            </div>
                            <div>
                              <div className="ai-stat-item-num" style={{ color: "#f59e0b" }}>{sec.data.inProgress}</div>
                              <div className="ai-stat-item-lbl">In Progress</div>
                            </div>
                            <div>
                              <div className="ai-stat-item-num" style={{ color: "#ef4444" }}>{sec.data.pending}</div>
                              <div className="ai-stat-item-lbl">Pending</div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </motion.div>
          )}

          {activeTab === TABS.INSIGHTS && isAdmin && (
            <motion.div
              key="insights-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
              className="ai-cards-list"
            >
              {loading ? (
                <p style={{ color: "var(--text-secondary)" }}>Loading insights...</p>
              ) : insights.length === 0 ? (
                <p style={{ color: "var(--text-secondary)" }}>No open background insights.</p>
              ) : (
                insights.map(i => (
                  <motion.div
                    key={i._id}
                    variants={itemVariants}
                    className={`ai-item-card priority-${i.severity === 'critical' ? 'high' : i.severity === 'warning' ? 'medium' : 'low'}`}
                  >
                    <div className="ai-item-icon">⚡</div>
                    <div className="ai-item-content">
                      <h4 className="ai-item-title">{i.title}</h4>
                      <p className="ai-item-desc">{i.description}</p>
                    </div>
                    <div className="ai-item-actions">
                      <button className="btn small-btn" onClick={() => handleInsightAction(i._id, 'dismissed')} style={{ background: "transparent", border: "1px solid var(--surface-border)" }}>Dismiss</button>
                      <button className="btn primary-btn small-btn" onClick={() => handleInsightAction(i._id, 'resolved')}>Resolve</button>
                    </div>
                  </motion.div>
                ))
              )}
            </motion.div>
          )}

          {activeTab === TABS.BACKUP && isAdmin && (
            <motion.div
              key="backup-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
            >
              <motion.div variants={itemVariants} style={{ marginBottom: "24px" }}>
                <button onClick={handleCreateBackup} className="btn primary-btn" disabled={loading}>
                  {loading ? "Creating Backup..." : "Create New Snapshot"}
                </button>
              </motion.div>
              
              {loading && backups.length === 0 ? (
                <p style={{ color: "var(--text-secondary)" }}>Loading backups...</p>
              ) : (
                <motion.div variants={itemVariants} style={{ overflowX: "auto" }}>
                  <table className="ai-table">
                    <thead>
                      <tr>
                        <th>Filename</th>
                        <th>Size</th>
                        <th>Date</th>
                        <th style={{ textAlign: "right" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backups.map(b => (
                        <tr key={b.filename}>
                          <td style={{ fontWeight: 600 }}>{b.filename}</td>
                          <td>{(b.size / 1024).toFixed(1)} KB</td>
                          <td style={{ color: "var(--text-secondary)" }}>{new Date(b.createdAt).toLocaleString()}</td>
                          <td style={{ textAlign: "right" }}>
                            <button className="btn small-btn cancel-btn" onClick={() => handleRestoreBackup(b.filename)}>Restore</button>
                          </td>
                        </tr>
                      ))}
                      {backups.length === 0 && (
                        <tr>
                          <td colSpan="4" style={{ padding: "32px", textAlign: "center", color: "var(--text-secondary)" }}>
                            No backups found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </motion.div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
