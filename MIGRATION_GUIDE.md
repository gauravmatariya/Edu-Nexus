# Data Migration Guide

If you have existing student records in your database with binary marksheet files stored locally, follow this guide to migrate to Google Drive storage.

## Before Starting

1. **Backup your database** - Create a MongoDB backup before migration
2. **Authenticate Google Drive** - Complete the [Google Drive setup](./GOOGLE_DRIVE_INTEGRATION.md)
3. **Test in development** - Run migration in a test environment first

## Migration Options

### Option 1: Automatic Migration Script (Recommended)

Create a file `backend/migrate.js`:

```javascript
require("dotenv").config();
const mongoose = require("mongoose");
const googleDrive = require("./googleDrive");

// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log("Connected to MongoDB"))
  .catch(err => {
    console.error("MongoDB connection failed:", err);
    process.exit(1);
  });

// Student schema with old format
const studentSchema = new mongoose.Schema({
  firstName: String,
  lastName: String,
  marksheet: {
    filename: String,
    contentType: String,
    data: Buffer,
    uploadedAt: Date,
    // New fields
    googleDriveFileId: String,
    googleDriveUrl: String
  }
});

const Student = mongoose.model("Student", studentSchema);

// Initialize Google Drive
try {
  googleDrive.initializeOAuth();
  console.log("✓ Google Drive initialized");
} catch (err) {
  console.error("❌ Google Drive setup failed:", err.message);
  console.error("Please ensure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set in .env");
  process.exit(1);
}

// Migration function
async function migrateStudents() {
  try {
    if (!googleDrive.isReady()) {
      console.error("❌ Google Drive not authenticated");
      process.exit(1);
    }

    // Find students with old format (has data field)
    const studentsToMigrate = await Student.find({
      "marksheet.data": { $exists: true, $ne: null }
    });

    console.log(`Found ${studentsToMigrate.length} students to migrate`);

    if (studentsToMigrate.length === 0) {
      console.log("✓ All students already migrated or no data to migrate");
      process.exit(0);
    }

    let successCount = 0;
    let failureCount = 0;

    for (const student of studentsToMigrate) {
      try {
        console.log(`Migrating ${student.firstName} ${student.lastName}...`);

        // Upload file to Google Drive
        const result = await googleDrive.uploadFile(
          student.marksheet.data,
          student.marksheet.filename,
          student.marksheet.contentType
        );

        // Update database
        student.marksheet.googleDriveFileId = result.fileId;
        student.marksheet.googleDriveUrl = result.webViewLink;
        student.marksheet.fileName = result.fileName;
        // Remove old binary data
        student.marksheet.data = undefined;

        await student.save();

        console.log(`  ✓ Successfully migrated: ${result.fileId}`);
        successCount++;
      } catch (error) {
        console.error(`  ❌ Failed to migrate: ${error.message}`);
        failureCount++;
      }
    }

    console.log("\n=== Migration Summary ===");
    console.log(`✓ Successful: ${successCount}`);
    console.log(`❌ Failed: ${failureCount}`);
    console.log(`Total: ${successCount + failureCount}`);

    if (failureCount === 0) {
      console.log("\n✓ All students successfully migrated!");
    } else {
      console.log("\n⚠ Some students failed to migrate. Check logs above.");
    }

    process.exit(failureCount > 0 ? 1 : 0);
  } catch (error) {
    console.error("Migration error:", error);
    process.exit(1);
  }
}

// Run migration
migrateStudents();
```

#### Run the migration:

```bash
cd backend
npm install
node migrate.js
```

**Output:**
```
✓ Connected to MongoDB
✓ Google Drive initialized
Found 5 students to migrate
Migrating John Doe...
  ✓ Successfully migrated: file_id_12345
Migrating Jane Smith...
  ✓ Successfully migrated: file_id_67890
...

=== Migration Summary ===
✓ Successful: 5
❌ Failed: 0
Total: 5

✓ All students successfully migrated!
```

### Option 2: Manual Migration (One by One)

If you prefer to migrate manually:

