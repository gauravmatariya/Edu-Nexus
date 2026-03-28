/**
 * Google Drive Integration Service
 * Handles file uploads, deletions, and URL management
 */

const { google } = require("googleapis");
const path = require("path");

const fs = require("fs");

class GoogleDriveService {
  constructor() {
    this.oauth2Client = null;
    this.drive = null;
    this.isAuthenticated = false;
    this.TOKEN_PATH = path.join(__dirname, "tokens.json");
  }

  /**
   * Initialize OAuth2 client with credentials
   */
  /**
   * Initialize OAuth2 client with credentials
   */
  initializeOAuth() {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:5000/auth/google/callback";

    // Debug log to help troubleshooting
    console.log("Initializing Google OAuth with Redirect URI:", redirectUri);

    // Check for missing credentials
    if (!clientId || !clientSecret) {
      console.warn("⚠ Missing Google OAuth credentials. Please check flow in backend/.env");
      return null;
    }

    // Check for placeholders
    if (clientId.includes("YOUR_CLIENT_ID_HERE") || clientSecret.includes("YOUR_CLIENT_SECRET_HERE")) {
      console.warn("⚠ Google OAuth credentials in .env are still placeholders. Please update them.");
      return null;
    }

    try {
      this.oauth2Client = new google.auth.OAuth2(
        clientId,
        clientSecret,
        redirectUri
      );

      // Try to load saved tokens
      this.loadCredentials();

      return this.oauth2Client;
    } catch (error) {
      console.error("Error initializing OAuth client:", error.message);
      return null;
    }
  }

  /**
   * Get authorization URL for user
   */
  getAuthUrl() {
    if (!this.oauth2Client) {
      this.initializeOAuth();
    }

    if (!this.oauth2Client) {
      // specific checks to throw useful errors
      if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        throw new Error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in .env file");
      }
      if (process.env.GOOGLE_CLIENT_ID.includes("YOUR_CLIENT_ID_HERE")) {
        throw new Error("GOOGLE_CLIENT_ID is still the default placeholder. Please update backend/.env with valid credentials.");
      }
      throw new Error("Google OAuth credentials invalid or missing. Check server logs.");
    }

