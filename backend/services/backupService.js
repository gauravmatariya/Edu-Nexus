/**
 * services/backupService.js — Enterprise backup & disaster recovery.
 *
 * Phase 10 features:
 *  - Scheduled automatic backups (node-cron, default 02:00 UTC daily)
 *  - Backup verification (re-read + record count check after write)
 *  - Retention policy (auto-delete backups older than N days)
 *  - Backup manifest (checksums, stats, verification status)
 *  - Incremental backups (only records changed since last backup)
 *  - Optional AES-256-CBC encryption (built-in crypto — no external dep)
 *  - Restore dry-run mode (preview without committing)
 */

const fs      = require("fs");
const path    = require("path");
const crypto  = require("crypto");
const cron    = require("node-cron");

const KnowledgeRecord = require("../models/KnowledgeRecord");
const ModuleTemplate  = require("../models/ModuleTemplate");
const Module          = require("../models/Module");
const { logAuditAsync } = require("./auditService");
const { env }         = require("../config/env");
const logger          = require("../utils/logger");

const BACKUP_DIR  = path.join(__dirname, "..", "backups");
const MANIFEST_PATH = path.join(BACKUP_DIR, "manifest.json");

// Ensure backup directory exists
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

// ── Manifest Helpers ──────────────────────────────────────────────────────
function readManifest() {
  try {
    if (!fs.existsSync(MANIFEST_PATH)) return { backups: [] };
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf-8"));
  } catch {
    return { backups: [] };
  }
}

function writeManifest(manifest) {
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), "utf-8");
}

// ── Encryption Helpers ────────────────────────────────────────────────────
const ALGORITHM = "aes-256-cbc";

function encrypt(text, key) {
  const iv      = crypto.randomBytes(16);
  const keyBuf  = crypto.scryptSync(key, "edunexus_salt", 32);
  const cipher  = crypto.createCipheriv(ALGORITHM, keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return iv.toString("hex") + ":" + encrypted.toString("hex");
}

function decrypt(encryptedText, key) {
  const [ivHex, encHex] = encryptedText.split(":");
  const iv      = Buffer.from(ivHex, "hex");
  const keyBuf  = crypto.scryptSync(key, "edunexus_salt", 32);
  const decipher = crypto.createDecipheriv(ALGORITHM, keyBuf, iv);
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encHex, "hex")), decipher.final()]);
  return decrypted.toString("utf8");
}

