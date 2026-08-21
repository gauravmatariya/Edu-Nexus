/**
 * Module.js — MongoDB schema for activity modules (default + custom).
 *
 * role_access — which roles can see / use this module.
 *   Admins and super_admins always see everything (enforced in route layer).
 */
const mongoose = require("mongoose");

const fieldSchema = new mongoose.Schema({
  name:     { type: String, required: true },
  label:    { type: String, required: true },
  type:     { type: String, enum: ["text","number","date","time","month","url","textarea","select","email","file","checklist","year","phone","checkbox","radio","signature","table","section","richtext"], default: "text" },
  required: { type: Boolean, default: false },
  options:  [String],

  // Phase 3: Semantic intelligence fields
  standardKey:     { type: String, default: "" },
  semanticRole:    { type: String, default: "descriptive" },
  sourceRef:       { type: mongoose.Schema.Types.Mixed, default: {} },
  confidence:      { type: Number, default: 80 },
  inferredOptions: { type: [String], default: [] },

  // Smart Data Preservation: actual cell values from the imported file
  sampleValues:    { type: [String], default: [] },

  // Phase 4: Per-field validation configuration
  validationConfig: {
    // text / textarea / richtext
    minLength:     { type: Number, default: null },
    maxLength:     { type: Number, default: null },
    pattern:       { type: String, default: null },  // regex string
    patternHint:   { type: String, default: null },  // user-facing hint
    // number
    min:           { type: Number, default: null },
    max:           { type: Number, default: null },
    integerOnly:   { type: Boolean, default: false },
    // date / month / year
    minDate:       { type: String, default: null },  // ISO date string
    maxDate:       { type: String, default: null },
    noFuture:      { type: Boolean, default: false },
    noPast:        { type: Boolean, default: false },
    // select / radio / checklist
    allowedValues: { type: [String], default: [] },
    minChecked:    { type: Number, default: null },
    // file
    maxSizeMB:     { type: Number, default: 10 },
    allowedMimes:  { type: [String], default: [] },
    // cross-field dependencies (populated by admin)
    dependsOn:     { type: String, default: null },  // field name this field depends on
    dependsValue:  { type: String, default: null },  // value that makes this field visible/required
  },
}, { _id: false });

