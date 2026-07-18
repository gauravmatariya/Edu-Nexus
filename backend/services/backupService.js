/**
 * services/backupService.js — Enterprise backup & recovery.
 *
 * Creates JSON snapshots of:
 *  - Knowledge Base records
 *  - Module templates
 *  - Module definitions
 *
 * Backups are stored as JSON files in the /backups directory.
 * Supports listing, creating, and restoring backups.
 */

const fs   = require("fs");
const path = require("path");

const KnowledgeRecord = require("../models/KnowledgeRecord");
const ModuleTemplate  = require("../models/ModuleTemplate");
const Module          = require("../models/Module");
const { logAuditAsync } = require("./auditService");

const BACKUP_DIR = path.join(__dirname, "..", "backups");

// Ensure backup directory exists
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

/**
 * Create a backup.
 */
async function createBackup(userId, instituteId) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename  = `backup_${instituteId || "global"}_${timestamp}.json`;
  const filepath  = path.join(BACKUP_DIR, filename);

  const query = instituteId ? { instituteId } : {};

  const [knowledge, templates, modules] = await Promise.all([
    KnowledgeRecord.find({ ...query, isArchived: { $ne: true } }).lean(),
    ModuleTemplate.find(query).lean(),
    Module.find({}).lean(), // Modules are global
  ]);

  const backup = {
    version: "1.0",
    createdAt: new Date().toISOString(),
    createdBy: userId,
    instituteId: instituteId || "global",
    stats: {
      knowledgeRecords: knowledge.length,
      templates: templates.length,
      modules: modules.length,
    },
    data: {
      knowledgeRecords: knowledge,
      templates,
      modules,
    },
  };

  await fs.promises.writeFile(filepath, JSON.stringify(backup, null, 2), "utf-8");

  logAuditAsync("export", userId, instituteId, `Backup created: ${filename}`, {
    filename,
    stats: backup.stats,
  });

  return {
    filename,
    createdAt: backup.createdAt,
    stats: backup.stats,
  };
}

/**
 * List all available backups.
 */
async function listBackups(instituteId) {
  const files = await fs.promises.readdir(BACKUP_DIR);
  const backups = [];

  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    if (instituteId && !file.includes(instituteId) && !file.includes("global")) continue;

    try {
      const filepath = path.join(BACKUP_DIR, file);
      const stat = await fs.promises.stat(filepath);
      // Read only the header (first 500 bytes) to get metadata
      const fd = await fs.promises.open(filepath, "r");
      const buf = Buffer.alloc(500);
      await fd.read(buf, 0, 500, 0);
      await fd.close();

      const partial = buf.toString("utf-8");
      const versionMatch = partial.match(/"version"\s*:\s*"([^"]+)"/);
      const createdAtMatch = partial.match(/"createdAt"\s*:\s*"([^"]+)"/);

      backups.push({
        filename: file,
        size: stat.size,
        version: versionMatch ? versionMatch[1] : "unknown",
        createdAt: createdAtMatch ? createdAtMatch[1] : stat.mtime.toISOString(),
      });
    } catch (e) {
      // Skip corrupt files
    }
  }

  return backups.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

/**
 * Restore from a backup (knowledge records and templates only).
 * Modules are NOT restored to avoid conflicts.
 * This is additive — existing records are preserved, only missing ones are added.
 */
async function restoreBackup(filename, userId, instituteId) {
  const filepath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filepath)) throw new Error("Backup file not found");

  const raw = await fs.promises.readFile(filepath, "utf-8");
  const backup = JSON.parse(raw);

  let restoredKB = 0;
  let restoredTemplates = 0;
  let skipped = 0;

  // Restore knowledge records (additive)
  if (backup.data?.knowledgeRecords) {
    for (const record of backup.data.knowledgeRecords) {
      const existing = await KnowledgeRecord.findOne({
        instituteId: record.instituteId,
        userId: record.userId,
        standardKey: record.standardKey,
      }).lean();

      if (!existing) {
        const { _id, __v, ...cleanRecord } = record;
        await KnowledgeRecord.create(cleanRecord);
        restoredKB++;
      } else {
        skipped++;
      }
    }
  }

  // Restore templates (additive)
  if (backup.data?.templates) {
    for (const tpl of backup.data.templates) {
      const existing = await ModuleTemplate.findOne({
        instituteId: tpl.instituteId,
        originalName: tpl.originalName,
      }).lean();

      if (!existing) {
        const { _id, __v, ...cleanTpl } = tpl;
        await ModuleTemplate.create(cleanTpl);
        restoredTemplates++;
      } else {
        skipped++;
      }
    }
  }

  logAuditAsync("upload", userId, instituteId,
    `Backup restored: ${filename} (${restoredKB} KB records, ${restoredTemplates} templates, ${skipped} skipped)`,
    { filename, restoredKB, restoredTemplates, skipped }
  );

  return { restoredKB, restoredTemplates, skipped };
}

module.exports = { createBackup, listBackups, restoreBackup };
