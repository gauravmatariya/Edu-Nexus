/**
 * QueueDashboard.jsx — Processing queue visualization.
 *
 * Shows all processing jobs with statuses:
 *   - Waiting (amber pulse)
 *   - Processing (blue animated)
 *   - Completed (green)
 *   - Failed (red, with retry button)
 *
 * Admin view shows institute-wide queue; user view shows own jobs.
 */

import React, { useState, useEffect, useCallback } from "react";
import { fetchQueue, retryQueueJob, cancelQueueJob } from "../../services/api";

// ── Icons ──
function RefreshIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

function RetryIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

const STATUS_CONFIG = {
  waiting:    { label: "Waiting",    color: "#f59e0b", bg: "rgba(245,158,11,0.1)",  icon: "⏳" },
  processing: { label: "Processing", color: "#3b82f6", bg: "rgba(59,130,246,0.1)",  icon: "⚙️" },
  completed:  { label: "Completed",  color: "#10b981", bg: "rgba(16,185,129,0.1)",  icon: "✅" },
  failed:     { label: "Failed",     color: "#ef4444", bg: "rgba(239,68,68,0.1)",   icon: "❌" },
};

const TYPE_LABELS = {
  template_analysis: "Template Analysis",
  auto_fill:        "Auto Fill",
  export:           "Export",
  bulk_process:     "Bulk Process",
  module_generation: "Module Generation",
};

function formatDuration(ms) {
  if (!ms || ms <= 0) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

function formatTime(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("en-IN", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

export default function QueueDashboard({ showToast }) {
  const [jobs, setJobs]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter]   = useState("all");

  const loadJobs = useCallback(async () => {
    try {
      setLoading(true);
      const status = filter === "all" ? undefined : filter;
      const res = await fetchQueue(status);
      setJobs(res.jobs || []);
    } catch (err) {
      console.error("Queue load error:", err);
      showToast?.("Failed to load queue data", "error");
    } finally {
      setLoading(false);
    }
  }, [filter, showToast]);

  useEffect(() => {
    loadJobs();
    // Poll every 10s for live updates
    const interval = setInterval(loadJobs, 10000);
    return () => clearInterval(interval);
  }, [loadJobs]);

  const handleRetry = async (jobId) => {
    try {
      await retryQueueJob(jobId);
      showToast?.("Job queued for retry");
      loadJobs();
    } catch (err) {
      showToast?.(err.response?.data?.error || "Retry failed", "error");
    }
  };

  const handleCancel = async (jobId) => {
    try {
      await cancelQueueJob(jobId);
      showToast?.("Job cancelled");
      loadJobs();
    } catch (err) {
      showToast?.(err.response?.data?.error || "Cancel failed", "error");
    }
  };

  // Stats summary
  const counts = {
    waiting:    jobs.filter(j => j.status === "waiting").length,
    processing: jobs.filter(j => j.status === "processing").length,
    completed:  jobs.filter(j => j.status === "completed").length,
    failed:     jobs.filter(j => j.status === "failed").length,
  };

  return (
    <div className="queue-dashboard animate-fade-in">
      {/* Header */}
      <div className="queue-header">
        <div className="queue-header-left">
          <h2 className="queue-title">
            <span style={{ fontSize: "1.4em", marginRight: "8px" }}>⚡</span>
            Processing Queue
          </h2>
          <p className="queue-subtitle">Monitor background operations and manage processing jobs</p>
        </div>
        <button className="btn icon-btn" onClick={loadJobs} disabled={loading}>
          <RefreshIcon /> Refresh
        </button>
      </div>

      {/* Stats Strip */}
      <div className="queue-stats-strip">
        {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
          <button
            key={key}
            className={`queue-stat-chip ${filter === key ? "active" : ""}`}
            style={{
              "--chip-color": cfg.color,
              "--chip-bg": cfg.bg,
            }}
            onClick={() => setFilter(filter === key ? "all" : key)}
          >
            <span className="queue-stat-icon">{cfg.icon}</span>
            <span className="queue-stat-count">{counts[key]}</span>
            <span className="queue-stat-label">{cfg.label}</span>
          </button>
        ))}
      </div>

      {/* Job List */}
      <div className="queue-jobs-list">
        {loading && jobs.length === 0 ? (
          <div className="queue-empty">
            <div className="queue-empty-spinner" />
            <p>Loading queue...</p>
          </div>
        ) : jobs.length === 0 ? (
          <div className="queue-empty">
            <span style={{ fontSize: "3em" }}>📭</span>
            <h3>No Jobs Found</h3>
            <p>
              {filter === "all"
                ? "The processing queue is empty. Jobs appear here when templates are analyzed or data is processed."
                : `No ${STATUS_CONFIG[filter]?.label || filter} jobs found.`}
            </p>
          </div>
        ) : (
          jobs.map(job => {
            const cfg = STATUS_CONFIG[job.status] || STATUS_CONFIG.waiting;
            return (
              <div
                key={job._id}
                className={`queue-job-card queue-job-${job.status}`}
                style={{ "--job-color": cfg.color, "--job-bg": cfg.bg }}
              >
                <div className="queue-job-top">
                  <div className="queue-job-info">
                    <span className="queue-job-icon">{cfg.icon}</span>
                    <div>
                      <h4 className="queue-job-type">
                        {TYPE_LABELS[job.type] || job.type}
                      </h4>
                      <span className="queue-job-time">{formatTime(job.createdAt)}</span>
                    </div>
                  </div>
                  <span className="queue-job-status-badge" style={{ background: cfg.bg, color: cfg.color }}>
                    {cfg.label}
                  </span>
                </div>

                {/* Progress bar for processing/waiting jobs */}
                {(job.status === "processing" || job.status === "waiting") && (
                  <div className="queue-job-progress-wrap">
                    <div className="queue-job-progress-bar">
                      <div
                        className={`queue-job-progress-fill ${job.status === "processing" ? "animated" : ""}`}
                        style={{ width: `${job.progress || 0}%` }}
                      />
                    </div>
                    <div className="queue-job-progress-meta">
                      <span className="queue-job-stage">{job.currentStage || "Waiting..."}</span>
                      <span className="queue-job-pct">{job.progress || 0}%</span>
                    </div>
                  </div>
                )}

                {/* Error message for failed jobs */}
                {job.status === "failed" && job.error && (
                  <div className="queue-job-error">
                    <span className="queue-job-error-icon">⚠️</span>
                    {job.error}
                  </div>
                )}

                {/* Duration for completed jobs */}
                {job.status === "completed" && (
                  <div className="queue-job-duration">
                    Completed in {formatDuration(job.durationMs)}
                  </div>
                )}

                {/* Actions */}
                <div className="queue-job-actions">
                  {job.status === "failed" && job.retryCount < job.maxRetries && (
                    <button className="btn small-btn queue-retry-btn" onClick={() => handleRetry(job._id)}>
                      <RetryIcon /> Retry ({job.retryCount}/{job.maxRetries})
                    </button>
                  )}
                  {(job.status === "waiting" || job.status === "failed") && (
                    <button className="btn small-btn queue-cancel-btn" onClick={() => handleCancel(job._id)}>
                      <TrashIcon /> Remove
                    </button>
                  )}
                  {job.username && (
                    <span className="queue-job-user">by {job.username}</span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