function hashContent(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

// ── Create Backup ─────────────────────────────────────────────────────────
/**
 * @param {string}  userId
 * @param {string}  instituteId
 * @param {Object}  [opts]
 * @param {boolean} [opts.incremental=false]  — only changed records since last backup
 * @param {boolean} [opts.encrypt=false]      — encrypt the backup file
 */
async function createBackup(userId, instituteId, opts = {}) {
  const { incremental = false, encrypt: shouldEncrypt = !!env.BACKUP_ENCRYPTION_KEY } = opts;
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename  = `backup_${instituteId || "global"}_${timestamp}${incremental ? "_inc" : ""}${shouldEncrypt ? ".enc" : ""}.json`;
  const filepath  = path.join(BACKUP_DIR, filename);

  const query = instituteId ? { instituteId } : {};

  // For incremental: only fetch records changed since last backup
  let incrementalSince = null;
  if (incremental) {
    const manifest = readManifest();
    const lastBackup = manifest.backups
      .filter((b) => b.instituteId === (instituteId || "global") && b.verified)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
    if (lastBackup) {
      incrementalSince = new Date(lastBackup.createdAt);
      query.updatedAt  = { $gt: incrementalSince };
    }
  }

  const [knowledge, templates, modules] = await Promise.all([
    KnowledgeRecord.find({ ...query, isArchived: { $ne: true } }).lean(),
    ModuleTemplate.find(incremental ? query : (instituteId ? { instituteId } : {})).lean(),
    incremental ? [] : Module.find({}).lean(),
  ]);

  const backup = {
    version:     "2.0",
    createdAt:   new Date().toISOString(),
    createdBy:   userId,
    instituteId: instituteId || "global",
    incremental,
    incrementalSince: incrementalSince?.toISOString() || null,
    encrypted:   shouldEncrypt,
    stats: {
      knowledgeRecords: knowledge.length,
      templates:        templates.length,
      modules:          modules.length,
    },
    data: {
      knowledgeRecords: knowledge,
      templates,
      modules,
    },
  };

  let content = JSON.stringify(backup, null, 2);
  const checksum = hashContent(content);

  // Encrypt if requested
  if (shouldEncrypt && env.BACKUP_ENCRYPTION_KEY) {
    content = encrypt(content, env.BACKUP_ENCRYPTION_KEY);
  }

  await fs.promises.writeFile(filepath, content, "utf-8");

  // ── Verification ──────────────────────────────────────────────────────
  const verified = await verifyBackup(filename, checksum);

  // ── Update manifest ───────────────────────────────────────────────────
  const manifest = readManifest();
  manifest.backups.push({
    filename,
    createdAt:   backup.createdAt,
    instituteId: backup.instituteId,
    incremental,
    encrypted:   shouldEncrypt,
    checksum,
    verified,
    stats:       backup.stats,
  });
  writeManifest(manifest);

  logAuditAsync("backup_created", userId, instituteId, `Backup created: ${filename}`, {
    filename,
    stats:     backup.stats,
    verified,
    encrypted: shouldEncrypt,
    incremental,
  });

  logger.info("Backup created", { filename, stats: backup.stats, verified, encrypted: shouldEncrypt });

  return { filename, createdAt: backup.createdAt, stats: backup.stats, verified, checksum };
}

// ── Verify Backup ─────────────────────────────────────────────────────────
async function verifyBackup(filename, expectedChecksum) {
  const filepath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filepath)) return false;

  try {
    let content = await fs.promises.readFile(filepath, "utf-8");

    // Decrypt if encrypted
    if (filename.endsWith(".enc.json") && env.BACKUP_ENCRYPTION_KEY) {
      content = decrypt(content, env.BACKUP_ENCRYPTION_KEY);
    }

    if (expectedChecksum) {
      const actualChecksum = hashContent(content);
      return actualChecksum === expectedChecksum;
    }

    // If no expected checksum, verify it's valid JSON
    const parsed = JSON.parse(content);
    return !!(parsed.version && parsed.data);
  } catch {
    return false;
  }
}