1. **Download backup** - Save existing files from database
2. **Restart server** - Ensure backend is running with new code
3. **For each student:**
   - Edit the student record
   - Upload the marksheet file again
   - Old binary data is automatically replaced with Google Drive URL

4. **Verify** - Check that `Marksheet` column shows a valid Google Drive URL

### Option 3: Fresh Start (Clean Database)

If you don't need existing data:

1. **Delete all students** - Remove student records from MongoDB
2. **Start fresh** - Begin adding new students (automatically uses Google Drive)
3. **No migration needed**

## After Migration

### Verify Migration Success

Check the database to confirm migration:

```bash
# Using MongoDB Atlas UI
# Collection: students
# View one document and verify:
# - marksheet.googleDriveFileId exists
# - marksheet.googleDriveUrl exists
# - marksheet.data does NOT exist (removed)
```

Or use this verification script:

```javascript
// Create: backend/verify-migration.js
require("dotenv").config();
const mongoose = require("mongoose");

mongoose.connect(process.env.MONGODB_URI)
  .then(async () => {
    const studentSchema = new mongoose.Schema({}, { strict: false });
    const Student = mongoose.model("Student", studentSchema, "students");

    const students = await Student.find();
    
    console.log("=== Migration Verification ===\n");
    
    students.forEach((s, i) => {
      const hasDriveUrl = !!s.marksheet?.googleDriveUrl;
      const hasOldData = !!s.marksheet?.data;
      const status = hasDriveUrl && !hasOldData ? "✓ MIGRATED" : "❌ NOT MIGRATED";
      
      console.log(`${i + 1}. ${s.firstName} ${s.lastName}: ${status}`);
      if (s.marksheet?.googleDriveUrl) {
        console.log(`   URL: ${s.marksheet.googleDriveUrl}`);
      }
    });

    process.exit(0);
  })
  .catch(err => {
    console.error("Verification failed:", err);
    process.exit(1);
  });
```

Run verification:
```bash
node verify-migration.js
```

### Test After Migration

1. **Load application** - Open http://localhost:3000
2. **View student** - Click "View Document" on migrated student
3. **Should open** - Google Drive file viewer in new tab
4. **Export data** - Download Excel/CSV/JSON
5. **Verify** - Marksheet column should contain Google Drive URLs

## Rollback (If Needed)

### If something goes wrong:

1. **Stop the server** - Press Ctrl+C
2. **Restore backup** - Restore MongoDB backup from before migration
3. **Review logs** - Check what failed
4. **Fix issues** - Correct configuration or code
5. **Try again** - Restart migration

## Troubleshooting

### "Google Drive not authenticated"

**Solution:**
- Verify `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`
- Restart the backend server
- Check Google API credentials are correct

### Migration script hangs

**Solution:**
- Check network connectivity to Google Drive API
- Verify MongoDB connection
- Check file sizes are under 50MB
- Look for errors in console

### Some files failed to upload

**Possible causes:**
- File too large (> 50MB)
- Invalid MIME type
- Google Drive quota exceeded
- Network timeout

**Solution:**
- Check the failed student's file
- Re-run migration for just that student
- Or manually re-upload file through UI

### "MONGODB_URI not found"

**Solution:**
- Ensure `.env` file exists in `backend/` directory
- Verify `MONGODB_URI` is set correctly
- Check file isn't in `.gitignore`

## File Size Considerations

### Upload Limits

- **Maximum file size:** 50MB (configurable in `server.js`)
- **Google Drive:** No single file size limit for user uploads
- **Network:** Larger files take longer, consider timeout settings

### Batch Migration

For large number of files, consider:
- Running migration during off-peak hours
- Increasing Node.js memory: `node --max-old-space-size=4096 migrate.js`
- Processing in batches of 10-20 files

## Data Cleanup

After successful migration:

1. **Binary data is removed** from database automatically
2. **Database size reduced** significantly (typically 90% smaller)
3. **Old backup** can be safely archived
4. **Google Drive** contains all files with user's own storage quota

## Questions?

Refer to the [Google Drive Integration Guide](./GOOGLE_DRIVE_INTEGRATION.md) for more details on:
- API endpoints
- Error handling
- Google Drive setup
- Troubleshooting
