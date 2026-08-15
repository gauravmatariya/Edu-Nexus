import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import axios from 'axios';
import './AIAssistPanel.css';

// ── Icons (SVG inline for zero-dependency) ────────────────────────────────────
const SparkleIcon  = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L13.5 8.5L20 10L13.5 11.5L12 18L10.5 11.5L4 10L10.5 8.5Z"/></svg>;
const CloseIcon    = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const RefreshIcon  = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>;
const ChevronIcon  = ({ open }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
    style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>
    <polyline points="6 9 12 15 18 9"/>
  </svg>
);

const PRIORITY_CONFIG = {
  Critical: { color: '#ef4444', bg: 'rgba(239,68,68,0.1)', label: '🔴 Critical' },
  High:     { color: '#f97316', bg: 'rgba(249,115,22,0.1)', label: '🟠 High' },
  Medium:   { color: '#eab308', bg: 'rgba(234,179,8,0.1)',  label: '🟡 Medium' },
  Low:      { color: '#22c55e', bg: 'rgba(34,197,94,0.1)',  label: '🟢 Low' },
};

const CATEGORY_ICONS = {
  'Missing Information': '📋',
  'Process Improvement': '⚡',
  'Compliance Risk':     '🛡️',
  'Data Quality':        '📊',
  'Accreditation Gap':   '🎓',
};

// ── Panel Trigger Button ──────────────────────────────────────────────────────
function PanelTrigger({ hasAlerts, onClick, isOpen }) {
  return (
    <motion.button
      id="ai-assist-panel-trigger"
      className={`ai-assist-trigger ${isOpen ? 'open' : ''}`}
      onClick={onClick}
      whileHover={{ scale: 1.06 }}
      whileTap={{ scale: 0.94 }}
      title="AI Institutional Assistant"
      aria-label="Open AI Assistant Panel"
    >
      <span className="ai-assist-trigger-icon"><SparkleIcon /></span>
      <span className="ai-assist-trigger-label">AI Assist</span>
      {hasAlerts && <span className="ai-assist-badge" aria-label="New AI alerts" />}
    </motion.button>
  );
}

// ── Individual Recommendation Card ───────────────────────────────────────────
function RecommendationCard({ rec, onDismiss }) {
  const [expanded, setExpanded] = useState(false);
  const cfg = PRIORITY_CONFIG[rec.priority] || PRIORITY_CONFIG.Low;
  const icon = CATEGORY_ICONS[rec.category] || '💡';

  return (
    <motion.div
      className="ai-assist-rec-card"
      style={{ '--card-border': cfg.color, '--card-bg': cfg.bg }}
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 20 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28 }}
    >
      <div className="ai-assist-rec-header" onClick={() => setExpanded(v => !v)}>
        <span className="ai-assist-rec-icon">{icon}</span>
        <div className="ai-assist-rec-meta">
          <div className="ai-assist-rec-title">{rec.reason}</div>
          <span className="ai-assist-rec-priority" style={{ color: cfg.color }}>
            {cfg.label}
          </span>
        </div>
        <button
          className="ai-assist-rec-expand"
          aria-label={expanded ? 'Collapse' : 'Expand'}
        >
          <ChevronIcon open={expanded} />
        </button>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            className="ai-assist-rec-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
          >
            <div className="ai-assist-rec-action">
              <span className="ai-assist-rec-action-label">Action</span>
              <p>{rec.action}</p>
            </div>
            {rec.impact && (
              <div className="ai-assist-rec-impact">
                <span className="ai-assist-rec-impact-label">Impact</span>
                <p>{rec.impact}</p>
              </div>
            )}
            <div className="ai-assist-rec-confidence">
              <span>AI Confidence</span>
              <div className="ai-assist-confidence-bar">
                <div
                  className="ai-assist-confidence-fill"
                  style={{ width: `${rec.confidence || 70}%`, background: cfg.color }}
                />
              </div>
              <span>{rec.confidence || 70}%</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        className="ai-assist-rec-dismiss"
        onClick={(e) => { e.stopPropagation(); onDismiss(rec); }}
        title="Dismiss"
        aria-label="Dismiss recommendation"
      >
        <CloseIcon />
      </button>
    </motion.div>
  );
}

