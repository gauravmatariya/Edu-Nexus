const mongoose = require("mongoose");

const moduleTemplateSchema = new mongoose.Schema(
  {
    moduleId:          { type: String, required: true, index: true },
    originalFileName:  { type: String },
    originalMimeType:  { type: String },
    originalFileData:  { type: Buffer }, // Base64 in MongoDB
    fileSize:          { type: Number },
    
    // Extracted document structure
    extractedStructure: {
      headings:        [{ text: String, level: Number, index: Number }],
      sections:        [{ title: String, startIndex: Number, endIndex: Number, content: String }],
      tables:          [{ headers: [String], rows: [[String]], position: Object }],
      labels:          [{ text: String, position: Object }],
      questions:       [{ text: String, fieldType: String, position: Object }],
      repeatingGroups: [{ name: String, fields: [String], position: Object }],
      requiredFields:  [String],
      hierarchy:       { type: Object }
    },
    
    // Formatting rules (Phase 2)
    formattingRules: {
      fonts:           [{ name: String, size: Number, weight: String, style: String, color: String, scope: String }],
      paragraphStyles: [{ spacing: Object, lineSpacing: Number, alignment: String, scope: String }],
      margins:         { top: Number, bottom: Number, left: Number, right: Number },
      pageLayout:      { orientation: String, size: String },
      headerContent:   { type: String },
      footerContent:   { type: String },
      numberingStyles: [{ type: Object }],
      bulletStyles:    [{ type: Object }],
      tableStyles:     [{ borders: Object, cellSizes: Object, mergedCells: [Object] }],
      colors:          [{ hex: String, usage: String }],
      sectionOrder:    [String],
      logos:           [{ data: Buffer, position: Object, width: Number, height: Number }]
    },
    
    // Export template (Phase 3)
    exportTemplate:    { type: Object },
    
    // Field-to-document mapping
    mappingRules: [{
      fieldName:       String,       // Module field name (camelCase)
      documentLabel:   String,       // Original label in document
      position:        Object,       // { section, row, col, etc. }
      format:          String        // How to format the value
    }],
    
    version:           { type: Number, default: 1 },

    // ── Recycle Bin (Soft-Delete) ──────────────────────────────────────────
    inRecycleBin: { type: Boolean, default: false, index: true },
    binId:        { type: String, default: null, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ModuleTemplate", moduleTemplateSchema);
