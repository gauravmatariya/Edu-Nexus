# Google Drive Integration Guide

## Overview

Your application now uses **Google Drive as the primary storage for marksheet files**. Only Google Drive URLs are stored in the database and export files, while the actual files are safely stored in Google Drive.

## Architecture Changes

### Before (Local Storage)
```
Client -> Upload File -> Backend -> Save Binary Data to MongoDB -> Export with binary data
```

### After (Google Drive Storage)
```
Client -> Upload File -> Backend -> Upload to Google Drive -> Store URL in MongoDB -> Export with URLs
```

## Setup Instructions

### 1. Create Google OAuth Credentials

Follow these steps to get your Google Drive API credentials:

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create a new project (or select existing)
3. Enable Google Drive API:
   - Navigate to "APIs & Services" → "Library"
   - Search for "Google Drive API"
   - Click "Enable"
4. Create OAuth 2.0 Credentials:
   - Go to "APIs & Services" → "Credentials"
   - Click "Create Credentials" → "OAuth 2.0 Client ID"
   - Choose "Web Application"
   - Add Authorized Redirect URIs:
     - `http://localhost:5000/auth/google/callback` (local development)
     - Your production URL when deploying
   - Save your **Client ID** and **Client Secret**

### 2. Configure Environment Variables

Update your `.env` file in the `backend/` directory:

```env
# MongoDB
MONGODB_URI=your_mongodb_uri

# Google Drive OAuth
GOOGLE_CLIENT_ID=your_client_id_from_step_1
GOOGLE_CLIENT_SECRET=your_client_secret_from_step_1
GOOGLE_REDIRECT_URI=http://localhost:5000/auth/google/callback

# Server
PORT=5000
FRONTEND_URL=http://localhost:3000
```

### 3. Install Dependencies

Run in the `backend/` directory:

```bash
npm install
```

This installs the new packages:
- `googleapis` - Google Drive API client
- `google-auth-library` - OAuth 2.0 handling
- `xlsx` - Excel export support (already present)

## API Endpoints

### Authentication

#### `GET /auth/google`
Redirects user to Google OAuth login page. User grants permission to access their Google Drive.

**Response:** Redirects to Google's authentication page

---

#### `GET /auth/google/callback`
OAuth callback endpoint (handled automatically by Google).

**Response:**
```json
{
  "message": "✓ Successfully authenticated with Google Drive",
  "tokens": {
    "accessToken": "...",
    "refreshToken": "...",
    "expiresIn": 1234567890
  }
}
```

---

#### `GET /auth/google/status`
Check current authentication status with Google Drive.

**Response:**
```json
{
  "authenticated": true,
  "message": "✓ Google Drive authenticated"
}
```

### Student Management

#### `POST /student`
Create a new student with marksheet upload to Google Drive.

**Required:**
- `firstName` (string)
- `lastName` (string)
- `marksheet` (file - PDF, JPEG, PNG, DOC, DOCX, XLS, XLSX)

**Response:**
```json
{
  "message": "Student added",
  "student": {
    "_id": "...",
    "firstName": "John",
    "lastName": "Doe",
    "marksheet": {
      "googleDriveFileId": "file_id",
      "googleDriveUrl": "https://drive.google.com/file/d/file_id/view",
      "fileName": "1234567890_document.pdf",
      "contentType": "application/pdf",
      "uploadedAt": "2026-01-27T12:00:00Z"
    }
  }
}
```

---

#### `GET /student`
Retrieve all students (without sensitive tokens).

**Response:**
```json
[
  {
    "_id": "...",
    "firstName": "John",
    "lastName": "Doe",
    "marksheet": {
      "googleDriveUrl": "https://drive.google.com/file/d/file_id/view",
      "fileName": "1234567890_document.pdf",
      "contentType": "application/pdf"
    }
  }
]
```

---

#### `GET /student/:id`
Get a single student by ID.

---

#### `PUT /student/:id`
Update student name or marksheet.