    return this.oauth2Client.generateAuthUrl({
      access_type: "offline",
      scope: [
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/userinfo.profile",
        "https://www.googleapis.com/auth/spreadsheets"
      ],
      prompt: "consent" // Force refresh token generation
    });
  }

  /**
   * Exchange authorization code for tokens
   */
  async exchangeCodeForToken(code) {
    try {
      if (!this.oauth2Client) {
        this.initializeOAuth();
      }

      const { tokens } = await this.oauth2Client.getToken(code);
      this.oauth2Client.setCredentials(tokens);
      this.drive = google.drive({ version: "v3", auth: this.oauth2Client });
      this.isAuthenticated = true;

      // Save tokens for persistence
      this.saveCredentials(tokens);

      return {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresIn: tokens.expiry_date
      };
    } catch (error) {
      console.error("Error exchanging auth code:", error.message);
      throw new Error("Failed to authenticate with Google Drive");
    }
  }

  /**
   * Save credentials to disk
   */
  saveCredentials(tokens) {
    try {
      const payload = JSON.stringify(tokens);
      fs.writeFileSync(this.TOKEN_PATH, payload);
      console.log("✓ Google Drive tokens saved to", this.TOKEN_PATH);
    } catch (err) {
      console.error("Error saving tokens:", err);
    }
  }

  /**
   * Load credentials from disk
   */
  loadCredentials() {
    try {
      if (fs.existsSync(this.TOKEN_PATH)) {
        const payload = fs.readFileSync(this.TOKEN_PATH);
        const tokens = JSON.parse(payload);

        if (this.oauth2Client) {
          this.oauth2Client.setCredentials(tokens);
          this.drive = google.drive({ version: "v3", auth: this.oauth2Client });
          this.isAuthenticated = true;
          console.log("✓ Loaded saved Google Drive credentials");
        }
      }
    } catch (err) {
      console.error("Error loading saved tokens:", err);
    }
  }

  /**
   * Set credentials from stored tokens (InMemory or passed implicitly)
   * This is kept for backward compatibility but loadCredentials is preferred
   */
  setCredentials(tokens) {
    if (!this.oauth2Client) {
      this.initializeOAuth();
    }

    this.oauth2Client.setCredentials({
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expiry_date: tokens.expiresIn
    });

    this.drive = google.drive({ version: "v3", auth: this.oauth2Client });
    this.isAuthenticated = true;

    // Also save them
    this.saveCredentials({
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expiry_date: tokens.expiresIn
    });
  }

  /**
   * Fast folder resolution utility
   * Creates or returns the specified folder within the parent
   */
  async getOrCreateFolder(folderName, parentFolderId = null) {
    if (!this.drive && this.oauth2Client) {
      this.drive = google.drive({ version: "v3", auth: this.oauth2Client });
    }

    if (!this.drive) {
      throw new Error("Google Drive not initialized.");
    }

    // Prepare exactly matched query to pinpoint exactly this folder name
    let parentQuery = parentFolderId ? ` and '${parentFolderId}' in parents` : "";
    let query = `mimeType='application/vnd.google-apps.folder' and name='${folderName}' and trashed=false${parentQuery}`;

    try {
      const response = await this.drive.files.list({
        q: query,
        fields: "files(id, name)",
        spaces: "drive",
      });

      if (response.data.files.length > 0) {
        return response.data.files[0].id; // Folder exists
      } else {
        // Create new folder
        const fileMetadata = {
          name: folderName,
          mimeType: "application/vnd.google-apps.folder",
          ...(parentFolderId && { parents: [parentFolderId] }),
        };

        const folder = await this.drive.files.create({
          resource: fileMetadata,
          fields: "id",
        });

        // Set folder as public explicitly so children inherit visibility gracefully
        try {
          await this.drive.permissions.create({
            fileId: folder.data.id,
            requestBody: { role: "reader", type: "anyone" }
          });
        } catch (e) {
          console.warn(`Warn: Could not public-share folder ${folderName}`, e.message);
        }

        console.log(`✓ Created new Drive folder: ${folderName}`);
        return folder.data.id;
      }
    } catch (err) {
      console.error(`Failed to get or create folder ${folderName}`, err);
      throw err;
    }
  }

  /**
   * Upload file to Google Drive
   * @param {Buffer} fileBuffer - File content
   * @param {string} originalName - Original file name
   * @param {string} mimeType - File MIME type
   * @param {string} folderId - Optional folder ID to upload to
   * @returns {Promise<Object>} {fileId, webViewLink, webContentLink}
   */
  async uploadFile(fileBuffer, originalName, mimeType, folderId = null) {
    // Auto-reconnect if we have client but no drive instance
    if (!this.drive && this.oauth2Client) {
      this.drive = google.drive({ version: "v3", auth: this.oauth2Client });
    }

    if (!this.drive) {
      throw new Error("Google Drive not initialized. Please authenticate first.");
    }

    const fileName = `${Date.now()}_${originalName}`;
    const fileMetadata = {
      name: fileName,
      ...(folderId && { parents: [folderId] })
    };
    const media = {
      mimeType: mimeType,
      body: Buffer.isBuffer(fileBuffer)
        ? require("stream").Readable.from(fileBuffer)
        : fileBuffer
    };

    let uploadedFileId = null;

    try {
      // Step 1: Upload File
      const response = await this.drive.files.create({
        resource: fileMetadata,
        media: media,
        fields: "id, webViewLink, webContentLink, mimeType, size"
      });
      const file = response.data;
      uploadedFileId = file.id;

      // Step 2: Verify File Exists
      await this.drive.files.get({ fileId: uploadedFileId });

      // Step 3: Auto Set Public Permission
      await this.drive.permissions.create({
        fileId: uploadedFileId,
        requestBody: {
          role: "reader",
          type: "anyone"
        }
      });

      // Step 4: Verify Permission Applied
      const permResponse = await this.drive.permissions.list({ fileId: uploadedFileId });
      const permissions = permResponse.data.permissions || [];
      const hasPublicPermission = permissions.some(
        p => p.type === "anyone" && p.role === "reader"
      );

      if (!hasPublicPermission) {
        throw new Error("Failed to verify public permission for the file.");
      }

      console.log(`✓ File verified and public permission set on Google Drive: ${uploadedFileId}`);

      // Step 5: Return data (Saved to DB only if success)
      return {
        fileId: file.id,
        fileName: fileName,
        webViewLink: file.webViewLink,
        webContentLink: file.webContentLink,
        mimeType: file.mimeType,
        size: file.size
      };
    } catch (error) {
      console.error("Google Drive API Error:", error.message);

      // Step 6: Rollback Protection
      if (uploadedFileId) {
        try {
          await this.drive.files.delete({ fileId: uploadedFileId });
          console.log(`↺ Rollback successful: Deleted orphan file ${uploadedFileId}`);
        } catch (deleteError) {
          console.error(`⚠ Rollback failed: Could not delete orphan file ${uploadedFileId}`, deleteError.message);
        }
      }

      // If error is due to invalid credentials, try to refresh or warn
      if (error.message && (error.message.includes('invalid_grant') || error.code === 401)) {
        throw new Error("Google Drive token expired. Please re-authenticate at /auth/google");
      }

      throw new Error(`Failed to upload or verify file: ${error.message}`);
    }
  }
  /**
   * Delete file from Google Drive
   */
  async deleteFile(fileId) {
    try {
      if (!this.drive) {
        throw new Error("Google Drive not initialized");
      }

      await this.drive.files.delete({
        fileId: fileId
      });

      console.log(`✓ File deleted from Google Drive: ${fileId}`);
      return true;
    } catch (error) {
      console.error("Google Drive delete error:", error.message);
      // Don't throw - allow operation to continue even if delete fails
      return false;
    }
  }

  /**
   * Get file metadata from Google Drive
   */
  async getFileMetadata(fileId) {
    try {
      if (!this.drive) {
        throw new Error("Google Drive not initialized");
      }

      const response = await this.drive.files.get({
        fileId: fileId,
        fields: "id, name, webViewLink, webContentLink, mimeType, size, createdTime"
      });

      return response.data;
    } catch (error) {
      console.error("Google Drive metadata error:", error.message);
      throw new Error(`Failed to get file metadata: ${error.message}`);
    }
  }

  /**
   * Export spreadsheet as Excel file
   * @param {string} fileId - The Google Spreadsheet ID
   * @returns {Promise<stream.Readable>}
   */
  async exportSpreadsheet(fileId) {
    if (!this.drive) {
      if (this.oauth2Client) {
        this.drive = google.drive({ version: "v3", auth: this.oauth2Client });
      } else {
        throw new Error("Google Drive not initialized. Please authenticate first.");
      }
    }
    
    try {
      const response = await this.drive.files.export(
        {
          fileId: fileId,
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
        { responseType: "stream" }
      );
      
      return response.data;
    } catch (error) {
      console.error("Error exporting spreadsheet:", error.message);
      throw new Error(`Failed to export spreadsheet: ${error.message}`);
    }
  }

  /**
   * Extract file ID from Google Drive URL
   */
  extractFileIdFromUrl(url) {
    if (!url) return null;
    const match = url.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : null;
  }

  /**
   * Get authenticated user profile info
   */
  async getUserProfile() {
    try {
      if (!this.oauth2Client) return null;

      const oauth2 = google.oauth2({
        auth: this.oauth2Client,
        version: 'v2'
      });

      const { data } = await oauth2.userinfo.get();
      return data;
    } catch (error) {
      console.error("Error fetching user profile:", error.message);
      return null;
    }
  }

  /**
   * Check if Google Drive is authenticated
   */
  isReady() {
    return this.isAuthenticated && this.drive !== null;
  }

  getOAuthClient() {
    return this.oauth2Client;
  }
}

// Export singleton instance
module.exports = new GoogleDriveService();
