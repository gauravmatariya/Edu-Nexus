# Quick Start Guide - Google Drive Integration

Get your application running with Google Drive storage in 5 minutes.

## Prerequisites

- Node.js installed
- MongoDB Atlas URI (existing setup)
- Google account for OAuth

## Step 1: Get Google Credentials (3 minutes)

1. Visit [Google Cloud Console](https://console.cloud.google.com/projectselector2/iam-admin/serviceaccounts?supportedpurview=project)
2. Create a new project or select existing
3. Enable Google Drive API:
   - Search "Google Drive API" in Library
   - Click Enable
4. Create OAuth 2.0 Credentials:
   - Go to Credentials
   - Create Credentials → OAuth 2.0 Client ID
   - Choose Web Application
   - Add `http://localhost:5000/auth/google/callback`
   - Save **Client ID** and **Client Secret**

## Step 2: Update Environment (1 minute)

Edit `backend/.env`:

```env
# Keep existing
MONGODB_URI=your_existing_uri

# Add these
GOOGLE_CLIENT_ID=your_client_id_here
GOOGLE_CLIENT_SECRET=your_client_secret_here
GOOGLE_REDIRECT_URI=http://localhost:5000/auth/google/callback
```

## Step 3: Install & Restart (1 minute)

```bash
cd backend
npm install
npm start
```

Expected output:
```
✓ Server running on http://localhost:5000
✓ Google Drive Auth: ✓ Ready
✓ MongoDB Atlas connected successfully
```

## Step 4: Test It (1 minute)

1. Open http://localhost:3000
2. Add a new student with a file
3. Click "View Document" - should open Google Drive viewer
4. Click "Submit" → export as Excel
5. Download contains Google Drive URLs ✓

## Done! 🎉

Your application now:
- ✅ Stores files in Google Drive
- ✅ Keeps URLs in MongoDB
- ✅ Exports data with shareable links
- ✅ Automatically cleans up old files

## Next Steps

- Read [Google Drive Integration Guide](./GOOGLE_DRIVE_INTEGRATION.md) for details
- Follow [Migration Guide](./MIGRATION_GUIDE.md) if you have existing data
- Configure production URLs when deploying

## Common Issues

### "Google Drive not authenticated"
- Check Client ID and Secret in `.env`
- Restart backend server
- Clear browser cache

### Files not uploading
- Verify Google API enabled in Cloud Console
- Check file size < 50MB
- Review server logs for details

### Exports don't have URLs
- Ensure backend is running
- Check MongoDB connection
- Verify students have marksheet data

## Architecture Change

```
Before: File → Backend → Database (Binary) → Export (Binary)
After:  File → Backend → Google Drive → Database (URL) → Export (URL)
```

Benefits:
- Smaller database
- Faster queries
- Unlimited storage
- User owns files
- Shareable links
- Automatic cleanup on delete

## Support

Full documentation:
- [Setup Guide](./GOOGLE_DRIVE_INTEGRATION.md)
- [Migration Guide](./MIGRATION_GUIDE.md)
- [API Reference](./GOOGLE_DRIVE_INTEGRATION.md#api-reference-summary)

Questions? Check the troubleshooting sections in the full guides.
