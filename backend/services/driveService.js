/**
 * services/driveService.js
 *
 * Per-user Google Drive service factory.
 *
 * Instead of a singleton with shared state, every call creates an
 * OAuth2 client loaded with THAT user's tokens from MongoDB.
 *
 * Public API:
 *   getOAuthClient()                              → shared OAuth2 client for redirect URLs
 *   getAuthUrl(state)                             → Google consent URL with encoded state
 *   exchangeCodeAndSaveTokens(userId, code)       → trade auth code for tokens, persist to DB
 *   getDriveForUser(userId)                       → authenticated drive instance for user
 *   uploadFileForUser(userId, buffer, name, mime) → upload a file, return link
 *   deleteFileForUser(userId, fileId)             → delete a file
 *   getStatusForUser(userId)                      → { connected, email }
 *   disconnectUser(userId)                        → revoke + clear tokens in DB
 */

const { google } = require("googleapis");
const { Readable } = require("stream");
const { User }    = require("../models/User");

// ── OAuth2 client (shared, stateless — only used to generate URLs & exchange codes) ──
function buildOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI || "http://localhost:5000/auth/google/callback"
  );
}

/**
 * Generate the Google consent-screen URL.
 * @param {string} state - opaque value forwarded through OAuth round-trip (e.g. JWT userId)
 */
function getAuthUrl(state = "") {
  const client = buildOAuthClient();
  return client.generateAuthUrl({
    access_type: "offline",
    prompt:      "consent",        // always get refresh_token
    scope: [
      "https://www.googleapis.com/auth/drive.file",
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/userinfo.profile",
    ],
    state,
  });
}

/**
 * Exchange the one-time code for tokens and persist them to the user document.
 * @param {string} userId - the user's custom UUID (from JWT payload)
 * @param {string} code   - authorization code from Google callback
 * @returns {{ email: string }} connected Google account email
 */
async function exchangeCodeAndSaveTokens(userId, code) {
  const client = buildOAuthClient();
  const { tokens } = await client.getToken(code);

  // access_token is ALWAYS present. refresh_token is only sent on first consent.
  // We NEVER throw if refresh_token is missing — we just keep the existing one.
  if (!tokens.access_token) {
    throw new Error("Google did not return an access_token. Please try again.");
  }

  // Fetch connected Google account email
  client.setCredentials(tokens);
  const oauth2 = google.oauth2({ version: "v2", auth: client });
  const { data: profile } = await oauth2.userinfo.get();

  // Build update — only overwrite refresh_token if Google sent a new one
  const update = {
    "google.access_token": tokens.access_token,
    "google.expiry_date":  tokens.expiry_date || null,
    "google.email":        profile.email      || null,
  };
  if (tokens.refresh_token) {
    update["google.refresh_token"] = tokens.refresh_token;
  }

  await User.findOneAndUpdate({ userId }, { $set: update });

  console.log(`✅ Google Drive connected for user ${userId} (${profile.email})`);
  return { email: profile.email };
}

/**
 * Build an authenticated Google Drive v3 instance for a specific user.
 * Automatically refreshes the access token if expired.
 * @param {string} userId
 * @returns {import('googleapis').drive_v3.Drive}
 */
async function getDriveForUser(userId) {
  const mongoose = require("mongoose");
  const orConditions = [{ userId }];
  if (mongoose.Types.ObjectId.isValid(userId)) {
    orConditions.push({ _id: userId });
  }
  const user = await User.findOne({ $or: orConditions }, { google: 1 });

  if (!user) throw new Error("User not found.");
  if (!user.google?.refresh_token) {
    throw new Error(
      `User ${userId} has not connected Google Drive. ` +
      "Please visit /auth/google to authorise."
    );
  }

  const client = buildOAuthClient();
  client.setCredentials({
    access_token:  user.google.access_token,
    refresh_token: user.google.refresh_token,
    expiry_date:   user.google.expiry_date,
  });

  // Auto-persist refreshed access token back to MongoDB
  client.on("tokens", async (newTokens) => {
    const update = {};
    if (newTokens.access_token) update["google.access_token"] = newTokens.access_token;
    if (newTokens.expiry_date)  update["google.expiry_date"]  = newTokens.expiry_date;
    if (newTokens.refresh_token) update["google.refresh_token"] = newTokens.refresh_token;
    if (Object.keys(update).length) {
      await User.findOneAndUpdate({ userId }, update).catch(() => {});
    }
  });

  return google.drive({ version: "v3", auth: client });
}