const moduleSchema = new mongoose.Schema({
  moduleId:     { type: String, required: true, unique: true },
  name:         { type: String, required: true },
  icon:         { type: String, default: "📋" },
  autoIcon:     { type: Boolean, default: true },
  sheetSection: { type: String, required: true },
  fields:       [fieldSchema],
  isDefault:    { type: Boolean, default: false },
  createdBy:    { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  role_access:  { type: [String], enum: ["faculty","student","admin","super_admin","university_admin","institute_admin"], default: ["faculty","student"] },
  instituteName:{ type: String, default: "" },
  year:         { type: Number },
  description:  { type: String, default: "" },
  moduleColor:  { type: String, default: "" },
  coverImage:   { type: String, default: "" },
  theme:        { type: String, default: "default" },
  hasTemplate:  { type: Boolean, default: false },
  templateVersion: { type: Number, default: 0 },
  bundleId:     { type: String, default: "", index: true },
  // Permanent immutable collection ID — copied from parent Bundle.immutableCollId
  // at creation time. Never changes. Used for Recycle Bin isolation.
  immutableCollId: { type: String, default: null, index: true },

  // Phase 7: Versioning and Knowledge Base Integration
  version:          { type: Number, default: 1 },
  parentModuleId:   { type: String, default: null },
  sourceDocumentId: { type: String, default: null },
  aiConfidence:     { type: Number, default: 100 },
  isKnowledgeBase:  { type: Boolean, default: true },
  versionHistory: [{
    version: Number,
    editedAt: { type: Date, default: Date.now },
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    changes: String
  }],

  // Phase 3: Semantic classification + quality + traceability
  category:          { type: String, default: "unknown" },     // research_grant / publication / conference / etc.
  sourceRef:         { type: mongoose.Schema.Types.Mixed, default: {} }, // {sheet, sectionIndex, headerRow}
  qualityScore:      { type: Number, default: 100 },            // 0-100 from QAValidatorStage
  semanticTags:      { type: [String], default: [] },           // ["has_dates", "has_funding", etc.]
  generatedByPipeline: { type: String, default: "" },          // e.g. "enterprise_p3"
  crossReferences: [{
    _id:              false,
    fieldName:        { type: String },
    relatedModuleIds: { type: [String], default: [] },
    relationshipType: { type: String, default: "shared_field" },
  }],

  // Smart Data Preservation: full record rows from imported Excel/CSV file
  importedRecords:   { type: [mongoose.Schema.Types.Mixed], default: [] },
  hasImportedData:   { type: Boolean, default: false },

  // Phase 4: Module Lifecycle Management
  lifecycleStatus: {
    type:    String,
    enum:    ["Draft", "Active", "Archived", "Deprecated"],
    default: "Active",
    index:   true,
  },
  lifecycleHistory: [{
    _id:       false,
    status:    { type: String },
    timestamp: { type: Date, default: Date.now },
    changedBy: { type: String },   // userId or username
    reason:    { type: String, default: "" },
  }],
  // Lifecycle timestamps
  activatedAt:   { type: Date, default: null },
  archivedAt:    { type: Date, default: null },
  deprecatedAt:  { type: Date, default: null },

  // ── Recycle Bin (Soft-Delete) ──────────────────────────────────────────
  inRecycleBin: { type: Boolean, default: false, index: true },
  binId:        { type: String, default: null, index: true },
}, { timestamps: true });

const Module = mongoose.model("Module", moduleSchema);

moduleSchema.index({ isDefault: 1, createdAt: 1 });
moduleSchema.index({ instituteName: 1 });
moduleSchema.index({ lifecycleStatus: 1, instituteName: 1 });

// ── 21 Default Modules ────────────────────────────────────────────────────
// role_access key:
//   "faculty"  — faculty-only (research, professional dev, etc.)
//   "student"  — student-only
//   ["faculty","student"] — shared
const DEFAULT_MODULES = [
  { moduleId:"researchGrant", name:"Research Grant", icon:"💰", sheetSection:"Research Grant",
    role_access:["faculty"],
    fields:[
      {name:"fundingAgency",label:"Funding Agency",type:"text",required:true},
      {name:"schemeName",label:"Name of the Scheme",type:"text",required:true},
      {name:"investigators",label:"Principal Investigator / Co-Investigator",type:"text",required:true},
      {name:"projectTitle",label:"Project Title",type:"text",required:true},
      {name:"duration",label:"Duration",type:"text",required:true},
      {name:"sanctionDate",label:"Project Sanction Date",type:"date",required:true},
      {name:"agencyType",label:"Funding Agency Type",type:"select",options:["Government","Non-Government"]},
      {name:"collaborationDetails",label:"Details of Collaboration",type:"textarea"},
      {name:"projectDetails",label:"Details of the research project",type:"textarea"},
    ]},
  { moduleId:"conference", name:"Conference Participation by Faculty / Students", icon:"🎤", sheetSection:"Conference Participation by Faculty / Students",
    role_access:["faculty","student"],
    fields:[
      {name:"authors",label:"Author / Co-author",type:"text",required:true},
      {name:"paperTitle",label:"Title of the paper",type:"text",required:true},
      {name:"conferenceDetails",label:"Conference Details",type:"text",required:true},
      {name:"level",label:"National / International",type:"select",options:["National","International"]},
      {name:"organizers",label:"Organizers Details",type:"text",required:true},
      {name:"conferenceDates",label:"Dates of conference",type:"date",required:true},
      {name:"venue",label:"Venue",type:"text",required:true},
    ]},
  { moduleId:"seedMoney", name:"Seed Money", icon:"🌱", sheetSection:"Seed Money",
    role_access:["faculty"],
    fields:[
      {name:"projectCode",label:"Project Code",type:"text",required:true},
      {name:"facultyName",label:"Faculty Name",type:"text",required:true},
      {name:"subDepartment",label:"Sub Department",type:"text",required:true},
      {name:"schemeName",label:"Scheme Name",type:"text",required:true},
      {name:"investigators",label:"Principal Investigator",type:"text",required:true},
      {name:"projectTitle",label:"Project Title",type:"text",required:true},
      {name:"duration",label:"Duration",type:"text",required:true},
      {name:"sanctionDate",label:"Sanction Date",type:"date",required:true},
      {name:"startDate",label:"Start Date",type:"date",required:true},
      {name:"completionDate",label:"Completion Date",type:"date",required:true},
      {name:"projectCost",label:"Total Project Cost",type:"number",required:true},
      {name:"agencyType",label:"Funding Agency Type",type:"select",options:["Government","Non-Government"]},
      {name:"collaborationDetails",label:"Collaboration Details",type:"textarea"},
      {name:"projectDetails",label:"Research Project Details",type:"textarea"},
      {name:"amountUtilized",label:"Amount Utilized (Rs)",type:"number",required:true},
      {name:"projectStatus",label:"Status",type:"select",options:["Ongoing","Completed","Pending"]},
      {name:"monthYear",label:"Month & Year",type:"month",required:true},
    ]},
  { moduleId:"researchPaper", name:"Research Paper / Conference Paper Publication", icon:"📄", sheetSection:"Research Paper / Conference Paper Publication",
    role_access:["faculty"],
    fields:[
      {name:"authors",label:"Author(s)",type:"text",required:true},
      {name:"articleTitle",label:"Title of Article",type:"text",required:true},
      {name:"journalName",label:"Journal Name",type:"text",required:true},
      {name:"volume",label:"Volume",type:"text",required:true},
      {name:"issue",label:"Issue",type:"text",required:true},
      {name:"pageNo",label:"Page No.",type:"text",required:true},
      {name:"month",label:"Month",type:"select",options:["January","February","March","April","May","June","July","August","September","October","November","December"]},
      {name:"year",label:"Year",type:"number",required:true},
      {name:"issn",label:"ISSN / ISBN",type:"text",required:true},
      {name:"publisher",label:"Publisher",type:"text",required:true},
      {name:"indexedIn",label:"Indexed in",type:"text",required:true},
      {name:"articleWeblink",label:"Article WebLink",type:"url"},
    ]},
  { moduleId:"bookChapter", name:"Book / Book Chapters", icon:"📚", sheetSection:"Book/Book Chapters",
    role_access:["faculty"],
    fields:[
      {name:"authors",label:"Author(s)",type:"text",required:true},
      {name:"chapterTitle",label:"Chapter Title",type:"text",required:true},
      {name:"bookName",label:"Book Name",type:"text",required:true},
      {name:"volume",label:"Volume",type:"text",required:true},
      {name:"issue",label:"Issue",type:"text"},
      {name:"pageNo",label:"Page No.",type:"text",required:true},
      {name:"year",label:"Year",type:"number",required:true},
      {name:"issn",label:"ISSN / ISBN",type:"text",required:true},
      {name:"publisher",label:"Publisher",type:"text",required:true},
      {name:"chapterWeblink",label:"Chapter WebLink",type:"url"},
    ]},
  { moduleId:"consultancy", name:"Consultancy", icon:"🤝", sheetSection:"Consultancy",
    role_access:["faculty"],
    fields:[
      {name:"sponsoringAgency",label:"Sponsoring Agency / Industry",type:"text",required:true},
      {name:"investigators",label:"Principal Investigator",type:"text",required:true},
      {name:"projectTitle",label:"Project Title",type:"text",required:true},
      {name:"duration",label:"Duration",type:"text",required:true},
      {name:"startDate",label:"Start Date",type:"date",required:true},
      {name:"completionDate",label:"Completion Date",type:"date",required:true},
      {name:"projectCost",label:"Total Cost",type:"number",required:true},
      {name:"agencyType",label:"Agency Type",type:"select",options:["Corporate","NGO","Industry association","Other"]},
      {name:"collaborationDetails",label:"Collaboration Details",type:"textarea"},
      {name:"projectDetails",label:"Project Details",type:"textarea"},
    ]},
  { moduleId:"patent", name:"Patent Details", icon:"📜", sheetSection:"Patent Details",
    role_access:["faculty"],
    fields:[
      {name:"inventors",label:"Inventor(s)",type:"text",required:true},
      {name:"applicant",label:"Applicant",type:"text",required:true},
      {name:"patentTitle",label:"Patent Title",type:"text",required:true},
      {name:"filingCountry",label:"Filing Country",type:"text",required:true},
      {name:"appNumber",label:"Application Number",type:"text",required:true},
      {name:"appDate",label:"Application Date",type:"date",required:true},
      {name:"pubNumber",label:"Publication Number",type:"text",required:true},
      {name:"pubDate",label:"Publication Date",type:"date",required:true},
      {name:"patentNumber",label:"Patent Number",type:"text",required:true},
      {name:"patentDate",label:"Date of Patent",type:"date",required:true},
      {name:"projectDetails",label:"Invention Details",type:"textarea"},
    ]},
  { moduleId:"eContent", name:"E Contents Developed by Faculties", icon:"💻", sheetSection:"E-Content Developed",
    role_access:["faculty"],
    fields:[
      {name:"teacherName",label:"Teacher's Name",type:"text",required:true},
      {name:"moduleName",label:"Module Name",type:"text",required:true},
      {name:"platform",label:"Platform",type:"text",required:true},
      {name:"launchDate",label:"Launch Date",type:"date",required:true},
      {name:"weblink",label:"Content Link",type:"url",required:true},
      {name:"monthYear",label:"Month & Year",type:"month",required:true},
    ]},
  { moduleId:"workshop", name:"Workshops / Seminar / Symposium / FDP / STTP Organized", icon:"🏫", sheetSection:"Workshops / Seminar / Symposium / FDP / STTP Organized by the Institute",
    role_access:["faculty"],
    fields:[
      {name:"year",label:"Year",type:"number",required:true},
      {name:"workshopDetails",label:"Workshop Details",type:"textarea",required:true},
      {name:"participantsCount",label:"No. of Participants",type:"number",required:true},
      {name:"dates",label:"Date(s)",type:"date",required:true},
      {name:"convenor",label:"Convenor",type:"text",required:true},
      {name:"organizingCommittee",label:"Organizing Committee",type:"textarea",required:true},
      {name:"sponsoringAgency",label:"Sponsoring Agency",type:"text",required:true},
      {name:"amountReceived",label:"Amount Received (INR)",type:"number",required:true},
      {name:"mode",label:"Mode",type:"select",options:["Online","Offline"]},
    ]},
  { moduleId:"fellowship", name:"Fellowships", icon:"🎓", sheetSection:"Fellowships",
    role_access:["faculty","student"],
    fields:[
      {name:"fellowName",label:"Research Fellow Name",type:"text",required:true},
      {name:"fellowshipType",label:"Fellowship Type",type:"text",required:true},
      {name:"amount",label:"Amount (INR)",type:"number",required:true},
      {name:"year",label:"Year of Enrolment",type:"number",required:true},
      {name:"sponsoringAgency",label:"Sponsoring Agency",type:"text",required:true},
      {name:"duration",label:"Duration",type:"text",required:true},
      {name:"qualifyingExam",label:"Qualifying Exam",type:"text"},
      {name:"remarks",label:"Remarks",type:"textarea"},
    ]},
  { moduleId:"award", name:"Award / Recognitions won by Faculty / Students", icon:"🏆", sheetSection:"Award/Recognitions won by Faculty / Students",
    role_access:["faculty","student"],
    fields:[
      {name:"awardee",label:"Awardee Name",type:"text",required:true},
      {name:"awardingAgency",label:"Awarding Agency",type:"text",required:true},
      {name:"awardDate",label:"Date of Award",type:"date",required:true},
      {name:"awardDetails",label:"Award Details",type:"textarea",required:true},
      {name:"category",label:"Category",type:"select",options:["Institution","Teacher","Research Scholar","Student"]},
      {name:"awardField",label:"Field",type:"select",options:["Research","Innovation","Extension","Culture","Sports"]},
      {name:"remarks",label:"Remarks",type:"textarea"},
    ]},
  { moduleId:"careerCounseling", name:"Career Counseling & Guidance", icon:"🧭", sheetSection:"Career Counseling & Guidance",
    role_access:["faculty"],
    fields:[
      {name:"programDetails",label:"Program Details",type:"textarea",required:true},
      {name:"date",label:"Date",type:"date",required:true},
      {name:"activity",label:"Activity Conducted",type:"text",required:true},
      {name:"studentsCount",label:"Students Attended",type:"number",required:true},
      {name:"remarks",label:"Remarks",type:"textarea"},
      {name:"monthYear",label:"Month & Year",type:"month",required:true},
      {name:"reportLink",label:"Report Link",type:"url"},
    ]},
  { moduleId:"capacitySkill", name:"Capacity & Skill Development Programs", icon:"🧠", sheetSection:"Capacity & Skill Development Programs for Students",
    role_access:["faculty","student"],
    fields:[
      {name:"programDetails",label:"Program Details",type:"textarea",required:true},
      {name:"date",label:"Date",type:"date",required:true},
      {name:"activity",label:"Activity Conducted",type:"text",required:true},
      {name:"studentsCount",label:"Students Attended",type:"number",required:true},
      {name:"sponsoringAgency",label:"Sponsoring Agency",type:"text",required:true},
      {name:"remarks",label:"Remarks",type:"textarea"},
      {name:"monthYear",label:"Month & Year",type:"month",required:true},
      {name:"reportLink",label:"Report Link",type:"url"},
    ]},
  { moduleId:"sportsEvent", name:"Sports / Cultural / Events", icon:"🏅", sheetSection:"Sports / Events / Competitions / Cultural Programs organized by Department",
    role_access:["faculty","student"],
    fields:[
      {name:"eventName",label:"Event Name",type:"text",required:true},
      {name:"eventType",label:"Type",type:"select",options:["Sports","Cultural","Competition","Other"]},
      {name:"fromDate",label:"From Date",type:"date",required:true},
      {name:"toDate",label:"To Date",type:"date",required:true},
      {name:"participantsCount",label:"Participants",type:"number",required:true},
      {name:"mode",label:"Mode",type:"select",options:["Online","Offline"]},
      {name:"venue",label:"Venue",type:"text",required:true},
      {name:"reportLink",label:"Report Link",type:"url"},
    ]},
  { moduleId:"profDevelopment", name:"Professional Development / Administrative Training", icon:"📈", sheetSection:"Professional Development / Administrative Training",
    role_access:["faculty"],
    fields:[
      {name:"employeeCode",label:"Employee Code",type:"text",required:true},
      {name:"staffName",label:"Staff Name",type:"text",required:true},
      {name:"staffType",label:"Staff Type",type:"select",options:["Teaching","Non Teaching"]},
      {name:"trainingName",label:"Training Name",type:"text",required:true},
      {name:"trainingDetails",label:"Training Details",type:"textarea",required:true},
      {name:"fromDate",label:"From",type:"date",required:true},
      {name:"toDate",label:"To",type:"date",required:true},
      {name:"participantsCount",label:"Participants",type:"number",required:true},
      {name:"mode",label:"Mode",type:"select",options:["Online","Offline"]},
      {name:"venue",label:"Venue",type:"text",required:true},
    ]},
  { moduleId:"studentAchievement", name:"Students Qualifying National / International Exams", icon:"🏆", sheetSection:"Students Qualifying Exams",
    role_access:["faculty","student"],
    fields:[
      {name:"studentName",label:"Student Name",type:"text",required:true},
      {name:"exam",label:"Exam (NET/GATE/etc.)",type:"text",required:true},
      {name:"rank",label:"Rank/Score",type:"text"},
    ]},
  { moduleId:"onlineCourse", name:"Students Undergoing Online Courses", icon:"💻", sheetSection:"Students Undergoing Online Courses",
    role_access:["faculty","student"],
    fields:[
      {name:"rollNo",label:"Roll No",type:"text",required:true},
      {name:"programName",label:"Program Name",type:"text",required:true},
      {name:"courseTitle",label:"Course Title",type:"text",required:true},
      {name:"platform",label:"Platform",type:"text",required:true},
      {name:"registrationNo",label:"Registration No",type:"text",required:true},
      {name:"fromDate",label:"From",type:"date",required:true},
      {name:"toDate",label:"To",type:"date",required:true},
      {name:"completed",label:"Completed",type:"select",options:["Yes","No"]},
      {name:"creditsTransferred",label:"Credits Transferred",type:"text",required:true},
      {name:"totalStudentsOffered",label:"Students Offered",type:"number",required:true},
      {name:"reportLink",label:"Link",type:"url"},
    ]},
  { moduleId:"fdp", name:"Faculty Development Program Attended", icon:"📈", sheetSection:"Faculty Development Program Attended by Faculty",
    role_access:["faculty"],
    fields:[
      {name:"facultyNameAttended",label:"Faculty Name",type:"text",required:true},
      {name:"programTitle",label:"Program Title",type:"text",required:true},
      {name:"fromDate",label:"From",type:"date",required:true},
      {name:"toDate",label:"To",type:"date",required:true},
      {name:"level",label:"Level",type:"select",options:["National","International"]},
      {name:"organizer",label:"Organizer",type:"text",required:true},
      {name:"conferenceDates",label:"Conference Dates",type:"date",required:true},
      {name:"mode",label:"Mode",type:"select",options:["Online","Offline"]},
      {name:"venue",label:"Venue",type:"text",required:true},
    ]},
  { moduleId:"collaboration", name:"Collaboration / MoU", icon:"🤝", sheetSection:"Collaboration / MoU",
    role_access:["faculty"],
    fields:[
      {name:"collaboratingOrgDetails",label:"Collaborating Organization",type:"text",required:true},
      {name:"institutionName",label:"Institution / Industry",type:"text",required:true},
      {name:"mouDate",label:"MoU Date",type:"date",required:true},
      {name:"mouDuration",label:"MoU Duration",type:"text",required:true},
      {name:"mouScope",label:"Scope of MoU",type:"textarea",required:true},
      {name:"beneficiaryDetails",label:"Beneficiary Details",type:"textarea",required:true},
      {name:"remarks",label:"Remarks",type:"textarea"},
    ]},
  { moduleId:"phdAward", name:"PhD Award", icon:"🎓", sheetSection:"PhD Award",
    role_access:["faculty"],
    fields:[
      {name:"scholarName",label:"PhD Scholar Name",type:"text",required:true},
      {name:"guideName",label:"Guide / Co-Guide",type:"text",required:true},
      {name:"thesisTitle",label:"Thesis Title",type:"text",required:true},
      {name:"yearRegistration",label:"Year of Registration",type:"number",required:true},
      {name:"yearAward",label:"Year of Award",type:"number",required:true},
      {name:"subjectAreas",label:"Subject Areas",type:"text",required:true},
      {name:"remarks",label:"Remarks",type:"textarea"},
    ]},
  { moduleId:"placement", name:"Placement Details", icon:"🏢", sheetSection:"Placement Details",
    role_access:["faculty","student"],
    fields:[
      {name:"batchSize",label:"Batch Size",type:"number",required:true},
      {name:"studentsApplied",label:"Students Applied",type:"number",required:true},
      {name:"companyName",label:"Company Name",type:"text",required:true},
      {name:"academicYear",label:"Academic Year",type:"text",required:true},
      {name:"studentsPlaced",label:"Students Placed",type:"number",required:true},
      {name:"maxSalary",label:"Max Salary",type:"number"},
      {name:"minSalary",label:"Min Salary",type:"number"},
      {name:"medianSalary",label:"Median Salary",type:"number"},
    ]},
];

/**
 * Seed default modules. Also patches existing default modules
 * that are missing the role_access field.
 */
async function seedDefaultModules() {
  // Fetch ALL existing default modules in one query (instead of 21 sequential findOnes)
  const existingModules = await Module.find(
    { moduleId: { $in: DEFAULT_MODULES.map(m => m.moduleId) } }
  ).lean();
  const existingMap = new Map(existingModules.map(m => [m.moduleId, m]));

  const bulkOps = [];

  for (const mod of DEFAULT_MODULES) {
    const exists = existingMap.get(mod.moduleId);
    if (!exists) {
      // Insert new default module
      bulkOps.push({
        insertOne: { document: { ...mod, isDefault: true } },
      });
    } else {
      // Check if updates are needed
      const $set = {};
      if (exists.name !== mod.name) $set.name = mod.name;
      if (!exists.role_access || exists.role_access.length === 0) $set.role_access = mod.role_access;

      const existingFieldsJSON = JSON.stringify(
        (exists.fields || []).map(f => ({ name: f.name, label: f.label, type: f.type, required: f.required, options: f.options }))
      );
      const modFieldsJSON = JSON.stringify(mod.fields);
      if (existingFieldsJSON !== modFieldsJSON) $set.fields = mod.fields;

      if (Object.keys($set).length > 0) {
        bulkOps.push({
          updateOne: {
            filter: { moduleId: mod.moduleId },
            update: { $set },
          },
        });
      }
    }
  }

  if (bulkOps.length > 0) {
    await Module.bulkWrite(bulkOps, { ordered: false });
  }

  console.log(`✓ Default modules seeded (${DEFAULT_MODULES.length} checked, ${bulkOps.length} ops)`);
}

module.exports = { Module, seedDefaultModules };
