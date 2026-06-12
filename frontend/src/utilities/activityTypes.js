/**
 * ACTIVITY_TYPES — central definition of every academic activity category.
 *
 * Each entry has:
 *  - id          : unique key used as React key and form section identifier
 *  - icon        : emoji displayed on module cards
 *  - title       : human‑readable label shown in the UI
 *  - sheetSection: must exactly match the section name used in the backend
 *                  SECTION_TEMPLATE and the Google Sheet / Excel export columns
 *  - fields      : ordered list of form fields for this activity type
 *
 * Field shape:
 *  { name, label, type, required?, options? }
 *  type: "text" | "number" | "date" | "month" | "url" | "textarea" | "select"
 */

export const ACTIVITY_TYPES = [
  {
    id: "researchGrant",
    icon: "💰",
    title: "Research Grant",
    sheetSection: "Research Grant",
    role_access: ["faculty"],
    fields: [
      { name: "fundingAgency",       label: "Funding Agency",                                          type: "text",     required: true  },
      { name: "schemeName",          label: "Name of the Scheme",                                      type: "text",     required: true  },
      { name: "investigators",       label: "Principal Investigator / Co-Investigator",                type: "text",     required: true  },
      { name: "projectTitle",        label: "Project Title",                                           type: "text",     required: true  },
      { name: "duration",            label: "Duration",                                                type: "text",     required: true  },
      { name: "sanctionDate",        label: "Project Sanction Date",                                   type: "date",     required: true  },
      { name: "agencyType",          label: "Funding Agency Type",                                     type: "select",   options: ["Government", "Non-Government"] },
      { name: "collaborationDetails",label: "Details of Collaboration (if any)",                      type: "textarea", required: false },
      { name: "projectDetails",      label: "Details of the research project (less than 100 words)",  type: "textarea", required: false },
    ],
  },

  {
    id: "conference",
    icon: "🎤",
    title: "Conference Participation by Faculty / Students",
    sheetSection: "Conference Participation by Faculty / Students",
    role_access: ["faculty", "student"],
    fields: [
      { name: "authors",           label: "Name of the author / Co-author",  type: "text",   required: true },
      { name: "paperTitle",        label: "Title of the paper",              type: "text",   required: true },
      { name: "conferenceDetails", label: "Conference Details",              type: "text",   required: true },
      { name: "level",             label: "National / International",        type: "select", options: ["National", "International"] },
      { name: "organizers",        label: "Organizers Details",              type: "text",   required: true },
      { name: "conferenceDates",   label: "Dates of the conference",         type: "date",   required: true },
      { name: "venue",             label: "Venue",                           type: "text",   required: true },
    ],
  },

  {
    id: "seedMoney",
    icon: "🌱",
    title: "Seed Money",
    sheetSection: "Seed Money",
    role_access: ["faculty"],
    fields: [
      { name: "projectCode",         label: "Project Code",                                               type: "text",     required: true  },
      { name: "facultyName",         label: "Faculty Name",                                               type: "text",     required: true  },
      { name: "subDepartment",       label: "Name of Sub Department",                                     type: "text",     required: true  },
      { name: "schemeName",          label: "Name of the Scheme (like SSIP or Other)",                    type: "text",     required: true  },
      { name: "investigators",       label: "Principal Investigator / Co-investigator",                   type: "text",     required: true  },
      { name: "projectTitle",        label: "Project Title",                                              type: "text",     required: true  },
      { name: "duration",            label: "Duration",                                                   type: "text",     required: true  },
      { name: "sanctionDate",        label: "Project Sanction Date",                                      type: "date",     required: true  },
      { name: "startDate",           label: "Project Start Date",                                         type: "date",     required: true  },
      { name: "completionDate",      label: "Project Completion Date",                                    type: "date",     required: true  },
      { name: "projectCost",         label: "Total Project Cost",                                         type: "number",   required: true  },
      { name: "agencyType",          label: "Funding Agency Type",                                        type: "select",   options: ["Government", "Non-Government"] },
      { name: "collaborationDetails",label: "Details of Collaboration (if any)",                         type: "textarea", required: false },
      { name: "projectDetails",      label: "Details of the Research Project (less than 100 words)",     type: "textarea", required: false },
      { name: "amountUtilized",      label: "Amount Utilized in Rs",                                     type: "number",   required: true  },
      { name: "projectStatus",       label: "Status of Project",                                         type: "select",   options: ["Ongoing", "Completed", "Pending"] },
      { name: "monthYear",           label: "Month & Year",                                              type: "month",    required: true  },
    ],
  },

  {
    id: "researchPaper",
    icon: "📄",
    title: "Research Paper / Conference Paper Publication",
    sheetSection: "Research Paper / Conference Paper Publication",
    role_access: ["faculty"],
    fields: [
      { name: "authors",        label: "Name of the author(s)",                                 type: "text",   required: true  },
      { name: "articleTitle",   label: "Title of the Research Article",                         type: "text",   required: true  },
      { name: "journalName",    label: "Name of the Journal",                                   type: "text",   required: true  },
      { name: "volume",         label: "Volume",                                                type: "text",   required: true  },
      { name: "issue",          label: "Issue",                                                 type: "text",   required: true  },
      { name: "pageNo",         label: "Page No.",                                              type: "text",   required: true  },
      { name: "month",          label: "Month of Publication",                                  type: "select", options: ["January","February","March","April","May","June","July","August","September","October","November","December"] },
      { name: "year",           label: "Year of Publication",                                   type: "number", required: true  },
      { name: "issn",           label: "ISSN / ISBN number",                                   type: "text",   required: true  },
      { name: "publisher",      label: "Name of Publisher",                                     type: "text",   required: true  },
      { name: "indexedIn",      label: "Indexed in (Web of Science / Scopus / UGC Care etc.)", type: "text",   required: true  },
      { name: "articleWeblink", label: "Published article WebLink",                             type: "url",    required: false },
    ],
  },

  {
    id: "bookChapter",
    icon: "📚",
    title: "Book / Book Chapters",
    sheetSection: "Book/Book Chapters",
    role_access: ["faculty"],
    fields: [
      { name: "authors",       label: "Name of the author(s)",         type: "text",   required: true  },
      { name: "chapterTitle",  label: "Title of the book chapter",     type: "text",   required: true  },
      { name: "bookName",      label: "Name of the book",              type: "text",   required: true  },
      { name: "volume",        label: "Volume",                        type: "text",   required: true  },
      { name: "issue",         label: "Issue",                         type: "text",   required: true  },
      { name: "pageNo",        label: "Page No.",                      type: "text",   required: true  },
      { name: "year",          label: "Year of Publication",           type: "number", required: true  },
      { name: "issn",          label: "ISSN / ISBN number",            type: "text",   required: true  },
      { name: "publisher",     label: "Name of Publisher",             type: "text",   required: true  },
      { name: "chapterWeblink",label: "Published chapter WebLink",     type: "url",    required: false },
    ],
  },

  {
    id: "consultancy",
    icon: "🤝",
    title: "Consultancy",
    sheetSection: "Consultancy",
    role_access: ["faculty"],
    fields: [
      { name: "sponsoringAgency",    label: "Sponsoring agency / Name of the Industry",             type: "text",     required: true  },
      { name: "investigators",       label: "Names of Principal investigator / Co-investigator",    type: "text",     required: true  },
      { name: "projectTitle",        label: "Project title",                                        type: "text",     required: true  },
      { name: "duration",            label: "Duration",                                             type: "text",     required: true  },
      { name: "startDate",           label: "Project Start date",                                   type: "date",     required: true  },
      { name: "completionDate",      label: "Project Completion date",                              type: "date",     required: true  },
      { name: "projectCost",         label: "Total Project cost",                                   type: "number",   required: true  },
      { name: "agencyType",          label: "Sponsoring agency Type",                               type: "select",   options: ["Corporate","NGO","Industry association","Other"] },
      { name: "collaborationDetails",label: "Details of Collaboration (if any)",                   type: "textarea", required: false },
      { name: "projectDetails",      label: "Details of the consultancy project (less than 100 words)", type: "textarea", required: false },
    ],
  },

  {
    id: "patent",
    icon: "📜",
    title: "Patent Details",
    sheetSection: "Patent Details",
    role_access: ["faculty"],
    fields: [
      { name: "inventors",     label: "Inventor(s) name",                             type: "text",     required: true  },
      { name: "applicant",     label: "Applicant name",                               type: "text",     required: true  },
      { name: "patentTitle",   label: "Title of the patent",                          type: "text",     required: true  },
      { name: "filingCountry", label: "Country of filing the patent",                 type: "text",     required: true  },
      { name: "appNumber",     label: "Patent Application Number",                    type: "text",     required: true  },
      { name: "appDate",       label: "Patent Application Date",                      type: "date",     required: true  },
      { name: "pubNumber",     label: "Publication number",                           type: "text",     required: true  },
      { name: "pubDate",       label: "Publication date",                             type: "date",     required: true  },
      { name: "patentNumber",  label: "Patent number",                                type: "text",     required: true  },
      { name: "patentDate",    label: "Date of patent",                               type: "date",     required: true  },
      { name: "projectDetails",label: "Details of Inventions (less than 100 words)",  type: "textarea", required: false },
    ],
  },

  {
    id: "eContent",
    icon: "💻",
    title: "E Contents Developed by Faculties",
    sheetSection: "E-Content Developed",
    role_access: ["faculty"],
    fields: [
      { name: "teacherName", label: "Teacher's Name",            type: "text",  required: true  },
      { name: "moduleName",  label: "Name of Module developed",  type: "text",  required: true  },
      { name: "platform",    label: "Platform",                  type: "text",  required: true  },
      { name: "launchDate",  label: "Content Launching Date",    type: "date",  required: true  },
      { name: "weblink",     label: "Link to the content",       type: "url",   required: true  },
      { name: "monthYear",   label: "Month & Year",              type: "month", required: true  },
    ],
  },

  {
    id: "workshop",
    icon: "🏫",
    title: "Workshops / Seminar / Symposium / FDP / STTP Organized",
    sheetSection: "Workshops / Seminar / Symposium / FDP / STTP Organized by the Institute",
    role_access: ["faculty"],
    fields: [
      { name: "year",                label: "Year",                                                             type: "number",   required: true },
      { name: "workshopDetails",     label: "Details of Workshops / Seminar / Symposium / FDP / STTP Organized", type: "textarea", required: true },
      { name: "participantsCount",   label: "Number of Participants",                                           type: "number",   required: true },
      { name: "dates",               label: "Date(s)",                                                          type: "date",     required: true },
      { name: "convenor",            label: "Convenor name",                                                    type: "text",     required: true },
      { name: "organizingCommittee", label: "Organizing committee details",                                     type: "textarea", required: true },
      { name: "sponsoringAgency",    label: "Sponsoring agency details",                                        type: "text",     required: true },
      { name: "amountReceived",      label: "Amount Received (INR)",                                            type: "number",   required: true },
      { name: "mode",                label: "Mode of event (online / offline)",                                 type: "select",   options: ["Online","Offline"] },
    ],
  },

  {
    id: "fellowship",
    icon: "🎓",
    title: "Fellowships",
    sheetSection: "Fellowships",
    role_access: ["faculty", "student"],
    fields: [
      { name: "fellowName",      label: "Name of Research fellow",                       type: "text",     required: true  },
      { name: "fellowshipType",  label: "Type of the fellowship",                        type: "text",     required: true  },
      { name: "amount",          label: "Fellowship Amount (INR)",                       type: "number",   required: true  },
      { name: "year",            label: "Year of enrolment",                             type: "number",   required: true  },
      { name: "sponsoringAgency",label: "Sponsoring agency",                             type: "text",     required: true  },
      { name: "duration",        label: "Duration of fellowship",                        type: "text",     required: true  },
      { name: "qualifyingExam",  label: "Qualifying exam if any (GCET / NET / GATE etc.)", type: "text",  required: false },
      { name: "remarks",         label: "Remarks",                                       type: "textarea", required: false },
    ],
  },

  {
    id: "award",
    icon: "🏆",
    title: "Award / Recognitions won by Faculty / Students",
    sheetSection: "Award/Recognitions won by Faculty / Students",
    role_access: ["faculty", "student"],
    fields: [
      { name: "awardee",         label: "Name of the Awardee",                               type: "text",     required: true  },
      { name: "awardingAgency",  label: "Name of the Awarding Agency with contact details",  type: "text",     required: true  },
      { name: "awardDate",       label: "Date of Award",                                     type: "date",     required: true  },
      { name: "awardDetails",    label: "Award / Recognition Details",                       type: "textarea", required: true  },
      { name: "category",        label: "Category",                                          type: "select",   options: ["Institution","Teacher","Research Scholar","Student"] },
      { name: "awardField",      label: "Award in the field of",                             type: "select",   options: ["Research","Innovation","Extension","Culture","Sports"] },
      { name: "remarks",         label: "Remarks",                                           type: "textarea", required: false },
    ],
  },

  {
    id: "careerCounseling",
    icon: "🧭",
    title: "Career Counseling & Guidance",
    sheetSection: "Career Counseling & Guidance",
    role_access: ["faculty"],
    fields: [
      { name: "programDetails",  label: "Details of program",                          type: "textarea", required: true  },
      { name: "date",            label: "Date",                                         type: "date",     required: true  },
      { name: "activity",        label: "Activity Conducted",                           type: "text",     required: true  },
      { name: "studentsCount",   label: "No of students attended / participated",       type: "number",   required: true  },
      { name: "remarks",         label: "Remarks",                                      type: "textarea", required: false },
      { name: "monthYear",       label: "Month & Year",                                 type: "month",    required: true  },
      { name: "reportLink",      label: "Link of Report",                               type: "url",      required: false },
    ],
  },

  {
    id: "capacitySkill",
    icon: "🧠",
    title: "Capacity & Skill Development Programs",
    sheetSection: "Capacity & Skill Development Programs for Students",
    role_access: ["faculty", "student"],
    fields: [
      { name: "programDetails",  label: "Details of program",                          type: "textarea", required: true  },
      { name: "date",            label: "Date",                                         type: "date",     required: true  },
      { name: "activity",        label: "Activity Conducted",                           type: "text",     required: true  },
      { name: "studentsCount",   label: "No of students attended / participated",       type: "number",   required: true  },
      { name: "sponsoringAgency",label: "Sponsoring Agency",                            type: "text",     required: true  },
      { name: "remarks",         label: "Remarks",                                      type: "textarea", required: false },
      { name: "monthYear",       label: "Month & Year",                                 type: "month",    required: true  },
      { name: "reportLink",      label: "Link of Report",                               type: "url",      required: false },
    ],
  },

  {
    id: "sportsEvent",
    icon: "🏅",
    title: "Sports / Cultural / Events",
    sheetSection: "Sports / Events / Competitions / Cultural Programs organized by Department",
    role_access: ["faculty", "student"],
    fields: [
      { name: "eventName",        label: "Name of the Event",   type: "text",   required: true  },
      { name: "eventType",        label: "Type of event",       type: "select", options: ["Sports","Cultural","Competition","Other"] },
      { name: "fromDate",         label: "From Date",           type: "date",   required: true  },
      { name: "toDate",           label: "To Date",             type: "date",   required: true  },
      { name: "participantsCount",label: "No of participants",  type: "number", required: true  },
      { name: "mode",             label: "Online / Offline",    type: "select", options: ["Online","Offline"] },
      { name: "venue",            label: "Venue",               type: "text",   required: true  },
      { name: "reportLink",       label: "Link of Report",      type: "url",    required: false },
    ],
  },

  {
    id: "profDevelopment",
    icon: "📈",
    title: "Professional Development / Administrative Training",
    sheetSection: "Professional Development / Administrative Training",
    role_access: ["faculty"],
    fields: [
      { name: "employeeCode",     label: "Employee Code",                              type: "text",     required: true },
      { name: "staffName",        label: "Name of Teaching / Non Teaching Staff",      type: "text",     required: true },
      { name: "staffType",        label: "Teaching / Non Teaching",                    type: "select",   options: ["Teaching","Non Teaching"] },
      { name: "trainingName",     label: "Name of the Training",                       type: "text",     required: true },
      { name: "trainingDetails",  label: "Details of training",                        type: "textarea", required: true },
      { name: "fromDate",         label: "From",                                       type: "date",     required: true },
      { name: "toDate",           label: "To",                                         type: "date",     required: true },
      { name: "participantsCount",label: "No. of participants",                        type: "number",   required: true },
      { name: "mode",             label: "Online / Offline",                           type: "select",   options: ["Online","Offline"] },
      { name: "venue",            label: "Venue",                                      type: "text",     required: true },
    ],
  },

  {
    id: "studentAchievement",
    icon: "🏆",
    title: "Students Qualifying National / International Exams",
    sheetSection: "Students Qualifying Exams",
    role_access: ["faculty", "student"],
    fields: [
      { name: "studentName", label: "Student Name",        type: "text", required: true  },
      { name: "exam",        label: "Exam (NET/GATE/etc.)",type: "text", required: true  },
      { name: "rank",        label: "Rank/Score",          type: "text", required: false },
    ],
  },

  {
    id: "onlineCourse",
    icon: "💻",
    title: "Students Undergoing Online Courses",
    sheetSection: "Students Undergoing Online Courses",
    role_access: ["faculty", "student"],
    fields: [
      { name: "rollNo",               label: "Student Roll No",                                    type: "text",   required: true  },
      { name: "programName",          label: "Name of Program",                                    type: "text",   required: true  },
      { name: "courseTitle",          label: "Title of Course",                                    type: "text",   required: true  },
      { name: "platform",             label: "Platform Name",                                      type: "text",   required: true  },
      { name: "registrationNo",       label: "Registration No",                                    type: "text",   required: true  },
      { name: "fromDate",             label: "From",                                               type: "date",   required: true  },
      { name: "toDate",               label: "To",                                                 type: "date",   required: true  },
      { name: "completed",            label: "Completed",                                          type: "select", options: ["Yes","No"] },
      { name: "creditsTransferred",   label: "Credits Transferred to Transcripts",                 type: "text",   required: true  },
      { name: "totalStudentsOffered", label: "No of students offered Online Courses in the program", type: "number", required: true },
      { name: "reportLink",           label: "Link",                                               type: "url",    required: false },
    ],
  },

  {
    id: "fdp",
    icon: "📈",
    title: "Faculty Development Program Attended",
    sheetSection: "Faculty Development Program Attended by Faculty",
    role_access: ["faculty"],
    fields: [
      { name: "facultyNameAttended",label: "Name of Faculty who attended",  type: "text",   required: true },
      { name: "programTitle",       label: "Title of Program",              type: "text",   required: true },
      { name: "fromDate",           label: "From",                          type: "date",   required: true },
      { name: "toDate",             label: "To",                            type: "date",   required: true },
      { name: "level",              label: "National / International",      type: "select", options: ["National","International"] },
      { name: "organizer",          label: "Organizer Details",             type: "text",   required: true },
      { name: "conferenceDates",    label: "Dates of Conference",           type: "date",   required: true },
      { name: "mode",               label: "Online / Offline",              type: "select", options: ["Online","Offline"] },
      { name: "venue",              label: "Venue",                         type: "text",   required: true },
    ],
  },

  {
    id: "collaboration",
    icon: "🤝",
    title: "Collaboration / MoU",
    sheetSection: "Collaboration / MoU",
    role_access: ["faculty"],
    fields: [
      { name: "collaboratingOrgDetails",label: "Details of Collaborating Organization", type: "text",     required: true  },
      { name: "institutionName",         label: "Name of Institution / Industry",       type: "text",     required: true  },
      { name: "mouDate",                 label: "Date of Signing MoU",                  type: "date",     required: true  },
      { name: "mouDuration",             label: "Duration of MoU",                      type: "text",     required: true  },
      { name: "mouScope",                label: "Scope of MoU",                         type: "textarea", required: true  },
      { name: "beneficiaryDetails",      label: "Beneficiary Details",                  type: "textarea", required: true  },
      { name: "remarks",                 label: "Remarks",                              type: "textarea", required: false },
    ],
  },

  {
    id: "phdAward",
    icon: "🎓",
    title: "PhD Award",
    sheetSection: "PhD Award",
    role_access: ["faculty"],
    fields: [
      { name: "scholarName",     label: "Name of the PhD scholar",        type: "text",     required: true  },
      { name: "guideName",       label: "Name of Guide / Co-Guide",       type: "text",     required: true  },
      { name: "thesisTitle",     label: "Title of Thesis",                type: "text",     required: true  },
      { name: "yearRegistration",label: "Year of Registration",           type: "number",   required: true  },
      { name: "yearAward",       label: "Year of Award of PhD",           type: "number",   required: true  },
      { name: "subjectAreas",    label: "Subject Areas",                  type: "text",     required: true  },
      { name: "remarks",         label: "Remarks",                        type: "textarea", required: false },
    ],
  },

  {
    id: "placement",
    icon: "🏢",
    title: "Placement Details",
    sheetSection: "Placement Details",
    role_access: ["faculty", "student"],
    fields: [
      { name: "batchSize",       label: "Batch Size",                   type: "number", required: true  },
      { name: "studentsApplied", label: "No of Students Applied",       type: "number", required: true  },
      { name: "companyName",     label: "Name of the Company",          type: "text",   required: true  },
      { name: "academicYear",    label: "Academic Year",                type: "text",   required: true  },
      { name: "studentsPlaced",  label: "Number of Students Placed",    type: "number", required: true  },
      { name: "maxSalary",       label: "Maximum Salary Offered",       type: "number", required: false },
      { name: "minSalary",       label: "Minimum Salary Offered",       type: "number", required: false },
      { name: "medianSalary",    label: "Median Salary Offered",        type: "number", required: false },
    ],
  },
];

/** Activity types that have at least one input field (excludes placeholder modules). */
export const FORM_ACTIVITY_TYPES = ACTIVITY_TYPES.filter((a) => a.fields.length > 0);

/**
 * Filter activity types by role.
 * Admin and super_admin see all; faculty/student see only matching role_access.
 */
export function getFilteredActivityTypes(role) {
  if (role === "super_admin" || role === "admin") return FORM_ACTIVITY_TYPES;
  return FORM_ACTIVITY_TYPES.filter(a => !a.role_access || a.role_access.includes(role));
}
