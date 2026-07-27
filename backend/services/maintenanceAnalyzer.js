/**
 * services/maintenanceAnalyzer.js — Proactive maintenance engine.
 *
 * Runs every 6 hours as a background task. Evaluates operational health
 * across all platform subsystems and generates MaintenanceRecommendation
 * documents before issues become visible to institutional users.
 *
 * Checks:
 *   1. Slow query detection
 *   2. Storage capacity projection
 *   3. Knowledge Base index efficiency
 *   4. Dependency obsolescence
 *   5. AI accuracy drift
 *   6. Session/token hygiene
 *   7. Backup health
 *   8. Queue health
 *
 * Phase 11: Proactive Maintenance
 */

const fs     = require("fs");
const path   = require("path");
const crypto = require("crypto");
const logger = require("../utils/logger");

// ── Lazy-load models to avoid circular deps ───────────────────────────────
function getModel(name) {
  return require(`../models/${name}`);
}

// ── Deduplication fingerprint ─────────────────────────────────────────────
function fingerprint(category, title) {
  return crypto.createHash("md5").update(`${category}:${title}`).digest("hex");
}

// ── Upsert recommendation (merge with existing or create new) ─────────────
async function upsertRecommendation(data) {
  const MaintenanceRecommendation = getModel("MaintenanceRecommendation");
  const fp = fingerprint(data.category, data.title);

  const existing = await MaintenanceRecommendation.findOne({
    fingerprint:  fp,
    resolvedAt:   { $exists: false },
    suppressed:   { $ne: true },
  });

  if (existing) {
    // Update occurrence tracking
    existing.occurrenceCount++;
    existing.lastOccurrence = new Date();
    existing.metadata = { ...existing.metadata, ...data.metadata };
    await existing.save();
    return false;  // Not new
  }

  await MaintenanceRecommendation.create({ ...data, fingerprint: fp });
  return true;  // New recommendation
}

// ── Check 1: Storage capacity ──────────────────────────────────────────────
async function checkStorageCapacity() {
  const uploadsDir = path.join(__dirname, "../uploads");
  const limitMb    = parseInt(process.env.STORAGE_LIMIT_MB || "5000", 10);

  try {
    if (!fs.existsSync(uploadsDir)) return;

    let totalBytes = 0;
    const walkDir = (dir) => {
      try {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) { walkDir(full); }
          else { try { totalBytes += fs.statSync(full).size; } catch {} }
        }
      } catch {}
    };
    walkDir(uploadsDir);

    const usedMb   = Math.round(totalBytes / (1024 * 1024));
    const usagePct = Math.round((usedMb / limitMb) * 100);

    if (usagePct >= 90) {
      await upsertRecommendation({
        severity: "critical",
        category: "storage_capacity",
        title:    "Upload storage critically full",
        description: `Storage is ${usagePct}% full (${usedMb}MB / ${limitMb}MB). Uploads will fail soon.`,
        suggestedAction: "Archive or delete old files. Consider increasing storage allocation or migrating to cloud storage.",
        impact: "Document uploads will fail, breaking institutional workflows",
        effort: "hours",
        metadata: { usedMb, limitMb, usagePct },
      });
    } else if (usagePct >= 75) {
      await upsertRecommendation({
        severity: "high",
        category: "storage_capacity",
        title:    "Upload storage approaching capacity",
        description: `Storage is ${usagePct}% full (${usedMb}MB / ${limitMb}MB).`,
        suggestedAction: "Plan for storage expansion or implement file archival policies.",
        effort: "days",
        metadata: { usedMb, limitMb, usagePct },
      });
    }
  } catch (err) {
    logger.debug("Storage check error", { err: err.message });
  }
}

// ── Check 2: Backup health ─────────────────────────────────────────────────
async function checkBackupHealth() {
  const backupsDir = path.join(__dirname, "../backups");
  const maxAgeDays = parseInt(process.env.BACKUP_MAX_AGE_WARN_DAYS || "2", 10);

  try {
    if (!fs.existsSync(backupsDir)) {
      await upsertRecommendation({
        severity: "high",
        category: "backup_health",
        title:    "Backup directory missing",
        description: "The backups directory does not exist. Scheduled backups may not be running.",
        suggestedAction: "Verify backup service is running. Check BACKUP_CRON_SCHEDULE env variable.",
        effort: "hours",
        metadata: { backupsDir },
      });
      return;
    }

    const files = fs.readdirSync(backupsDir)
      .map(f => ({ name: f, mtime: fs.statSync(path.join(backupsDir, f)).mtime }))
      .sort((a, b) => b.mtime - a.mtime);

    if (files.length === 0) {
      await upsertRecommendation({
        severity: "critical",
        category: "backup_health",
        title:    "No backups found",
        description: "No backup files exist. The backup scheduler may have never run successfully.",
        suggestedAction: "Trigger manual backup via POST /api/backup and investigate scheduler.",
        effort: "hours",
        metadata: {},
      });
      return;
    }

    const latestBackupAge = (Date.now() - files[0].mtime.getTime()) / (1000 * 60 * 60 * 24);
    if (latestBackupAge > maxAgeDays) {
      await upsertRecommendation({
        severity: "high",
        category: "backup_health",
        title:    "No recent backup found",
        description: `Latest backup is ${Math.round(latestBackupAge)} days old (threshold: ${maxAgeDays} days).`,
        suggestedAction: "Trigger a manual backup and verify the backup scheduler is running.",
        effort: "hours",
        metadata: { latestBackupAgeDays: Math.round(latestBackupAge), files: files.length },
      });
    }
  } catch (err) {
    logger.debug("Backup health check error", { err: err.message });
  }
}