// ── Main Panel ────────────────────────────────────────────────────────────────
/**
 * AIAssistPanel — Ambient AI drawer present across all EduNexus views.
 *
 * Props:
 *   currentView       — current page/module name (for context-aware recs)
 *   documentCategory  — if a document is open, its category
 *   user              — user object from auth
 */
export default function AIAssistPanel({ currentView, documentCategory, user }) {
  const [isOpen, setIsOpen]                 = useState(false);
  const [recommendations, setRecommendations] = useState([]);
  const [loading, setLoading]               = useState(false);
  const [lastFetched, setLastFetched]       = useState(null);
  const [dismissed, setDismissed]           = useState(new Set());
  const [accReady, setAccReady]             = useState(null);
  const [accLoading, setAccLoading]         = useState(false);
  const panelRef = useRef(null);

  const fetchRecommendations = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('auth_token');
      const params = new URLSearchParams();
      if (currentView) params.set('view', currentView);
      if (documentCategory) params.set('docCategory', documentCategory);

      const res = await axios.get(`/api/ai/recommendations?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const recs = (res.data?.recommendations || []).filter(
        r => !dismissed.has(r.reason)
      );
      setRecommendations(recs);
      setLastFetched(new Date());
    } catch (err) {
      console.error('[AIAssistPanel] fetch error:', err.message);
    } finally {
      setLoading(false);
    }
  }, [currentView, documentCategory, dismissed]);

  const fetchAccreditationSummary = useCallback(async () => {
    if (accReady) return; // already loaded
    setAccLoading(true);
    try {
      const token = localStorage.getItem('auth_token');
      const res = await axios.get('/api/ai/accreditation-readiness?frameworks=NAAC', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const naac = res.data?.report?.naac;
      if (naac) setAccReady(naac);
    } catch (err) {
      console.error('[AIAssistPanel] accreditation error:', err.message);
    } finally {
      setAccLoading(false);
    }
  }, [accReady]);

  // Fetch recommendations when panel opens or view changes
  useEffect(() => {
    if (isOpen) {
      fetchRecommendations();
      fetchAccreditationSummary();
    }
  }, [isOpen, fetchRecommendations, fetchAccreditationSummary]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) setIsOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const handleDismiss = useCallback((rec) => {
    setDismissed(prev => new Set([...prev, rec.reason]));
    setRecommendations(prev => prev.filter(r => r.reason !== rec.reason));
  }, []);

  const visibleRecs = recommendations.filter(r => !dismissed.has(r.reason));
  const hasAlerts   = visibleRecs.some(r =>
    r.priority === 'Critical' || r.priority === 'High'
  );

  const isAdminUser = ['super_admin', 'university_admin', 'institute_admin', 'admin'].includes(
    user?.role
  );

  return (
    <>
      <PanelTrigger
        hasAlerts={hasAlerts}
        onClick={() => setIsOpen(v => !v)}
        isOpen={isOpen}
      />

      <AnimatePresence>
        {isOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              className="ai-assist-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsOpen(false)}
            />

            {/* Panel */}
            <motion.aside
              ref={panelRef}
              id="ai-assist-panel"
              className="ai-assist-panel"
              role="complementary"
              aria-label="AI Institutional Assistant"
              initial={{ x: '100%', opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '100%', opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            >
              {/* Panel Header */}
              <div className="ai-assist-panel-header">
                <div className="ai-assist-panel-title">
                  <SparkleIcon />
                  <span>AI Assistant</span>
                  {currentView && (
                    <span className="ai-assist-panel-view-badge">{currentView}</span>
                  )}
                </div>
                <div className="ai-assist-panel-actions">
                  <button
                    className="ai-assist-icon-btn"
                    onClick={fetchRecommendations}
                    disabled={loading}
                    title="Refresh recommendations"
                    aria-label="Refresh AI recommendations"
                  >
                    <motion.span
                      animate={loading ? { rotate: 360 } : { rotate: 0 }}
                      transition={loading ? { duration: 1, repeat: Infinity, ease: 'linear' } : {}}
                    >
                      <RefreshIcon />
                    </motion.span>
                  </button>
                  <button
                    className="ai-assist-icon-btn"
                    onClick={() => setIsOpen(false)}
                    title="Close panel"
                    aria-label="Close AI Assistant Panel"
                  >
                    <CloseIcon />
                  </button>
                </div>
              </div>

              {/* Last fetched */}
              {lastFetched && (
                <div className="ai-assist-timestamp">
                  Updated {lastFetched.toLocaleTimeString()}
                </div>
              )}

              {/* Accreditation Score Widget */}
              {isAdminUser && (
                <div className="ai-assist-acc-widget">
                  <div className="ai-assist-acc-label">NAAC Readiness</div>
                  {accLoading ? (
                    <div className="ai-assist-acc-loading">Computing…</div>
                  ) : accReady ? (
                    <>
                      <div className="ai-assist-acc-score-row">
                        <span
                          className="ai-assist-acc-score"
                          style={{ color: accReady.overall_score >= 60 ? '#22c55e' : accReady.overall_score >= 30 ? '#eab308' : '#ef4444' }}
                        >
                          {accReady.overall_score}%
                        </span>
                        <span
                          className="ai-assist-acc-level"
                          style={{ textTransform: 'capitalize' }}
                        >
                          {accReady.readiness_level}
                        </span>
                      </div>
                      <div className="ai-assist-acc-bar-outer">
                        <div
                          className="ai-assist-acc-bar-fill"
                          style={{
                            width: `${accReady.overall_score}%`,
                            background: accReady.overall_score >= 60
                              ? 'linear-gradient(90deg,#22c55e,#16a34a)'
                              : accReady.overall_score >= 30
                              ? 'linear-gradient(90deg,#eab308,#ca8a04)'
                              : 'linear-gradient(90deg,#ef4444,#dc2626)',
                          }}
                        />
                      </div>
                      {accReady.gaps?.length > 0 && (
                        <div className="ai-assist-acc-gaps">
                          <span>⚠ {accReady.gaps.length} gap{accReady.gaps.length > 1 ? 's' : ''} need attention</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="ai-assist-acc-loading">Not available</div>
                  )}
                </div>
              )}

              {/* Recommendations */}
              <div className="ai-assist-section-label">
                Recommendations for <strong>{currentView || 'this view'}</strong>
              </div>

              <div className="ai-assist-recs-list">
                {loading && visibleRecs.length === 0 ? (
                  <div className="ai-assist-loading">
                    <motion.div
                      className="ai-assist-loading-orb"
                      animate={{ scale: [1, 1.15, 1], opacity: [0.6, 1, 0.6] }}
                      transition={{ duration: 1.4, repeat: Infinity }}
                    />
                    <span>Analysing your workspace…</span>
                  </div>
                ) : visibleRecs.length === 0 ? (
                  <div className="ai-assist-empty">
                    <span>✅</span>
                    <p>No recommendations for this view.</p>
                    <span className="ai-assist-empty-sub">Everything looks good!</span>
                  </div>
                ) : (
                  <AnimatePresence>
                    {visibleRecs.map((rec, idx) => (
                      <RecommendationCard
                        key={rec.reason + idx}
                        rec={rec}
                        onDismiss={handleDismiss}
                      />
                    ))}
                  </AnimatePresence>
                )}
              </div>

              {/* Footer */}
              <div className="ai-assist-panel-footer">
                <span>Powered by EduNexus Intelligence</span>
                <span className="ai-assist-footer-dot">·</span>
                <span>All actions require your approval</span>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
