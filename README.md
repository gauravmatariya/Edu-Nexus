# Student Data Management System

A full-stack web application for managing student information with **Google Drive file storage**.

## Key Features

- ✅ Add, view, edit, and delete student records
- ✅ **Upload marksheets directly to Google Drive** (not stored locally)
- ✅ **Store only shareable Google Drive URLs** in database
- ✅ Search students by name
- ✅ **Export data with Google Drive URLs** (Excel, CSV, JSON)
- ✅ Automatic file cleanup on student deletion
- ✅ Clean, modern UI with responsive design

## What's New: Google Drive Integration

This application now uses **Google Drive as primary storage** for all marksheet files:

| Aspect | Before | After |
|--------|--------|-------|
| File Storage | Local Database (MongoDB) | Google Drive |
| Database Size | Large (binary files) | Small (URLs only) |
| Export Format | Binary embedded | Shareable URLs |
| File Access | Through app only | Direct Google Drive |
| Storage Limit | Database limit | User's Drive quota |
| Auto Cleanup | Manual | Automatic |

### Benefits

✨ **Smaller Database** - URLs are ~100x smaller than files
⚡ **Faster Queries** - No large binary data transfers
🔗 **Shareable** - Export files with direct Google Drive links
🗂️ **Unlimited Storage** - User's Google Drive capacity
🔄 **Auto Cleanup** - Deleted students' files removed from Drive
🔒 **Secure** - Files encrypted in Google Drive

## Project Structure

```
├── backend/
│   ├── .env                            # Environment variables (with Google credentials)
│   ├── server.js                       # Express API with Google Drive integration
│   ├── googleDrive.js                  # Google Drive service (NEW)
│   ├── package.json                    # Dependencies (includes googleapis)
│   └── migrate.js                      # Migration script for existing data
├── frontend/
│   ├── src/
│   │   ├── App.js                      # Updated for new export endpoints
│   │   ├── App.css
│   │   └── index.js
│   └── package.json
├── QUICK_START.md                      # 5-minute setup guide (NEW)
├── GOOGLE_DRIVE_INTEGRATION.md         # Full technical documentation (NEW)
├── MIGRATION_GUIDE.md                  # Migrate existing data (NEW)
└── README.md                           # This file
```

## Quick Start (5 Minutes)

### 1. Get Google Credentials
- Go to [Google Cloud Console](https://console.cloud.google.com)
- Enable Google Drive API
- Create OAuth 2.0 credentials (Web Application)
- Add redirect URI: `http://localhost:5000/auth/google/callback`

### 2. Configure Backend
```bash
cd backend
cp .env.example .env
# Edit .env and add:
# GOOGLE_CLIENT_ID=your_id
# GOOGLE_CLIENT_SECRET=your_secret
```

### 3. Install & Run
```bash
npm install
npm start
```

### 4. Test
Open http://localhost:3000 and upload a file - it goes directly to Google Drive! ✓

## Configuration

Create `.env` file in the `backend` folder:
```
MONGODB_URI=mongodb+srv://user:password@cluster.mongodb.net/database
PORT=5000
```

## Running the Application

### Development Mode

**Terminal 1 - Start Backend:**
```bash
cd backend
npm start
# Server runs on http://localhost:5000
```

**Terminal 2 - Start Frontend:**
```bash
cd frontend
npm start
# App runs on http://localhost:3000
```

### Production Build

```bash
cd frontend
npm run build
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/student` | Create student |
| GET | `/student` | Get all students |
| PUT | `/student/:id` | Update student |
| DELETE | `/student/:id` | Delete student |
| GET | `/student/:id/marksheet` | Download marksheet |

## Technology Stack

**Backend:**
- Express.js
- MongoDB + Mongoose
- Multer (file uploads)
- CORS

**Frontend:**
- React 19
- Axios
- XLSX (export)

## Browser Compatibility

- Chrome, Firefox, Safari, Edge (latest versions)

## License

ISC