// ── List Backups ──────────────────────────────────────────────────────────
async function listBackups(instituteId) {
  const manifest = readManifest();
  return manifest.backups
    .filter((b) => !instituteId || b.instituteId === instituteId || b.instituteId === "global")
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

// ── Restore Backup ────────────────────────────────────────────────────────
/**
 * @param {string}  filename
 * @param {string}  userId
 * @param {string}  instituteId
 * @param {boolean} [dryRun=false] — Preview changes without committing
 */
async function restoreBackup(filename, userId, instituteId, dryRun = false) {
  const filepath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filepath)) throw new Error("Backup file not found");

  let content = await fs.promises.readFile(filepath, "utf-8");

  // Decrypt if encrypted
  if (filename.endsWith(".enc.json") && env.BACKUP_ENCRYPTION_KEY) {
    try {
      content = decrypt(content, env.BACKUP_ENCRYPTION_KEY);
    } catch {
      throw new Error("Failed to decrypt backup — check BACKUP_ENCRYPTION_KEY");
    }
  }

  const backup = JSON.parse(content);
  let restoredKB = 0, restoredTemplates = 0, skipped = 0;
  const preview  = { wouldRestore: 0, wouldSkip: 0 };

  // ── Knowledge Records ─────────────────────────────────────────────────
  if (backup.data?.knowledgeRecords) {
    for (const record of backup.data.knowledgeRecords) {
      const existing = await KnowledgeRecord.findOne({
        instituteId: record.instituteId,
        userId:      record.userId,
        standardKey: record.standardKey,
      }).lean();

      if (!existing) {
        if (!dryRun) {
          const { _id, __v, ...clean } = record;
          await KnowledgeRecord.create(clean);
          restoredKB++;
        } else {
          preview.wouldRestore++;
        }
      } else {
        skipped++;
        if (dryRun) preview.wouldSkip++;
      }
    }
  }

  // ── Templates ─────────────────────────────────────────────────────────
  if (backup.data?.templates) {
    for (const tpl of backup.data.templates) {
      const existing = await ModuleTemplate.findOne({
        instituteId:  tpl.instituteId,
        originalName: tpl.originalName,
      }).lean();

      if (!existing) {
        if (!dryRun) {
          const { _id, __v, ...clean } = tpl;
          await ModuleTemplate.create(clean);
          restoredTemplates++;
        } else {
          preview.wouldRestore++;
        }
      } else {
        skipped++;
        if (dryRun) preview.wouldSkip++;
      }
    }
  }

  if (!dryRun) {
    logAuditAsync("backup_restored", userId, instituteId,
      `Backup restored: ${filename} (KB: ${restoredKB}, templates: ${restoredTemplates}, skipped: ${skipped})`,
      { filename, restoredKB, restoredTemplates, skipped });
    logger.info("Backup restored", { filename, restoredKB, restoredTemplates, skipped });
  }

  return dryRun
    ? { dryRun: true, ...preview, message: "Dry run complete — no changes made" }
    : { restoredKB, restoredTemplates, skipped };
}

// ── Retention Policy ──────────────────────────────────────────────────────
async function applyRetentionPolicy() {
  const cutoff   = new Date(Date.now() - env.BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const manifest = readManifest();
  const toDelete = manifest.backups.filter((b) => new Date(b.createdAt) < cutoff);

  for (const backup of toDelete) {
    const filepath = path.join(BACKUP_DIR, backup.filename);
    if (fs.existsSync(filepath)) {
      await fs.promises.unlink(filepath);
      logger.info("Backup deleted by retention policy", {
        filename:  backup.filename,
        createdAt: backup.createdAt,
      });
    }
  }

  // Update manifest
  manifest.backups = manifest.backups.filter((b) => new Date(b.createdAt) >= cutoff);
  writeManifest(manifest);

  return { deleted: toDelete.length };
}

// ── Scheduled Backups ─────────────────────────────────────────────────────
let _cronJob = null;

function startScheduledBackups() {
  if (_cronJob) return;
  if (!cron.validate(env.BACKUP_CRON_SCHEDULE)) {
    logger.warn("Invalid backup cron schedule — skipping", { schedule: env.BACKUP_CRON_SCHEDULE });
    return;
  }

  _cronJob = cron.schedule(env.BACKUP_CRON_SCHEDULE, async () => {
    logger.info("Scheduled backup starting...");
    try {
      // Create a global backup (all institutes)
      const result = await createBackup("system", null, { incremental: false });
      await applyRetentionPolicy();
      logger.info("Scheduled backup completed", result);

      logAuditAsync("backup_scheduled", "system", "", "Scheduled backup completed", result);
    } catch (err) {
      logger.error("Scheduled backup failed", { err: err.message });
    }
  }, { timezone: "UTC" });

  logger.info("Scheduled backups enabled", { schedule: env.BACKUP_CRON_SCHEDULE });
}

function stopScheduledBackups() {
  if (_cronJob) {
    _cronJob.destroy();
    _cronJob = null;
    logger.info("Scheduled backups stopped");
  }
}

module.exports = {
  createBackup,
  listBackups,
  restoreBackup,
  verifyBackup,
  applyRetentionPolicy,
  startScheduledBackups,
  stopScheduledBackups,
};
