/**
 * models/Student.js — Mongoose schema for student marksheet records.
 *
 * Each document stores a student's name and their marksheet file,
 * which can be stored either on Google Drive or locally (fallback).
 */

const mongoose = require("mongoose");

const studentSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, trim: true },
    lastName:  { type: String, required: true, trim: true },

    marksheet: {
      googleDriveFileId: String,   // Google Drive file ID
      googleDriveUrl:    String,   // Shareable Google Drive URL
      fileName:          String,   // Original file name
      contentType:       String,   // MIME type
      uploadedAt:        { type: Date, default: Date.now },
      isLocal:           { type: Boolean, default: false }, // true = stored on disk, not Drive
    },

    // Tracks which user uploaded this record (UUID string matching req.user.userId)
    createdBy: { type: String },

    // Institute the student record belongs to — set at creation time for
    // institute-level data isolation (institute_admin sees all institute students).
    instituteName: { type: String, default: "", trim: true },
  },
  { timestamps: true }
);

// Indexes for common sort and search operations
studentSchema.index({ firstName:     1 });
studentSchema.index({ lastName:      1 });
studentSchema.index({ createdAt:    -1 });
studentSchema.index({ createdBy:     1 });
studentSchema.index({ instituteName: 1 });

const Student = mongoose.model("Student", studentSchema);

module.exports = Student;
