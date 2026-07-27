/**
 * tests/fixtures/modules.js — Module definition fixtures.
 */

const modules = [
  {
    moduleId:    "faculty_profile",
    name:        "Faculty Profile",
    description: "Faculty personal and professional details",
    category:    "Administrative",
    role_access: ["faculty", "admin", "super_admin", "university_admin", "institute_admin"],
    forms: [
      {
        name: "Personal Information",
        fields: [
          { name: "full_name",   label: "Full Name",   type: "text",   required: true },
          { name: "employee_id", label: "Employee ID", type: "text",   required: true },
          { name: "department",  label: "Department",  type: "select", required: true,
            options: [{ label: "CE", value: "CE" }, { label: "IT", value: "IT" }] },
          { name: "email",       label: "Email",       type: "email",  required: true },
          { name: "phone",       label: "Phone",       type: "phone",  required: false },
          { name: "dob",         label: "Date of Birth", type: "date", required: false },
        ],
      },
      {
        name: "Academic Qualifications",
        fields: [
          { name: "highest_degree",     label: "Highest Degree",     type: "select",   required: true,
            options: [{ label: "PhD", value: "phd" }, { label: "MTech", value: "mtech" }, { label: "BTech", value: "btech" }] },
          { name: "specialization",     label: "Specialization",      type: "text",   required: true },
          { name: "experience_years",   label: "Experience (Years)",  type: "number", required: true },
          { name: "publications_count", label: "Publications Count",  type: "number", required: false },
        ],
      },
    ],
  },
  {
    moduleId:    "research_output",
    name:        "Research Output",
    description: "Annual research publications and projects",
    category:    "Research",
    role_access: ["faculty", "admin", "super_admin", "university_admin", "institute_admin"],
    forms: [
      {
        name: "Publications",
        fields: [
          { name: "paper_title",   label: "Paper Title",    type: "text",   required: true },
          { name: "journal_name",  label: "Journal Name",   type: "text",   required: true },
          { name: "publish_year",  label: "Year",           type: "year",   required: true },
          { name: "doi",           label: "DOI",            type: "url",    required: false },
          { name: "is_scopus",     label: "Scopus Indexed", type: "checkbox", required: false },
        ],
      },
    ],
  },
  {
    moduleId:    "student_enrollment",
    name:        "Student Enrollment",
    description: "Student academic and personal data",
    category:    "Student",
    role_access: ["student", "faculty", "admin", "super_admin", "university_admin", "institute_admin"],
    forms: [
      {
        name: "Student Details",
        fields: [
          { name: "student_name",    label: "Full Name",       type: "text",   required: true },
          { name: "enrollment_no",   label: "Enrollment No",   type: "text",   required: true },
          { name: "branch",          label: "Branch",          type: "select", required: true,
            options: [{ label: "CE", value: "CE" }, { label: "IT", value: "IT" }] },
          { name: "cgpa",            label: "CGPA",            type: "number", required: false },
          { name: "admission_year",  label: "Admission Year",  type: "year",   required: true },
        ],
      },
    ],
  },
];

module.exports = { modules };
