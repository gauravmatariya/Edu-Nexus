/**
 * services/encryptionService.js — Application-Level AES-256-GCM Encryption.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Provides per-institute key derivation and field-level encryption/decryption
 * for sensitive institutional data. Uses AES-256-GCM (authenticated encryption)
 * to protect confidentiality and detect tampering.
 *
 * Key Derivation:
 *   Per-institute key = HKDF(masterKey, salt=instituteId, info="edunexus-v1", len=32)
 *   This ensures each institute's data is encrypted with a unique key.
 *   Rotating the master key requires re-encryption of all data (logged as key rotation).
 *
 * Encrypted format (base64-encoded JSON string):
 *   { v: "1", iv: "<hex>", tag: "<hex>", data: "<hex>", keyVersion: "1" }
 *
 * Requirements:
 *   ENCRYPTION_KEY env variable — 64-char hex string (32 bytes)
 *   ENCRYPTION_KEY_VERSION env variable — integer, default "1"
 *
 * Usage:
 *   const { encrypt, decrypt, encryptFields, decryptFields } = require('./encryptionService');
 *   const encrypted = encrypt("sensitive text", "institute-123");
 *   const plain = decrypt(encrypted, "institute-123");
 */
const crypto = require("crypto");
const logger = (() => {
  try { return require("../utils/logger"); }
  catch { return console; }
})();

// ── Constants ─────────────────────────────────────────────────────────────────

const ALGORITHM     = "aes-256-gcm";
const IV_LENGTH     = 16;       // bytes
const TAG_LENGTH    = 16;       // bytes
const KEY_LENGTH    = 32;       // bytes (256 bits)
const ENCRYPTION_PREFIX = "ENC:v1:"; // Prefix to identify encrypted strings

// ── Master Key Loading ────────────────────────────────────────────────────────

function _getMasterKey() {
  const hexKey = process.env.ENCRYPTION_KEY;
  if (!hexKey || hexKey.length < 64) {
    throw new Error(
      "ENCRYPTION_KEY must be a 64-character hex string (32 bytes). " +
      "Generate with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
    );
  }
  return Buffer.from(hexKey.slice(0, 64), "hex");
}

function _getKeyVersion() {
  return process.env.ENCRYPTION_KEY_VERSION || "1";
}

// ── Per-Institute Key Derivation ──────────────────────────────────────────────

const _keyCache = new Map(); // Transient in-process cache to avoid repeated HKDF

/**
 * Derive a per-institute AES-256 key using HKDF.
 * @param {string} instituteId
 * @returns {Buffer} 32-byte key
 */
function _deriveKey(instituteId) {
  const cacheKey = `${_getKeyVersion()}:${instituteId}`;
  if (_keyCache.has(cacheKey)) return _keyCache.get(cacheKey);

  const masterKey = _getMasterKey();
  const salt = crypto.createHash("sha256").update(String(instituteId)).digest();
  const info = Buffer.from(`edunexus-encryption-v${_getKeyVersion()}`);

  const derived = crypto.hkdfSync("sha256", masterKey, salt, info, KEY_LENGTH);
  const key = Buffer.from(derived);

  _keyCache.set(cacheKey, key);
  return key;
}

// ── Core Encryption / Decryption ──────────────────────────────────────────────

/**
 * Encrypt a plaintext string for a specific institute.
 *
 * @param {string} plaintext — Value to encrypt
 * @param {string} instituteId — Institute scope for key derivation
 * @returns {string} — Encrypted string with "ENC:v1:" prefix
 */
