/**
 * FieldMapping.js — Smart field name standardization.
 *
 * Maps variant field labels/names to a single canonical "standardKey".
 * For example:  "Faculty Name", "Teacher Name", "Employee Name"  →  "person_name"
 *
 * The mapping is used by the Knowledge Engine during ingestion so that
 * all institutes' data is queryable by a universal vocabulary.
 */
const mongoose = require("mongoose");

const fieldMappingSchema = new mongoose.Schema(
  {
    standardKey: { type: String, required: true, unique: true, index: true },
    displayLabel: { type: String, required: true },  // Human-readable canonical name
    originalNames: {
      type: [String],
      default: [],
      index: true,
    },
    category: {
      type: String,
      enum: ["identity", "contact", "academic", "professional", "financial", "location", "date", "misc"],
      default: "misc",
    },
  },
  { timestamps: true }
);

// Text index on originalNames for fuzzy matching
fieldMappingSchema.index({ originalNames: "text" });

const FieldMapping = mongoose.model("FieldMapping", fieldMappingSchema);

/**
 * seedDefaultMappings — populates the default field standardization table.
 * Safe to call repeatedly (uses upsert).
 */
async function seedDefaultMappings() {
  const defaults = [
    // ── Identity ──────────────────────────────────────────
    {
      standardKey: "person_name",
      displayLabel: "Person Name",
      category: "identity",
      originalNames: [
        "faculty name", "teacher name", "employee name", "staff name",
        "name", "full name", "faculty_name", "student name", "participant name",
        "author", "authors", "author(s)", "principal investigator",
        "investigators", "co-investigator", "mentor name", "guide name",
      ],
    },
    {
      standardKey: "department",
      displayLabel: "Department",
      category: "identity",
      originalNames: [
        "department", "dept", "sub department", "department name",
        "branch", "discipline", "faculty department",
      ],
    },
    {
      standardKey: "designation",
      displayLabel: "Designation",
      category: "professional",
      originalNames: [
        "designation", "post", "position", "job title", "title",
        "current designation", "faculty designation",
      ],
    },
    {
      standardKey: "qualification",
      displayLabel: "Qualification",
      category: "academic",
      originalNames: [
        "qualification", "degree", "highest qualification",
        "educational qualification", "academic qualification",
      ],
    },
    {
      standardKey: "experience",
      displayLabel: "Experience",
      category: "professional",
      originalNames: [
        "experience", "years of experience", "teaching experience",
        "industry experience", "total experience", "work experience",
      ],
    },

    // ── Contact ───────────────────────────────────────────
    {
      standardKey: "email",
      displayLabel: "Email",
      category: "contact",
      originalNames: [
        "email", "email address", "official email", "mail",
        "e-mail", "email id", "contact email",
      ],
    },
    {
      standardKey: "phone",
      displayLabel: "Phone",
      category: "contact",
      originalNames: [
        "phone", "mobile", "contact number", "mobile number",
        "phone number", "telephone", "cell", "contact no",
      ],
    },
    {
      standardKey: "address",
      displayLabel: "Address",
      category: "location",
      originalNames: [
        "address", "residential address", "permanent address",
        "correspondence address", "office address",
      ],
    },

    // ── Academic / Research ────────────────────────────────
    {
      standardKey: "research_area",
      displayLabel: "Research Area",
      category: "academic",
      originalNames: [
        "research", "research area", "area of research", "research interest",
        "specialization", "research specialization",
      ],
    },
    {
      standardKey: "publications",
      displayLabel: "Publications",
      category: "academic",
      originalNames: [
        "publications", "paper title", "article title", "journal name",
        "conference paper", "research paper",
      ],
    },
    {
      standardKey: "awards",
      displayLabel: "Awards",
      category: "professional",
      originalNames: [
        "awards", "award name", "achievement", "achievements",
        "honors", "recognition",
      ],
    },
    {
      standardKey: "projects",
      displayLabel: "Projects",
      category: "academic",
      originalNames: [
        "projects", "project title", "project name", "project details",
        "research project",
      ],
    },
    {
      standardKey: "patents",
      displayLabel: "Patents",
      category: "academic",
      originalNames: [
        "patents", "patent title", "patent number", "patent details",
      ],
    },
    {
      standardKey: "orcid",
      displayLabel: "ORCID",
      category: "identity",
      originalNames: ["orcid", "orcid id", "orcid number"],
    },
    {
      standardKey: "google_scholar",
      displayLabel: "Google Scholar",
      category: "identity",
      originalNames: [
        "google scholar", "google scholar id", "google scholar link",
        "scholar profile",
      ],
    },
    {
      standardKey: "api_score",
      displayLabel: "API Score",
      category: "academic",
      originalNames: [
        "api score", "api", "academic performance indicator",
      ],
    },

    // ── Professional ──────────────────────────────────────
    {
      standardKey: "subjects",
      displayLabel: "Subjects",
      category: "academic",
      originalNames: [
        "subjects", "subjects taught", "courses", "course name",
        "subject name", "teaching subjects",
      ],
    },
    {
      standardKey: "employee_id",
      displayLabel: "Employee ID",
      category: "identity",
      originalNames: [
        "employee id", "emp id", "staff id", "employee number",
        "faculty id", "enrollment no", "enrollment number", "enrolment",
      ],
    },

    // ── Financial ─────────────────────────────────────────
    {
      standardKey: "amount",
      displayLabel: "Amount",
      category: "financial",
      originalNames: [
        "amount", "total amount", "project cost", "total project cost",
        "funding amount", "grant amount", "amount utilized", "salary",
      ],
    },

    // ── Dates ─────────────────────────────────────────────
    {
      standardKey: "start_date",
      displayLabel: "Start Date",
      category: "date",
      originalNames: [
        "start date", "from date", "commencement date", "joining date",
        "date of joining",
      ],
    },
    {
      standardKey: "end_date",
      displayLabel: "End Date",
      category: "date",
      originalNames: [
        "end date", "to date", "completion date", "date of completion",
      ],
    },

    // ── Location ──────────────────────────────────────────
    {
      standardKey: "venue",
      displayLabel: "Venue",
      category: "location",
      originalNames: [
        "venue", "location", "place", "city", "country",
      ],
    },
  ];

  const ops = defaults.map((d) => ({
    updateOne: {
      filter: { standardKey: d.standardKey },
      update: { $set: d },
      upsert: true,
    },
  }));

  try {
    await FieldMapping.bulkWrite(ops);
    console.log(`✅ FieldMapping: ${defaults.length} default mappings seeded.`);
  } catch (err) {
    console.error("❌ FieldMapping seed error:", err.message);
  }
}

module.exports = { FieldMapping, seedDefaultMappings };