**Parameters:**
- `firstName` (optional)
- `lastName` (optional)
- `marksheet` (optional file)

**Behavior:**
- If new marksheet is uploaded, old file is automatically deleted from Google Drive
- URL in database is updated to new Google Drive URL

---

#### `DELETE /student/:id`
Delete student and associated Google Drive file.

**Behavior:**
- Student removed from MongoDB
- Associated file deleted from Google Drive
- Cleanup is automatic

---

#### `GET /student/:id/marksheet`
View the marksheet (redirects to Google Drive viewer).

**Response:** Redirects to Google Drive file viewer

---

#### `GET /student/:id/marksheet/url`
Get just the Google Drive URL (useful for debugging).

**Response:**
```json
{
  "url": "https://drive.google.com/file/d/file_id/view",
  "fileName": "1234567890_document.pdf"
}
```

### Export Endpoints

#### `GET /export/excel`
Export all students as Excel (.xlsx) with Google Drive URLs in Marksheet column.

**Response:** Excel file download
```
| No | FirstName | LastName | Marksheet                                            |
|----|-----------|----------|------------------------------------------------------|
| 1  | John      | Doe      | https://drive.google.com/file/d/abc123/view         |
| 2  | Jane      | Smith    | https://drive.google.com/file/d/xyz789/view         |
```

---

#### `GET /export/csv`
Export all students as CSV with Google Drive URLs.

---

#### `GET /export/json`
Export all students as JSON with Google Drive URLs.

## Frontend Integration

No UI changes needed! The frontend works exactly as before. Here's how it works transparently:

1. **User uploads file** → Sent to `/student` endpoint
2. **Backend uploads to Google Drive** → Gets URL
3. **Backend stores URL in MongoDB** → Not the file
4. **File is deleted from server memory** → Not stored locally
5. **Exports contain URLs** → Clickable links to Google Drive files

### View Marksheet

When user clicks "View Document":
- Frontend requests `/student/:id/marksheet`
- Backend redirects to Google Drive
- Google Drive opens file in viewer (or downloads based on settings)

## Data Storage

### MongoDB Schema

```javascript
{
  firstName: String,
  lastName: String,
  marksheet: {
    googleDriveFileId: String,      // Unique ID in Google Drive
    googleDriveUrl: String,          // Shareable URL
    fileName: String,                // Original filename with timestamp
    contentType: String,             // MIME type
    uploadedAt: Date                 // Upload timestamp
  },
  createdAt: Date,
  updatedAt: Date
}
```

### What's NOT Stored

- ❌ File binary data
- ❌ File content
- ❌ Base64 encoded files
- ❌ Local file paths

### What IS Stored

- ✅ Google Drive file ID
- ✅ Shareable Google Drive URL
- ✅ Original filename (with timestamp)
- ✅ MIME type
- ✅ Upload timestamp

## Security & Permissions

### File Permissions

When a file is uploaded to Google Drive:
1. File is created in user's Drive
2. Permissions automatically set to:
   - **Role:** Reader (view-only)
   - **Type:** Anyone (shareable link)
3. File is accessible via shareable URL

### Data Safety

