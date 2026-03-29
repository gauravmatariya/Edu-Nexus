/**
 * services/driveService.js — Google Drive file management helpers.
 *
 * Wraps the low-level googleDrive module with clean named functions
 * used by route handlers. This is the only file that knows about the
 * Drive integration details.
 */

const fs          = require("fs");
const path        = require("path");
const googleDrive = require("../googleDrive");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build the canonical short Google Drive URL from a file ID. */
const getShortDriveUrl = (fileId) =>
  fileId ? `https://drive.google.com/file/d/${fileId}` : null;

/** Extract the Drive file ID from a sharing URL. */
const extractDriveFileId = (url) => {
  if (!url) return null;
  const match = url.match(/\/file\/d\/([a-zA-Z0-9-_]+)|id=([a-zA-Z0-9-_]+)/);
  return match ? (match[1] || match[2]) : null;
};

// ---------------------------------------------------------------------------
// Upload helpers
// ---------------------------------------------------------------------------

/**
 * Upload a file buffer to Google Drive.
 * @param {Buffer} buffer
 * @param {string} originalName
 * @param {string} mimeType
 * @param {string|null} folderId  - parent folder on Drive (optional)
 * @returns {{ googleDriveFileId, googleDriveUrl, fileName, contentType }}
 */
async function uploadToDrive(buffer, originalName, mimeType, folderId = null) {
  if (!googleDrive.isReady()) {
    throw new Error(
      "Google Drive not authenticated. Connect Drive via /auth/google first."
    );
  }

  const data = await googleDrive.uploadFile(buffer, originalName, mimeType, folderId);
  return {
    googleDriveFileId: data.fileId,
    googleDriveUrl:    getShortDriveUrl(data.fileId),
    fileName:          data.fileName,
    contentType:       data.mimeType,
  };
}

/**
 * Save a file buffer to local disk (fallback when Drive is not connected).
 * Files are stored in backend/uploads/.
 * @returns {{ googleDriveFileId, googleDriveUrl, fileName, contentType, isLocal }}
 */
function uploadToLocal(buffer, originalName, mimeType) {
  const safeName  = originalName.replace(/\s+/g, "_");
  const fileName  = `${Date.now()}_${safeName}`;
  const uploadDir = path.join(__dirname, "..", "uploads");
  const filePath  = path.join(uploadDir, fileName);

  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

  fs.writeFileSync(filePath, buffer);
  console.log(`✓ File saved locally: ${fileName}`);

  const serverUrl = process.env.API_URL || `http://localhost:${process.env.PORT || 5000}`;
  return {
    googleDriveFileId: `local_${fileName}`,
    googleDriveUrl:    `${serverUrl}/uploads/${fileName}`,
    fileName:          originalName,
    contentType:       mimeType,
    isLocal:           true,
  };
}

/**
 * Delete a file from Google Drive by file ID.
 * Silent failure — logs a warning if Drive is not ready.
 * @param {string} fileId
 */
async function deleteFromDrive(fileId) {
  if (!googleDrive.isReady()) {
    console.warn("⚠ Drive not ready — skipping file deletion for:", fileId);
    return false;
  }
  try {
    return await googleDrive.deleteFile(fileId);
  } catch (err) {
    console.warn(`⚠ Failed to delete Drive file ${fileId}:`, err.message);
    return false;
  }
}

/**
 * Delete a local file from disk.
 * @param {string} localFileId  - "local_<filename>" prefix format
 */
function deleteLocalFile(localFileId) {
  if (!localFileId || !localFileId.startsWith("local_")) return;
  const fileName = localFileId.substring(6);
  const filePath = path.join(__dirname, "..", "uploads", fileName);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    console.log(`✓ Deleted local file: ${fileName}`);
  }
}

module.exports = {
  googleDrive,
  getShortDriveUrl,
  extractDriveFileId,
  uploadToDrive,
  uploadToLocal,
  deleteFromDrive,
  deleteLocalFile,
};
