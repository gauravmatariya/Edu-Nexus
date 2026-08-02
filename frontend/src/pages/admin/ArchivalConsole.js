/**
 * ArchivalConsole.js — Intelligent Archival Management Console.
 */
import React, { useState, useEffect, useCallback } from "react";
import { archivalApi } from "../../services/documentLifecycleApi";
import "./ArchivalConsole.css";

function RetentionCard({ doc }) {
  const retDate = doc.lifecycle?.retentionDate ? new Date(doc.lifecycle.retentionDate) : null;
  const daysLeft = retDate ? Math.ceil((retDate - Date.now()) / (1000 * 60 * 60 * 24)) : null;
  const isOverdue = daysLeft !== null && daysLeft <= 0;
  const isCritical = daysLeft !== null && daysLeft > 0 && daysLeft <= 7;

  return (
    <div className={`ac-retention-card ${isOverdue ? "overdue" : isCritical ? "critical" : ""}`}>
      <div className="ac-rc-header">
        <span className="ac-rc-icon">{isOverdue ? "🚨" : isCritical ? "⚠️" : "📅"}</span>
        <div className="ac-rc-info">
          <div className="ac-rc-name">{doc.originalName}</div>
          <div className="ac-rc-cat">{doc.institutionalMetadata?.documentCategory || "General"}</div>
        </div>
        <div className={`ac-rc-days ${isOverdue ? "overdue" : isCritical ? "critical" : ""}`}>
          {isOverdue ? "OVERDUE" : daysLeft !== null ? `${daysLeft}d` : "—"}
        </div>
      </div>
      <div className="ac-rc-date">
        Retention: {retDate ? retDate.toLocaleDateString("en-IN") : "—"}
      </div>
    </div>
  );
}

function PackageCard({ pkg, onRestore }) {
  return (
    <div className="ac-pkg-card">
      <div className="ac-pkg-header">
        <span className="ac-pkg-icon">📦</span>
        <div className="ac-pkg-info">
          <div className="ac-pkg-entity">{pkg.entityType}</div>
          <div className="ac-pkg-id">{pkg.packageId?.slice(0, 16)}…</div>
        </div>
        <span className={`ac-pkg-status ${pkg.status?.toLowerCase()}`}>{pkg.status}</span>
      </div>
      <div className="ac-pkg-meta">
        <span>Sealed: {pkg.sealedAt ? new Date(pkg.sealedAt).toLocaleDateString("en-IN") : "—"}</span>
        <span>By: {pkg.createdByName || pkg.createdBy}</span>
        <span>v{pkg.entityVersion}</span>
      </div>
      {pkg.archivalReason && (
        <div className="ac-pkg-reason">"{pkg.archivalReason}"</div>
      )}
      {pkg.status === "SEALED" && (
        <button className="ac-restore-btn" onClick={() => onRestore(pkg.packageId)}>
          ↩ Restore from Archive
        </button>
      )}
    </div>
  );
}

export default function ArchivalConsole({ user, showToast }) {
  const [tab, setTab]                     = useState("retention");
  const [retentionReport, setRetention]   = useState(null);
  const [packages, setPackages]           = useState([]);
  const [archivedDocs, setArchivedDocs]   = useState([]);
  const [loading, setLoading]             = useState(true);
  const [restoring, setRestoring]         = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rptResp, pkgResp, docsResp] = await Promise.allSettled([
        archivalApi.getRetentionReport(),
        archivalApi.listPackages({ limit: 20 }),
        archivalApi.listArchived({ limit: 20 }),
      ]);
      if (rptResp.status === "fulfilled") setRetention(rptResp.value.data?.data);
      if (pkgResp.status === "fulfilled") setPackages(pkgResp.value.data?.packages || []);
      if (docsResp.status === "fulfilled") setArchivedDocs(docsResp.value.data?.data || []);
    } catch { /* non-fatal */ }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleRestore = async (packageId) => {
    if (!window.confirm("Restore this document from archive?")) return;
    setRestoring(packageId);
    try {
      await archivalApi.restore(packageId);
      showToast?.("Document restored successfully", "success");
      load();
    } catch (err) {
      showToast?.(err.message || "Restore failed", "error");
    } finally {
      setRestoring(null);
    }
  };

  const rr = retentionReport;

  return (
    <div className="ac-container">
      <header className="ac-header">
        <div>
          <h1 className="ac-title">📦 Archival Console</h1>
          <p className="ac-subtitle">Intelligent retention and archival lifecycle management</p>
        </div>
        {rr && (
          <div className="ac-header-stats">
            <div className="ac-stat" style={{ color: "#EF4444" }}>
              <span className="ac-stat-num">{rr.overdue}</span>
              <span className="ac-stat-label">Overdue</span>
            </div>
            <div className="ac-stat" style={{ color: "#F59E0B" }}>
              <span className="ac-stat-num">{rr.approaching}</span>
              <span className="ac-stat-label">Due in 30d</span>
            </div>
            <div className="ac-stat" style={{ color: "#10B981" }}>
              <span className="ac-stat-num">{rr.totalActive}</span>
              <span className="ac-stat-label">Active</span>
            </div>
            <div className="ac-stat" style={{ color: "#6B7280" }}>
              <span className="ac-stat-num">{rr.totalArchived}</span>
              <span className="ac-stat-label">Archived</span>
            </div>
          </div>
        )}
      </header>

      <div className="ac-tabs">
        {[["retention", "📅 Retention", rr?.overdue > 0 ? `${rr.overdue} overdue` : ""],
          ["packages", "📦 Packages", packages.length],
          ["archived",  "🗄️ Archived",  archivedDocs.length],
        ].map(([id, label, badge]) => (
          <button key={id} className={`ac-tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
            {label}
            {badge ? <span className="ac-tab-badge">{badge}</span> : null}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="ac-loading">
          <div className="ac-spinner" />
          <p>Loading archival data…</p>
        </div>
      ) : (
        <div className="ac-body">
          {tab === "retention" && (
            <div>
              <h3 className="ac-section-title">Documents Approaching Retention</h3>
              {!rr?.approachingDocs?.length ? (
                <div className="ac-empty">🎉 No documents approaching retention date</div>
              ) : (
                <div className="ac-retention-grid">
                  {rr.approachingDocs.map((doc, i) => (
                    <RetentionCard key={i} doc={doc} />
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "packages" && (
            <div>
              <h3 className="ac-section-title">Archival Packages</h3>
              {!packages.length ? (
                <div className="ac-empty">No archival packages yet</div>
              ) : (
                <div className="ac-pkg-grid">
                  {packages.map(pkg => (
                    <PackageCard
                      key={pkg.packageId}
                      pkg={pkg}
                      onRestore={handleRestore}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "archived" && (
            <div>
              <h3 className="ac-section-title">Archived Documents</h3>
              {!archivedDocs.length ? (
                <div className="ac-empty">No archived documents</div>
              ) : (
                <div className="ac-archived-list">
                  {archivedDocs.map(doc => (
                    <div key={doc._id} className="ac-archived-row">
                      <span className="ac-doc-icon">📁</span>
                      <div className="ac-archived-info">
                        <div className="ac-archived-name">{doc.originalName}</div>
                        <div className="ac-archived-meta">
                          {doc.institutionalMetadata?.documentCategory} •{" "}
                          Archived: {doc.lifecycle?.archivedAt ? new Date(doc.lifecycle.archivedAt).toLocaleDateString("en-IN") : "—"}
                        </div>
                      </div>
                      <div className="ac-archived-reason">{doc.lifecycle?.archivalReason || "—"}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