- **Database:** Contains only URLs and metadata (safe to export)
- **Google Drive:** Actual files (user's Drive, encrypted at rest)
- **Server:** No permanent storage (files deleted after upload)
- **Backups:** Database backups only contain URLs

### Sensitive Data

- OAuth tokens are stored in MongoDB but **never sent to frontend**
- Tokens are excluded from API responses via `toJSON()` method
- Private user tokens not exposed in exports

## Error Handling

### Common Issues

#### "Google Drive not authenticated"
```json
{
  "error": "Google Drive not authenticated",
  "authUrl": "/auth/google",
  "message": "Please authenticate with Google Drive first"
}
```

**Solution:** Redirect user to `/auth/google` endpoint

---

#### "Failed to upload file to Google Drive"

Possible causes:
- Google Drive API quota exceeded
- File size too large
- Invalid file type
- Network connectivity issue

**Solution:** Check server logs, verify Google API credentials

---

#### File Not Deleted During Update

If old file deletion fails:
- Upload of new file succeeds
- URL in database is updated
- Old file remains in Google Drive (orphaned)
- Application continues normally

Can be cleaned manually via Google Drive interface.

## Workflow Examples

### Creating a Student

```bash
curl -X POST http://localhost:5000/student \
  -F "firstName=John" \
  -F "lastName=Doe" \
  -F "marksheet=@marksheet.pdf"
```

**Behind the scenes:**
1. File received as multipart form data
2. Uploaded to Google Drive
3. Google Drive returns file ID and URL
4. Student record created with URL (not file)
5. Response includes Google Drive URL

### Updating Marksheet

```bash
curl -X PUT http://localhost:5000/student/123 \
  -F "marksheet=@new_marksheet.pdf"
```

**Behind the scenes:**
1. Old file ID retrieved from database
2. Old file deleted from Google Drive
3. New file uploaded to Google Drive
4. New URL stored in database
5. Old file no longer accessible

### Exporting Data

```bash
# Get Excel with URLs
curl http://localhost:5000/export/excel -o students.xlsx

# Get CSV with URLs
curl http://localhost:5000/export/csv -o students.csv

# Get JSON with URLs
curl http://localhost:5000/export/json -o students.json
```

**All files contain Google Drive URLs in the Marksheet column.**

## Performance Considerations

### Upload Speed

- File upload time depends on file size and network
- Larger files take longer to upload to Google Drive
- Server keeps file in memory during upload (50MB max)

### Database Performance

- Database queries are faster (no large binary data)
- Indexes on firstName, lastName remain
- URLs are small (shorter than storing files)

### Storage

- **MongoDB:** ~1KB per student record (vs 5-50MB with files)
- **Google Drive:** Unlimited storage (user's account)
- **Server:** No persistent storage needed

## Troubleshooting

### View Server Logs

Check the terminal running `npm start` for detailed logs:

```
✓ Server running on http://localhost:5000
✓ Google Drive Auth: ✓ Ready
✓ MongoDB Atlas connected successfully
✓ File uploaded to Google Drive: file_id_12345
✓ POST /student - Student created: student_id_789
```

### Test Authentication

```bash
curl http://localhost:5000/auth/google/status
# Should return: {"authenticated": true, "message": "✓ Google Drive authenticated"}
```

### Manual File Management

- Files uploaded to your Google Drive can be viewed, shared, or deleted from [Google Drive](https://drive.google.com)
- Search for files by timestamp in filename
- Check file sharing settings as needed

## Next Steps

1. **Set up Google OAuth credentials** (see Setup Instructions)
2. **Update `.env` file** with credentials
3. **Run `npm install`** to install new packages
4. **Restart backend server** (`npm start`)
5. **Test with frontend** - Create a student and upload a file
6. **Export data** - Download Excel/CSV/JSON and verify URLs are included

## API Reference Summary

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/auth/google` | Start authentication |
| GET | `/auth/google/callback` | OAuth callback |
| GET | `/auth/google/status` | Check auth status |
| POST | `/student` | Create student with file upload |
| GET | `/student` | Get all students |
| GET | `/student/:id` | Get single student |
| PUT | `/student/:id` | Update student/marksheet |
| DELETE | `/student/:id` | Delete student & file |
| GET | `/student/:id/marksheet` | View file (redirect) |
| GET | `/student/:id/marksheet/url` | Get URL only |
| GET | `/export/excel` | Export as Excel |
| GET | `/export/csv` | Export as CSV |
| GET | `/export/json` | Export as JSON |

## Support

For issues with:
- **Google API:** Check [Google API Documentation](https://developers.google.com/drive/api)
- **MongoDB:** Check [MongoDB Docs](https://docs.mongodb.com)
- **Express:** Check [Express.js Docs](https://expressjs.com)
