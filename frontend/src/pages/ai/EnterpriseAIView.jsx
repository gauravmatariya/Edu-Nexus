import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  fetchSuggestions,
  fetchRecommendations,
  searchEnterprise,
  fetchInsights,
  updateInsightStatus,
  generateReport,
  fetchReportTypes,
  createBackup,
  listBackups,
  restoreBackup,
} from "../../services/api";
import "./EnterpriseAIView.css";

const TABS = {
  SEARCH: "Search",
  CHAT: "Chat",
  ANOMALIES: "Anomalies",
  PREDICTIONS: "Predictions",
  SUGGESTIONS: "Suggestions",
  REPORTS: "Reports",
  INSIGHTS: "Insights",
  BACKUP: "Backup",
};

// Animation variants for framer-motion
const containerVariants = {
  hidden: { opacity: 0, y: 15 },
  visible: { 
    opacity: 1, 
    y: 0,
    transition: { staggerChildren: 0.08, ease: "easeOut", duration: 0.4 } 
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 24 } },
};

export default function EnterpriseAIView({ user, showToast }) {
  const [activeTab, setActiveTab] = useState(TABS.SEARCH);
  const [loading, setLoading] = useState(false);
  const isAdmin = ["super_admin", "university_admin", "institute_admin", "admin"].includes(user?.role);

  // ── Search State ──
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState(null);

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
  const [predictions, setPredictions] = useState([]);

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
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isAdmin]);

  const loadAnomalies = async () => {
    setLoading(true);
    try {
      const { fetchAnomalies } = require("../../services/api");
      const res = await fetchAnomalies(user?.instituteName || "unknown");
      setAnomalies(res.anomalies || []);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  const loadPredictions = async () => {
    setLoading(true);
    try {
      const { fetchPredictions } = require("../../services/api");
      const res = await fetchPredictions(user?.instituteName || "unknown");
      setPredictions(res.predictions || []);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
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
    setLoading(true);
    try {
      const res = await searchEnterprise(searchQuery);
      setSearchResults(res.results);
    } catch (e) {
      showToast("Search failed", "error");
    }
    setLoading(false);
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
              onClick={() => { setActiveTab(tab); setSearchResults(null); }}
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
        <AnimatePresence mode="wait">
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
            <motion.div
              key="anomalies-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
            >
              {loading ? (
                <div className="ai-loading">Scanning for anomalies...</div>
              ) : anomalies.length === 0 ? (
                <div className="ai-empty-state">
                  <span className="ai-empty-icon">🛡️</span>
                  <h3>No Anomalies Detected</h3>
                  <p>Your institutional data looks clean.</p>
                </div>
              ) : (
                <div className="ai-results-grid">
                  {anomalies.map((anom) => (
                    <motion.div key={anom.anomaly_id} variants={itemVariants} className="ai-result-card">
                      <h4>{anom.category}</h4>
                      <p>{anom.description}</p>
                      <p className="ai-meta">Severity: {anom.severity}</p>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
          {activeTab === TABS.PREDICTIONS && (
            <motion.div
              key="predictions-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
            >
              {loading ? (
                <div className="ai-loading">Generating predictions...</div>
              ) : predictions.length === 0 ? (
                <div className="ai-empty-state">
                  <span className="ai-empty-icon">🔮</span>
                  <h3>No Critical Predictions</h3>
                  <p>Everything is on track.</p>
                </div>
              ) : (
                <div className="ai-results-grid">
                  {predictions.map((pred) => (
                    <motion.div key={pred.prediction_id} variants={itemVariants} className="ai-result-card">
                      <h4>{pred.target}</h4>
                      <p>{pred.forecast}</p>
                      <p className="ai-meta">Confidence: {pred.confidence}%</p>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
          {activeTab === TABS.SEARCH && (
            <motion.div
              key="search-tab"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              exit="hidden"
            >
              <motion.form variants={itemVariants} onSubmit={handleSearch} className="ai-search-form">
                <input
                  type="text"
                  placeholder="Search across users, modules, and knowledge base..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="ai-search-input"
                />
                <button type="submit" className="btn primary-btn" disabled={loading} style={{ padding: "0 28px" }}>
                  {loading ? "Searching..." : "Search"}
                </button>
              </motion.form>

              {!searchResults && recommendations.length > 0 && (
                <motion.div variants={itemVariants}>
                  <h3 style={{ marginBottom: "20px", color: "var(--text-secondary)", fontSize: "1.1rem", fontWeight: 700 }}>Recommended for you</h3>
                  <div className="ai-recs-grid">
                    {recommendations.map(rec => (
                      <div key={rec.id} className="ai-rec-card">
                        <div className="ai-rec-icon">{rec.icon}</div>
                        <h4 className="ai-rec-title">{rec.title}</h4>
                        <ul className="ai-rec-list">
                          {rec.items.slice(0, 3).map((item, i) => <li key={i}>{item.name}</li>)}
                        </ul>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {searchResults && (
                <motion.div variants={itemVariants} className="ai-cards-list">
                  {searchResults.users && searchResults.users.length > 0 && (
                    <div className="ai-search-results-section">
                      <h3 className="ai-search-results-title">Users ({searchResults.users.length})</h3>
                      <div style={{ display: "grid", gap: "8px" }}>
                        {searchResults.users.map(u => (
                          <div key={u._id} style={{ padding: "12px 16px", background: "var(--bg-secondary)", borderRadius: "8px", border: "1px solid var(--surface-border)" }}>
                            <strong style={{ color: "var(--text-primary)" }}>{u.name || u.username}</strong>
                            <span style={{ color: "var(--text-secondary)", fontSize: "0.85rem", marginLeft: "10px" }}>
                              — {u.role} ({u.department || "No Dept"})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {searchResults.knowledge && searchResults.knowledge.length > 0 && (
                    <div className="ai-search-results-section">
                      <h3 className="ai-search-results-title">Knowledge Base ({searchResults.knowledge.length})</h3>
                      <div style={{ display: "grid", gap: "8px" }}>
                        {searchResults.knowledge.map(k => (
                          <div key={k._id} style={{ padding: "16px", background: "var(--bg-secondary)", borderRadius: "8px", border: "1px solid var(--surface-border)" }}>
                            <span style={{ color: "#818cf8", fontSize: "0.8rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.5px" }}>{k.standardKey}</span>
                            <div style={{ marginTop: "6px", color: "var(--text-primary)", fontSize: "0.95rem", lineHeight: 1.5 }}>{k.value}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {searchResults.modules && searchResults.modules.length > 0 && (
                    <div className="ai-search-results-section">
                      <h3 className="ai-search-results-title">Modules ({searchResults.modules.length})</h3>
                      <div style={{ display: "grid", gap: "8px" }}>
                        {searchResults.modules.map(m => (
                          <div key={m._id} style={{ padding: "16px", background: "var(--bg-secondary)", borderRadius: "8px", border: "1px solid var(--surface-border)" }}>
                            <strong style={{ color: "var(--text-primary)", fontSize: "1rem" }}>{m.icon} {m.name}</strong>
                            <p style={{ margin: "6px 0 0 0", color: "var(--text-secondary)", fontSize: "0.88rem" }}>{m.description}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {(!searchResults.users?.length && !searchResults.knowledge?.length && !searchResults.modules?.length && !searchResults.submissions?.length) && (
                    <p style={{ color: "var(--text-secondary)", textAlign: "center", padding: "40px" }}>No results found.</p>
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