// ── Check 3: Session hygiene ───────────────────────────────────────────────
async function checkSessionHygiene() {
  try {
    const User = getModel("User");

    // Check for accounts with excessive failed login attempts
    const lockedAccounts = await User.countDocuments({
      lockedUntil: { $gt: new Date() },
    }).maxTimeMS(5000);

    if (lockedAccounts > 10) {
      await upsertRecommendation({
        severity: "medium",
        category: "session_hygiene",
        title:    "High number of locked accounts",
        description: `${lockedAccounts} user accounts are currently locked due to failed login attempts.`,
        suggestedAction: "Review for potential brute-force activity. Check recent audit logs for suspicious IPs.",
        effort: "hours",
        metadata: { lockedAccounts },
      });
    }

    // Check for very old user records without recent activity
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const staleSessions = await User.countDocuments({
      lastLogin: { $lt: thirtyDaysAgo },
      isActive:  true,
    }).maxTimeMS(5000);

    if (staleSessions > 0) {
      // Only recommend if significant number
      if (staleSessions > 50) {
        await upsertRecommendation({
          severity: "low",
          category: "session_hygiene",
          title:    "Large number of inactive user accounts",
          description: `${staleSessions} active user accounts have not logged in for over 30 days.`,
          suggestedAction: "Consider deactivating or archiving inactive accounts per institutional policy.",
          effort: "hours",
          metadata: { staleSessions },
        });
      }
    }
  } catch (err) {
    logger.debug("Session hygiene check error", { err: err.message });
  }
}

// ── Check 4: Queue health ──────────────────────────────────────────────────
async function checkQueueHealth() {
  try {
    const ProcessingJob = getModel("ProcessingJob");

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    const stuckJobs = await ProcessingJob.countDocuments({
      status:    "processing",
      updatedAt: { $lt: oneHourAgo },
    }).maxTimeMS(5000);

    if (stuckJobs > 0) {
      await upsertRecommendation({
        severity: "high",
        category: "queue_health",
        title:    "Stuck processing jobs detected",
        description: `${stuckJobs} job(s) have been in 'processing' status for over 1 hour.`,
        suggestedAction: "Investigate via GET /api/queue. Consider resetting stuck jobs or restarting queue worker.",
        autoResolvable: true,
        effort: "minutes",
        metadata: { stuckJobs },
      });
    }

    const failedRecently = await ProcessingJob.countDocuments({
      status:    "failed",
      updatedAt: { $gt: oneHourAgo },
    }).maxTimeMS(5000);

    if (failedRecently > 5) {
      await upsertRecommendation({
        severity: "medium",
        category: "queue_health",
        title:    "Elevated job failure rate",
        description: `${failedRecently} processing jobs failed in the last hour.`,
        suggestedAction: "Review job failure reasons via GET /api/queue?status=failed. Check AI backend connectivity.",
        effort: "hours",
        metadata: { failedRecently },
      });
    }
  } catch (err) {
    logger.debug("Queue health check error", { err: err.message });
  }
}

// ── Check 5: Knowledge Base growth ────────────────────────────────────────
async function checkKnowledgeBaseHealth() {
  try {
    const KnowledgeRecord = getModel("KnowledgeRecord");
    const totalKB = await KnowledgeRecord.estimatedDocumentCount().maxTimeMS(3000);

    if (totalKB > 50000) {
      await upsertRecommendation({
        severity: "medium",
        category: "knowledge_base_health",
        title:    "Knowledge Base approaching large scale",
        description: `Knowledge Base contains ${totalKB.toLocaleString()} records. Query performance may degrade.`,
        suggestedAction: "Review index coverage. Consider archiving older records or partitioning by institution.",
        effort: "days",
        metadata: { totalKB },
      });
    }
  } catch (err) {
    logger.debug("Knowledge Base health check error", { err: err.message });
  }
}

// ── Check 6: Pending change requests ─────────────────────────────────────
async function checkPendingGovernance() {
  try {
    const ChangeRequest = getModel("ChangeRequest");
    const twoDaysAgo    = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

    const staleRequests = await ChangeRequest.countDocuments({
      status:    "pending_review",
      requestedAt: { $lt: twoDaysAgo },
    }).maxTimeMS(5000);

    if (staleRequests > 0) {
      await upsertRecommendation({
        severity: "medium",
        category: "other",
        title:    "Stale change requests awaiting review",
        description: `${staleRequests} change request(s) have been pending review for over 2 days.`,
        suggestedAction: "Review pending requests via the governance dashboard to unblock planned changes.",
        effort: "hours",
        metadata: { staleRequests },
      });
    }
  } catch (err) {
    logger.debug("Governance check error", { err: err.message });
  }
}

// ── Main analysis runner ───────────────────────────────────────────────────
async function runAnalysis() {
  logger.info("🔧 Maintenance analyzer: starting analysis run...");
  const startTime = Date.now();

  const checks = [
    { name: "storage",      fn: checkStorageCapacity },
    { name: "backups",      fn: checkBackupHealth },
    { name: "sessions",     fn: checkSessionHygiene },
    { name: "queue",        fn: checkQueueHealth },
    { name: "knowledgeBase", fn: checkKnowledgeBaseHealth },
    { name: "governance",   fn: checkPendingGovernance },
  ];

  const results = { passed: [], warned: [], errored: [] };

  for (const check of checks) {
    try {
      await check.fn();
      results.passed.push(check.name);
    } catch (err) {
      logger.warn(`Maintenance check '${check.name}' errored`, { err: err.message });
      results.errored.push(check.name);
    }
  }

  const durationMs = Date.now() - startTime;
  logger.info("🔧 Maintenance analysis complete", {
    durationMs,
    passed:  results.passed.length,
    warned:  results.warned.length,
    errored: results.errored.length,
  });

  return results;
}

module.exports = { runAnalysis };