/**
 * Upload a file to the user's Google Drive.
 * @param {string}          userId
 * @param {Buffer|Readable} fileBuffer
 * @param {string}          originalName
 * @param {string}          mimeType
 * @param {string|null}     folderId    - optional Drive folder ID
 * @returns {{ fileId, fileName, webViewLink, webContentLink }}
 */
async function uploadFileForUser(userId, fileBuffer, originalName, mimeType, folderId = null) {
  const drive    = await getDriveForUser(userId);
  const fileName = `${Date.now()}_${originalName}`;

  const fileMetadata = {
    name: fileName,
    ...(folderId && { parents: [folderId] }),
  };

  const media = {
    mimeType,
    body: Buffer.isBuffer(fileBuffer) ? Readable.from(fileBuffer) : fileBuffer,
  };

  let uploadedFileId = null;
  try {
    const { data: file } = await drive.files.create({
      requestBody: fileMetadata,
      media,
      fields: "id, webViewLink, webContentLink, mimeType, size",
    });
    uploadedFileId = file.id;

    // Make file publicly viewable
    await drive.permissions.create({
      fileId:      uploadedFileId,
      requestBody: { role: "reader", type: "anyone" },
    });

    console.log(`✅ File uploaded to Drive for user ${userId}: ${uploadedFileId}`);

    return {
      fileId:         file.id,
      fileName,
      webViewLink:    file.webViewLink,
      webContentLink: file.webContentLink,
      mimeType:       file.mimeType,
      size:           file.size,
    };
  } catch (err) {
    // Rollback on failure
    if (uploadedFileId) {
      await drive.files.delete({ fileId: uploadedFileId }).catch(() => {});
    }
    console.error(`Drive upload error for user ${userId}:`, err.message);
    throw new Error(`Failed to upload file: ${err.message}`);
  }
}

/**
 * Delete a file from the user's Google Drive.
 */
async function deleteFileForUser(userId, fileId) {
  const drive = await getDriveForUser(userId);
  await drive.files.delete({ fileId });
  console.log(`✅ Drive file ${fileId} deleted for user ${userId}`);
}

/**
 * Return connection status for a user.
 * @returns {{ connected: boolean, email: string|null }}
 */
async function getStatusForUser(userId) {
  const mongoose = require("mongoose");
  const orConditions = [{ userId }];
  if (mongoose.Types.ObjectId.isValid(userId)) {
    orConditions.push({ _id: userId });
  }
  const user = await User.findOne({ $or: orConditions }, { google: 1 });
  if (!user) return { connected: false, email: null };
  // Connected = access_token is stored (satisfies the requirement)
  const connected = !!(user.google?.access_token);
  return {
    connected,
    email: user.google?.email || null,
  };
}

/**
 * Revoke the user's Google token and clear from DB.
 */
async function disconnectUser(userId) {
  const mongoose = require("mongoose");
  const orConditions = [{ userId }];
  if (mongoose.Types.ObjectId.isValid(userId)) {
    orConditions.push({ _id: userId });
  }
  const user = await User.findOne({ $or: orConditions }, { google: 1 });
  if (!user) throw new Error("User not found.");

  if (user.google?.access_token) {
    const client = buildOAuthClient();
    client.setCredentials({ access_token: user.google.access_token });
    await client.revokeCredentials().catch(() => {});   // best-effort
  }

  await User.findOneAndUpdate(
    { userId },
    { "google.access_token": null, "google.refresh_token": null,
      "google.expiry_date": null,  "google.email": null }
  );

  console.log(`✅ Google Drive disconnected for user ${userId}`);
}

module.exports = {
  getAuthUrl,
  exchangeCodeAndSaveTokens,
  getDriveForUser,
  uploadFileForUser,
  deleteFileForUser,
  getStatusForUser,
  disconnectUser,
};
