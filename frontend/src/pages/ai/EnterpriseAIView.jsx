import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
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

const TABS = {
  SEARCH: "Search",
  SUGGESTIONS: "Suggestions",
  REPORTS: "Reports",
  INSIGHTS: "Insights",
  BACKUP: "Backup",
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
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isAdmin]);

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
    <div className="animate-fade-in" style={{ padding: "24px", maxWidth: "1200px", margin: "0 auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h2 style={{ fontSize: "28px", fontWeight: "bold", background: "linear-gradient(135deg, #818cf8, #c084fc)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
            Enterprise AI Copilot
          </h2>
          <p style={{ color: "var(--text-secondary)", marginTop: "8px" }}>Intelligent automation and insights for your institution.</p>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: "12px", marginBottom: "24px", borderBottom: "1px solid var(--surface-border)" }}>
        {Object.values(TABS).map(tab => {
          if ((tab === TABS.INSIGHTS || tab === TABS.BACKUP) && !isAdmin) return null;
          return (
            <button
              key={tab}
              onClick={() => { setActiveTab(tab); setSearchResults(null); }}
              style={{
                padding: "12px 16px",
                background: "transparent",
                border: "none",
                borderBottom: activeTab === tab ? "2px solid #818cf8" : "2px solid transparent",
                color: activeTab === tab ? "#818cf8" : "var(--text-secondary)",
                fontWeight: activeTab === tab ? "bold" : "normal",
                cursor: "pointer",
                transition: "all 0.2s"
              }}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div style={{ minHeight: "400px" }}>
        {activeTab === TABS.SEARCH && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <form onSubmit={handleSearch} style={{ display: "flex", gap: "12px", marginBottom: "24px" }}>
              <input
                type="text"
                placeholder="Search across users, modules, and knowledge base..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ flex: 1, padding: "12px 16px", borderRadius: "8px", border: "1px solid var(--surface-border)", background: "var(--bg-secondary)", color: "var(--text-primary)" }}
              />
              <button type="submit" className="btn primary-btn" disabled={loading}>
                {loading ? "Searching..." : "Search"}
              </button>
            </form>

            {!searchResults && recommendations.length > 0 && (
              <div>
                <h3 style={{ marginBottom: "16px", color: "var(--text-secondary)" }}>Recommended for you</h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: "16px" }}>
                  {recommendations.map(rec => (
                    <div key={rec.id} style={{ padding: "16px", background: "var(--bg-secondary)", borderRadius: "8px", border: "1px solid var(--surface-border)" }}>
                      <div style={{ fontSize: "20px", marginBottom: "8px" }}>{rec.icon}</div>
                      <h4 style={{ margin: "0 0 8px 0" }}>{rec.title}</h4>
                      <ul style={{ margin: 0, paddingLeft: "20px", color: "var(--text-secondary)", fontSize: "14px" }}>
                        {rec.items.slice(0,3).map((item, i) => <li key={i}>{item.name}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {searchResults && (
              <div style={{ display: "grid", gap: "24px" }}>
                {searchResults.users && searchResults.users.length > 0 && (
                  <div>
                    <h3 style={{ borderBottom: "1px solid var(--surface-border)", paddingBottom: "8px", marginBottom: "12px" }}>Users ({searchResults.users.length})</h3>
                    <div style={{ display: "grid", gap: "8px" }}>
                      {searchResults.users.map(u => (
                        <div key={u._id} style={{ padding: "12px", background: "var(--bg-secondary)", borderRadius: "6px" }}>
                          <strong>{u.name || u.username}</strong> — {u.role} ({u.department || "No Dept"})
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {searchResults.knowledge && searchResults.knowledge.length > 0 && (
                  <div>
                    <h3 style={{ borderBottom: "1px solid var(--surface-border)", paddingBottom: "8px", marginBottom: "12px" }}>Knowledge Base ({searchResults.knowledge.length})</h3>
                    <div style={{ display: "grid", gap: "8px" }}>
                      {searchResults.knowledge.map(k => (
                        <div key={k._id} style={{ padding: "12px", background: "var(--bg-secondary)", borderRadius: "6px" }}>
                          <span style={{ color: "var(--text-secondary)", fontSize: "12px" }}>{k.standardKey}</span>
                          <div style={{ marginTop: "4px" }}>{k.value}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {searchResults.modules && searchResults.modules.length > 0 && (
                  <div>
                    <h3 style={{ borderBottom: "1px solid var(--surface-border)", paddingBottom: "8px", marginBottom: "12px" }}>Modules ({searchResults.modules.length})</h3>
                    <div style={{ display: "grid", gap: "8px" }}>
                      {searchResults.modules.map(m => (
                        <div key={m._id} style={{ padding: "12px", background: "var(--bg-secondary)", borderRadius: "6px" }}>
                          <strong>{m.icon} {m.name}</strong>
                          <p style={{ margin: "4px 0 0 0", color: "var(--text-secondary)", fontSize: "14px" }}>{m.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {(!searchResults.users?.length && !searchResults.knowledge?.length && !searchResults.modules?.length && !searchResults.submissions?.length) && (
                  <p style={{ color: "var(--text-secondary)", textAlign: "center", padding: "40px" }}>No results found.</p>
                )}
              </div>
            )}
          </motion.div>
        )}

        {activeTab === TABS.SUGGESTIONS && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {loading ? <p>Loading suggestions...</p> : suggestions.length === 0 ? <p style={{ color: "var(--text-secondary)" }}>No new suggestions.</p> : (
              <div style={{ display: "grid", gap: "16px" }}>
                {suggestions.map(s => (
                  <div key={s.id} style={{ display: "flex", gap: "16px", padding: "16px", background: "var(--bg-secondary)", borderRadius: "8px", borderLeft: `4px solid ${s.priority === 'high' ? '#ef4444' : s.priority === 'medium' ? '#f59e0b' : '#3b82f6'}` }}>
                    <div style={{ fontSize: "24px" }}>{s.icon}</div>
                    <div>
                      <h4 style={{ margin: "0 0 4px 0" }}>{s.title}</h4>
                      <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "14px" }}>{s.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}

        {activeTab === TABS.REPORTS && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <div style={{ display: "flex", gap: "16px", marginBottom: "24px" }}>
              <select value={selectedReport} onChange={e => setSelectedReport(e.target.value)} style={{ padding: "10px", borderRadius: "6px", background: "var(--bg-secondary)", color: "white", border: "1px solid var(--surface-border)" }}>
                {Object.entries(reportTypes).map(([key, type]) => (
                  <option key={key} value={key}>{type.name}</option>
                ))}
              </select>
              <button onClick={handleGenerateReport} className="btn primary-btn" disabled={loading || !selectedReport}>
                {loading ? "Generating..." : "Generate AI Report"}
              </button>
            </div>

            {reportResult && (
              <div style={{ background: "var(--bg-secondary)", padding: "24px", borderRadius: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "24px", borderBottom: "1px solid var(--surface-border)", paddingBottom: "16px" }}>
                  <h3 style={{ margin: 0 }}>{reportResult.name}</h3>
                  <span style={{ color: "var(--text-secondary)" }}>Generated: {new Date(reportResult.generatedAt).toLocaleString()}</span>
                </div>
                <div style={{ display: "grid", gap: "24px" }}>
                  {reportResult.sections.map(sec => (
                    <div key={sec.id}>
                      <h4 style={{ display: "flex", alignItems: "center", gap: "8px", color: "#818cf8" }}>
                        <span>{sec.icon}</span> {sec.title}
                        <span style={{ background: "rgba(255,255,255,0.1)", padding: "2px 8px", borderRadius: "12px", fontSize: "12px" }}>{sec.count}</span>
                      </h4>
                      {/* Simple preview for some sections */}
                      {sec.id === 'departments' && sec.data.map(d => (
                        <div key={d.department} style={{ display: "flex", justifyContent: "space-between", padding: "8px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                          <span>{d.department}</span>
                          <span style={{ color: "var(--text-secondary)", fontSize: "14px" }}>{d.faculty} Faculty, {d.students} Students</span>
                        </div>
                      ))}
                      {sec.id === 'submissions' && (
                        <div style={{ display: "flex", gap: "24px", marginTop: "12px" }}>
                          <div><div style={{ fontSize: "24px", fontWeight: "bold", color: "#10b981" }}>{sec.data.submitted}</div><div style={{ fontSize: "12px", color: "var(--text-secondary)" }}>Submitted</div></div>
                          <div><div style={{ fontSize: "24px", fontWeight: "bold", color: "#f59e0b" }}>{sec.data.inProgress}</div><div style={{ fontSize: "12px", color: "var(--text-secondary)" }}>In Progress</div></div>
                          <div><div style={{ fontSize: "24px", fontWeight: "bold", color: "#ef4444" }}>{sec.data.pending}</div><div style={{ fontSize: "12px", color: "var(--text-secondary)" }}>Pending</div></div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}

        {activeTab === TABS.INSIGHTS && isAdmin && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {loading ? <p>Loading insights...</p> : insights.length === 0 ? <p style={{ color: "var(--text-secondary)" }}>No open background insights.</p> : (
              <div style={{ display: "grid", gap: "16px" }}>
                {insights.map(i => (
                  <div key={i._id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px", background: "var(--bg-secondary)", borderRadius: "8px", borderLeft: `4px solid ${i.severity === 'critical' ? '#ef4444' : i.severity === 'warning' ? '#f59e0b' : '#3b82f6'}` }}>
                    <div>
                      <h4 style={{ margin: "0 0 4px 0" }}>{i.title}</h4>
                      <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "14px" }}>{i.description}</p>
                    </div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button className="btn small-btn" onClick={() => handleInsightAction(i._id, 'dismissed')}>Dismiss</button>
                      <button className="btn primary-btn small-btn" onClick={() => handleInsightAction(i._id, 'resolved')}>Resolve</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}

        {activeTab === TABS.BACKUP && isAdmin && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <div style={{ marginBottom: "24px" }}>
              <button onClick={handleCreateBackup} className="btn primary-btn" disabled={loading}>
                {loading ? "Creating Backup..." : "Create New Snapshot"}
              </button>
            </div>
            
            {loading && backups.length === 0 ? <p>Loading backups...</p> : (
              <table style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--surface-border)" }}>
                    <th style={{ padding: "12px", color: "var(--text-secondary)" }}>Filename</th>
                    <th style={{ padding: "12px", color: "var(--text-secondary)" }}>Size</th>
                    <th style={{ padding: "12px", color: "var(--text-secondary)" }}>Date</th>
                    <th style={{ padding: "12px", color: "var(--text-secondary)" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map(b => (
                    <tr key={b.filename} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                      <td style={{ padding: "12px" }}>{b.filename}</td>
                      <td style={{ padding: "12px" }}>{(b.size / 1024).toFixed(1)} KB</td>
                      <td style={{ padding: "12px" }}>{new Date(b.createdAt).toLocaleString()}</td>
                      <td style={{ padding: "12px" }}>
                        <button className="btn small-btn cancel-btn" onClick={() => handleRestoreBackup(b.filename)}>Restore</button>
                      </td>
                    </tr>
                  ))}
                  {backups.length === 0 && (
                    <tr>
                      <td colSpan="4" style={{ padding: "24px", textAlign: "center", color: "var(--text-secondary)" }}>No backups found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </motion.div>
        )}
      </div>
    </div>
  );
}