function encrypt(plaintext, instituteId = "global") {
  if (!plaintext || typeof plaintext !== "string") return plaintext;
  if (plaintext.startsWith(ENCRYPTION_PREFIX)) return plaintext; // Already encrypted

  try {
    const key = _deriveKey(instituteId);
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

    const encrypted = Buffer.concat([
      cipher.update(Buffer.from(plaintext, "utf8")),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    const payload = JSON.stringify({
      v:          "1",
      iv:         iv.toString("hex"),
      tag:        tag.toString("hex"),
      data:       encrypted.toString("hex"),
      keyVersion: _getKeyVersion(),
    });

    return ENCRYPTION_PREFIX + Buffer.from(payload).toString("base64");
  } catch (err) {
    logger.error("[EncryptionService] Encrypt failed:", { error: err.message, instituteId });
    throw err;
  }
}

/**
 * Decrypt an encrypted string for a specific institute.
 *
 * @param {string} encryptedString — Must start with "ENC:v1:"
 * @param {string} instituteId
 * @returns {string} — Decrypted plaintext
 */
function decrypt(encryptedString, instituteId = "global") {
  if (!encryptedString || typeof encryptedString !== "string") return encryptedString;
  if (!encryptedString.startsWith(ENCRYPTION_PREFIX)) return encryptedString; // Not encrypted

  try {
    const base64Payload = encryptedString.slice(ENCRYPTION_PREFIX.length);
    const payload = JSON.parse(Buffer.from(base64Payload, "base64").toString("utf8"));

    const key = _deriveKey(instituteId);
    const iv  = Buffer.from(payload.iv, "hex");
    const tag = Buffer.from(payload.tag, "hex");
    const encryptedData = Buffer.from(payload.data, "hex");

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
    return decrypted.toString("utf8");
  } catch (err) {
    logger.error("[EncryptionService] Decrypt failed:", { error: err.message, instituteId });
    throw new Error("Decryption failed — data may be corrupted or key mismatch");
  }
}

// ── Field-Level Document Encryption ──────────────────────────────────────────

/**
 * Encrypt specified fields in a plain object.
 * Modifies fields in-place and returns the object.
 *
 * @param {object} obj — Document or plain object
 * @param {string[]} fields — Field names to encrypt
 * @param {string} instituteId
 * @returns {object} — Object with encrypted fields
 */
function encryptFields(obj, fields, instituteId) {
  if (!obj || !Array.isArray(fields) || fields.length === 0) return obj;
  const result = { ...obj };
  for (const field of fields) {
    if (result[field] !== undefined && result[field] !== null) {
      result[field] = encrypt(String(result[field]), instituteId);
    }
  }
  return result;
}

/**
 * Decrypt specified fields in a plain object.
 * Returns a new object with decrypted fields.
 *
 * @param {object} obj
 * @param {string[]} fields
 * @param {string} instituteId
 * @returns {object}
 */
function decryptFields(obj, fields, instituteId) {
  if (!obj || !Array.isArray(fields) || fields.length === 0) return obj;
  const result = { ...obj };
  for (const field of fields) {
    if (result[field] !== undefined && result[field] !== null) {
      try {
        result[field] = decrypt(String(result[field]), instituteId);
      } catch {
        // If decryption fails, leave field as-is (could be legacy unencrypted data)
        logger.warn("[EncryptionService] Field decryption failed — leaving as-is:", { field });
      }
    }
  }
  return result;
}

/**
 * Check whether the encryption service is properly configured.
 * @returns {{ configured: boolean, message: string }}
 */
function isConfigured() {
  try {
    _getMasterKey();
    return { configured: true, message: "Encryption service ready" };
  } catch (err) {
    return { configured: false, message: err.message };
  }
}

/**
 * Check if a string value is currently encrypted by this service.
 * @param {string} value
 * @returns {boolean}
 */
function isEncrypted(value) {
  return typeof value === "string" && value.startsWith(ENCRYPTION_PREFIX);
}

/**
 * Clear the in-process key cache (use after key rotation).
 */
function clearKeyCache() {
  _keyCache.clear();
}

module.exports = {
  encrypt,
  decrypt,
  encryptFields,
  decryptFields,
  isConfigured,
  isEncrypted,
  clearKeyCache,
  ENCRYPTION_PREFIX,
};
