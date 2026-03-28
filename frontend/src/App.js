import React, { useState, useEffect, useRef, useCallback } from "react";
import axios from "axios";
import "./App.css";

const API_BASE_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

// --- Global Axios Interceptor for Auth Token ---
axios.interceptors.request.use((config) => {
  const token = localStorage.getItem("authToken");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
}, (error) => Promise.reject(error));

const ACTIVITY_TYPES = [
  {
    id: "researchGrant", icon: "💰", title: "Research Grant", sheetSection: "Research Grant",
    fields: [
      { name: "fundingAgency", label: "Funding Agency", type: "text", required: true },
      { name: "schemeName", label: "Name of the Scheme", type: "text", required: true },
      { name: "investigators", label: "Principal Investigator / Co-Investigator", type: "text", required: true },
      { name: "projectTitle", label: "Project Title", type: "text", required: true },
      { name: "duration", label: "Duration", type: "text", required: true },
      { name: "sanctionDate", label: "Project Sanction Date", type: "date", required: true },
      { name: "agencyType", label: "Funding Agency Type", type: "select", options: ["Government", "Non-Government"] },
      { name: "collaborationDetails", label: "Details of Collaboration (if any)", type: "textarea", required: false },
      { name: "projectDetails", label: "Details of the research project (less than 100 words)", type: "textarea", required: false }
    ]
  },
  {
    id: "conference", icon: "🎤", title: "Conference Participation by Faculty / Students", sheetSection: "Conference Participation by Faculty / Students",
    fields: [
      { name: "authors", label: "Name of the author / Co-author", type: "text", required: true },
      { name: "paperTitle", label: "Title of the paper", type: "text", required: true },
      { name: "conferenceDetails", label: "Conference Details", type: "text", required: true },
      { name: "level", label: "National / International", type: "select", options: ["National", "International"] },
      { name: "organizers", label: "Organizers Details", type: "text", required: true },
      { name: "conferenceDates", label: "Dates of the conference", type: "text", required: true },
      { name: "venue", label: "Venue", type: "text", required: true }
    ]
  },
  {
    id: "seedMoney", icon: "🌱", title: "Seed Money", sheetSection: "Seed Money",
    fields: [
      { name: "projectCode", label: "Project Code", type: "text", required: true },
      { name: "facultyName", label: "Faculty Name", type: "text", required: true },
      { name: "subDepartment", label: "Name of Sub Department", type: "text", required: true },
      { name: "schemeName", label: "Name of the Scheme (like SSIP or Other)", type: "text", required: true },
      { name: "investigators", label: "Principal Investigator / Co-investigator", type: "text", required: true },
      { name: "projectTitle", label: "Project Title", type: "text", required: true },
      { name: "duration", label: "Duration", type: "text", required: true },
      { name: "sanctionDate", label: "Project Sanction Date", type: "date", required: true },
      { name: "startDate", label: "Project Start Date", type: "date", required: true },
      { name: "completionDate", label: "Project Completion Date", type: "date", required: true },
      { name: "projectCost", label: "Total Project Cost", type: "number", required: true },
      { name: "agencyType", label: "Funding Agency Type", type: "select", options: ["Government", "Non-Government"] },
      { name: "collaborationDetails", label: "Details of Collaboration (if any)", type: "textarea", required: false },
      { name: "projectDetails", label: "Details of the Research Project (less than 100 words)", type: "textarea", required: false },
      { name: "amountUtilized", label: "Amount Utilized in Rs", type: "number", required: true },
      { name: "projectStatus", label: "Status of Project", type: "select", options: ["Ongoing", "Completed", "Pending"] },
      { name: "monthYear", label: "Month & Year", type: "month", required: true }
    ]
  },
  {
    id: "researchPaper", icon: "📄", title: "Research Paper / Conference Paper Publication", sheetSection: "Research Paper / Conference Paper Publication",
    fields: [
      { name: "authors", label: "Name of the author(s)", type: "text", required: true },
      { name: "articleTitle", label: "Title of the Research Article", type: "text", required: true },
      { name: "journalName", label: "Name of the Journal", type: "text", required: true },
      { name: "volume", label: "Volume", type: "text", required: true },
      { name: "issue", label: "Issue", type: "text", required: true },
      { name: "pageNo", label: "Page No.", type: "text", required: true },
      { name: "month", label: "Month of Publication", type: "select", options: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] },
      { name: "year", label: "Year of Publication", type: "number", required: true },
      { name: "issn", label: "ISSN / ISBN number", type: "text", required: true },
      { name: "publisher", label: "Name of Publisher", type: "text", required: true },
      { name: "indexedIn", label: "Indexed in (Web of Science / Scopus / UGC Care etc.)", type: "text", required: true },
      { name: "articleWeblink", label: "Published article WebLink", type: "url", required: false }
    ]
  },
  {
    id: "bookChapter", icon: "📚", title: "Book / Book Chapters", sheetSection: "Book/Book Chapters",
    fields: [
      { name: "authors", label: "Name of the author(s)", type: "text", required: true },
      { name: "chapterTitle", label: "Title of the book chapter", type: "text", required: true },
      { name: "bookName", label: "Name of the book", type: "text", required: true },
      { name: "volume", label: "Volume", type: "text", required: true },
      { name: "issue", label: "Issue", type: "text", required: true },
      { name: "pageNo", label: "Page No.", type: "text", required: true },
      { name: "year", label: "Year of Publication", type: "number", required: true },
      { name: "issn", label: "ISSN / ISBN number", type: "text", required: true },
      { name: "publisher", label: "Name of Publisher", type: "text", required: true },
      { name: "chapterWeblink", label: "Published chapter WebLink", type: "url", required: false }
    ]
  },
  {
    id: "consultancy", icon: "🤝", title: "Consultancy", sheetSection: "Consultancy",
    fields: [
      { name: "sponsoringAgency", label: "Sponsoring agency / Name of the Industry", type: "text", required: true },
      { name: "investigators", label: "Names of Principal investigator / Co-investigator", type: "text", required: true },
      { name: "projectTitle", label: "Project title", type: "text", required: true },
      { name: "duration", label: "Duration", type: "text", required: true },
      { name: "startDate", label: "Project Start date", type: "date", required: true },
      { name: "completionDate", label: "Project Completion date", type: "date", required: true },
      { name: "projectCost", label: "Total Project cost", type: "number", required: true },
      { name: "agencyType", label: "Sponsoring agency Type", type: "select", options: ["Corporate", "NGO", "Industry association", "Other"] },
      { name: "collaborationDetails", label: "Details of Collaboration (if any)", type: "textarea", required: false },
      { name: "projectDetails", label: "Details of the consultancy project (less than 100 words)", type: "textarea", required: false }
    ]
  },
  {
    id: "patent", icon: "📜", title: "Patent Details", sheetSection: "Patent Details",
    fields: [
      { name: "inventors", label: "Inventor(s) name", type: "text", required: true },
      { name: "applicant", label: "Applicant name", type: "text", required: true },
      { name: "patentTitle", label: "Title of the patent", type: "text", required: true },
      { name: "filingCountry", label: "Country of filing the patent", type: "text", required: true },
      { name: "appNumber", label: "Patent Application Number", type: "text", required: true },
      { name: "appDate", label: "Patent Application Date", type: "date", required: true },
      { name: "pubNumber", label: "Publication number", type: "text", required: true },
      { name: "pubDate", label: "Publication date", type: "date", required: true },
      { name: "patentNumber", label: "Patent number", type: "text", required: true },
      { name: "patentDate", label: "Date of patent", type: "date", required: true },
      { name: "projectDetails", label: "Details of Inventions (less than 100 words)", type: "textarea", required: false }
    ]
  },
  {
    id: "eContent", icon: "💻", title: "E Contents Developed by Faculties", sheetSection: "E-Content Developed",
    fields: [
      { name: "teacherName", label: "Teacher's Name", type: "text", required: true },
      { name: "moduleName", label: "Name of Module developed", type: "text", required: true },
      { name: "platform", label: "Platform", type: "text", required: true },
      { name: "launchDate", label: "Content Launching Date", type: "date", required: true },
      { name: "weblink", label: "Link to the content", type: "url", required: true },
      { name: "monthYear", label: "Month & Year", type: "month", required: true }
    ]
  },
  {
    id: "workshop", icon: "🏫", title: "Workshops / Seminar / Symposium / FDP / STTP Organized", sheetSection: "Workshops / Seminar / Symposium / FDP / STTP Organized by the Institute",
    fields: [
      { name: "year", label: "Year", type: "number", required: true },
      { name: "workshopDetails", label: "Details of Workshops / Seminar / Symposium / FDP / STTP Organized", type: "textarea", required: true },
      { name: "participantsCount", label: "Number of Participants", type: "number", required: true },
      { name: "dates", label: "Date(s)", type: "date", required: true },
      { name: "convenor", label: "Convenor name", type: "text", required: true },
      { name: "organizingCommittee", label: "Organizing committee details", type: "textarea", required: true },
      { name: "sponsoringAgency", label: "Sponsoring agency details", type: "text", required: true },
      { name: "amountReceived", label: "Amount Received (INR)", type: "number", required: true },
      { name: "mode", label: "Mode of event (online / offline)", type: "select", options: ["Online", "Offline"] }
    ]
  },
  {
    id: "fellowship", icon: "🎓", title: "Fellowships", sheetSection: "Fellowships",
    fields: [
      { name: "fellowName", label: "Name of Research fellow", type: "text", required: true },
      { name: "fellowshipType", label: "Type of the fellowship", type: "text", required: true },
      { name: "amount", label: "Fellowship Amount (INR)", type: "number", required: true },
      { name: "year", label: "Year of enrolment", type: "number", required: true },
      { name: "sponsoringAgency", label: "Sponsoring agency", type: "text", required: true },
      { name: "duration", label: "Duration of fellowship", type: "text", required: true },
      { name: "qualifyingExam", label: "Qualifying exam if any (GCET / NET / GATE etc.)", type: "text", required: false },
      { name: "remarks", label: "Remarks", type: "textarea", required: false }
    ]
  },
  {
    id: "award", icon: "🏆", title: "Award / Recognitions won by Faculty / Students", sheetSection: "Award/Recognitions won by Faculty / Students",
    fields: [
      { name: "awardee", label: "Name of the Awardee", type: "text", required: true },
      { name: "awardingAgency", label: "Name of the Awarding Agency with contact details", type: "text", required: true },
      { name: "awardDate", label: "Date of Award", type: "date", required: true },
      { name: "awardDetails", label: "Award / Recognition Details", type: "textarea", required: true },
      { name: "category", label: "Category", type: "select", options: ["Institution", "Teacher", "Research Scholar", "Student"] },
      { name: "awardField", label: "Award in the field of", type: "select", options: ["Research", "Innovation", "Extension", "Culture", "Sports"] },
      { name: "remarks", label: "Remarks", type: "textarea", required: false }
    ]
  },
  {
    id: "careerCounseling", icon: "🧭", title: "Career Counseling & Guidance", sheetSection: "Career Counseling & Guidance",
    fields: [
      { name: "programDetails", label: "Details of program", type: "textarea", required: true },
      { name: "date", label: "Date", type: "date", required: true },
      { name: "activity", label: "Activity Conducted", type: "text", required: true },
      { name: "studentsCount", label: "No of students attended / participated", type: "number", required: true },
      { name: "remarks", label: "Remarks", type: "textarea", required: false },
      { name: "monthYear", label: "Month & Year", type: "month", required: true },
      { name: "reportLink", label: "Link of Report", type: "url", required: false }
    ]
  },
  {
    id: "capacitySkill", icon: "🧠", title: "Capacity & Skill Development Programs", sheetSection: "Capacity & Skill Development Programs for Students",
    fields: [
      { name: "programDetails", label: "Details of program", type: "textarea", required: true },
      { name: "date", label: "Date", type: "date", required: true },
      { name: "activity", label: "Activity Conducted", type: "text", required: true },
      { name: "studentsCount", label: "No of students attended / participated", type: "number", required: true },
      { name: "sponsoringAgency", label: "Sponsoring Agency", type: "text", required: true },
      { name: "remarks", label: "Remarks", type: "textarea", required: false },
      { name: "monthYear", label: "Month & Year", type: "month", required: true },
      { name: "reportLink", label: "Link of Report", type: "url", required: false }
    ]
  },
  {
    id: "sportsEvent", icon: "🏅", title: "Sports / Cultural / Events", sheetSection: "Sports / Events / Competitions / Cultural Programs organized by Department",
    fields: [
      { name: "eventName", label: "Name of the Event", type: "text", required: true },
      { name: "eventType", label: "Type of event", type: "select", options: ["Sports", "Cultural", "Competition", "Other"] },
      { name: "fromDate", label: "From Date", type: "date", required: true },
      { name: "toDate", label: "To Date", type: "date", required: true },
      { name: "participantsCount", label: "No of participants", type: "number", required: true },
      { name: "mode", label: "Online / Offline", type: "select", options: ["Online", "Offline"] },
      { name: "venue", label: "Venue", type: "text", required: true },
      { name: "reportLink", label: "Link of Report", type: "url", required: false }
    ]
  },
  {
    id: "profDevelopment", icon: "📈", title: "Professional Development / Administrative Training", sheetSection: "Professional Development / Administrative Training",
    fields: [
      { name: "employeeCode", label: "Employee Code", type: "text", required: true },
      { name: "staffName", label: "Name of Teaching / Non Teaching Staff", type: "text", required: true },
      { name: "staffType", label: "Teaching / Non Teaching", type: "select", options: ["Teaching", "Non Teaching"] },
      { name: "trainingName", label: "Name of the Training", type: "text", required: true },
      { name: "trainingDetails", label: "Details of training", type: "textarea", required: true },
      { name: "fromDate", label: "From", type: "date", required: true },
      { name: "toDate", label: "To", type: "date", required: true },
      { name: "participantsCount", label: "No. of participants", type: "number", required: true },
      { name: "mode", label: "Online / Offline", type: "select", options: ["Online", "Offline"] },
      { name: "venue", label: "Venue", type: "text", required: true }
    ]
  },
  {
    id: "studentAchievement", icon: "🏆", title: "Students Qualifying National / International Exams", sheetSection: "Students Qualifying Exams",
    fields: [
      { name: "studentName", label: "Student Name", type: "text", required: true },
      { name: "exam", label: "Exam (NET/GATE/etc.)", type: "text", required: true },
      { name: "rank", label: "Rank/Score", type: "text" }
    ]
  },
  {
    id: "onlineCourse", icon: "💻", title: "Students Undergoing Online Courses", sheetSection: "Students Undergoing Online Courses",
    fields: [
      { name: "rollNo", label: "Student Roll No", type: "text", required: true },
      { name: "programName", label: "Name of Program", type: "text", required: true },
      { name: "courseTitle", label: "Title of Course", type: "text", required: true },
      { name: "platform", label: "Platform Name", type: "text", required: true },
      { name: "registrationNo", label: "Registration No", type: "text", required: true },
      { name: "fromDate", label: "From", type: "date", required: true },
      { name: "toDate", label: "To", type: "date", required: true },
      { name: "completed", label: "Completed", type: "select", options: ["Yes", "No"] },
      { name: "creditsTransferred", label: "Credits Transferred to Transcripts", type: "text", required: true },
      { name: "totalStudentsOffered", label: "No of students offered Online Courses in the program", type: "number", required: true },
      { name: "reportLink", label: "Link", type: "url", required: false }
    ]
  },
  {
    id: "fdp", icon: "📈", title: "Faculty Development Program Attended", sheetSection: "Faculty Development Program Attended by Faculty",
    fields: [
      { name: "facultyNameAttended", label: "Name of Faculty who attended", type: "text", required: true },
      { name: "programTitle", label: "Title of Program", type: "text", required: true },
      { name: "fromDate", label: "From", type: "date", required: true },
      { name: "toDate", label: "To", type: "date", required: true },
      { name: "level", label: "National / International", type: "select", options: ["National", "International"] },
      { name: "organizer", label: "Organizer Details", type: "text", required: true },
      { name: "conferenceDates", label: "Dates of Conference", type: "text", required: true },
      { name: "mode", label: "Online / Offline", type: "select", options: ["Online", "Offline"] },
      { name: "venue", label: "Venue", type: "text", required: true }
    ]
  },
  {
    id: "collaboration", icon: "🤝", title: "Collaboration / MoU", sheetSection: "Collaboration / MoU",
    fields: [
      { name: "collaboratingOrgDetails", label: "Details of Collaborating Organization", type: "text", required: true },
      { name: "institutionName", label: "Name of Institution / Industry", type: "text", required: true },
      { name: "mouDate", label: "Date of Signing MoU", type: "date", required: true },
      { name: "mouDuration", label: "Duration of MoU", type: "text", required: true },
      { name: "mouScope", label: "Scope of MoU", type: "textarea", required: true },
      { name: "beneficiaryDetails", label: "Beneficiary Details", type: "textarea", required: true },
      { name: "remarks", label: "Remarks", type: "textarea", required: false }
    ]
  },
  {
    id: "phdAward", icon: "🎓", title: "PhD Award", sheetSection: "PhD Award",
    fields: [
      { name: "scholarName", label: "Name of the PhD scholar", type: "text", required: true },
      { name: "guideName", label: "Name of Guide / Co-Guide", type: "text", required: true },
      { name: "thesisTitle", label: "Title of Thesis", type: "text", required: true },
      { name: "yearRegistration", label: "Year of Registration", type: "number", required: true },
      { name: "yearAward", label: "Year of Award of PhD", type: "number", required: true },
      { name: "subjectAreas", label: "Subject Areas", type: "text", required: true },
      { name: "remarks", label: "Remarks", type: "textarea", required: false }
    ]
  },
  {
    id: "placement", icon: "🏢", title: "Placement Details", sheetSection: "Placement Details",
    fields: [
      { name: "batchSize", label: "Batch Size", type: "number", required: true },
      { name: "studentsApplied", label: "No of Students Applied", type: "number", required: true },
      { name: "companyName", label: "Name of the Company", type: "text", required: true },
      { name: "academicYear", label: "Academic Year", type: "text", required: true },
      { name: "studentsPlaced", label: "Number of Students Placed", type: "number", required: true },
      { name: "maxSalary", label: "Maximum Salary Offered", type: "number", required: false },
      { name: "minSalary", label: "Minimum Salary Offered", type: "number", required: false },
      { name: "medianSalary", label: "Median Salary Offered", type: "number", required: false }
    ]
  },
  {
    id: "adminDashboard", icon: "⚙️", title: "Admin Dashboard", sheetSection: "Admin Dashboard",
    fields: []
  },
  {
    id: "additionalFeature", icon: "✨", title: "Additional System Feature", sheetSection: "Additional Feature",
    fields: []
  }
];

function App() {
  const [isDriveAuthenticated, setIsDriveAuthenticated] = useState(false);
  const [userProfile, setUserProfile] = useState(null);

  // ── Auth State (persisted in localStorage) ──────────────────────────────
  const [isLoggedIn, setIsLoggedIn] = useState(() => !!localStorage.getItem("authToken"));
  const [loggedInUser, setLoggedInUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("authUser") || "null"); } catch { return null; }
  });

  const handleLogout = () => {
    localStorage.removeItem("authToken");
    localStorage.removeItem("authUser");
    setIsLoggedIn(false);
    setLoggedInUser(null);
    setCurrentView("excelManager");
  };
  // ────────────────────────────────────────────────────────────────────────

  const [currentView, setCurrentView] = useState("excelManager");
  const [activeActivity, setActiveActivity] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState({ message: "", type: "" });
  const [animateOut, setAnimateOut] = useState(false);

  // Dashboard data
  const [storedData, setStoredData] = useState({});
  const [fileFilter, setFileFilter] = useState("all");
  const [sectionFilter, setSectionFilter] = useState("all");
  const [editingRow, setEditingRow] = useState(null); // { fileName, section, index, values }
  const [deletingRow, setDeletingRow] = useState(null);
  const [fadeOutRow, setFadeOutRow] = useState(null);
  const [isImporting, setIsImporting] = useState(false);
  const [excelManagerModule, setExcelManagerModule] = useState(null);
  const [moduleFormData, setModuleFormData] = useState({});
  const [parsedExcelData, setParsedExcelData] = useState(null);
  const [activeFileName, setActiveFileName] = useState("");
  const [showFileNamePrompt, setShowFileNamePrompt] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [showExportPicker, setShowExportPicker] = useState(false);

  // Common User Data (Auto-filled)
  const [commonData, setCommonData] = useState({
    instituteName: "",
    department: "",
    country: "",
    facultyName: "",
    subDepartment: "",
    projectCode: ""
  });

  const [customFields, setCustomFields] = useState([]);
  const [showCustomFieldUI, setShowCustomFieldUI] = useState(false);
  const [newCustomField, setNewCustomField] = useState({ label: "", type: "text" });

  const [formSections, setFormSections] = useState({});
  const [file, setFile] = useState(null);
  const fileInputRef = useRef(null);
  const excelInputRef = useRef(null);

  const initFormSections = () => {
    const initData = {};
    ACTIVITY_TYPES.forEach(act => {
      initData[act.id] = {};
      act.fields.forEach(f => {
        initData[act.id][f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
      });
    });
    setFormSections(initData);
  };

  const checkAuthStatus = useCallback(async () => {
    try {
      const statusRes = await axios.get(`${API_BASE_URL}/auth/google/status`);
      setIsDriveAuthenticated(statusRes.data.authenticated);
      if (statusRes.data.authenticated) {
        const profileRes = await axios.get(`${API_BASE_URL}/auth/user`);
        setUserProfile(profileRes.data);
      }
    } catch (error) {
      console.error("Auth check failed", error);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
    fetchStoredData();
    const saved = localStorage.getItem("academicCommonData");
    if (saved) {
      try { setCommonData(JSON.parse(saved)); } catch (e) { }
    }
  }, [checkAuthStatus]);

  const fetchStoredData = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/activities`);
      setStoredData(res.data || {});
    } catch (err) {
      console.error("Failed to fetch stored data", err);
    }
  };

  useEffect(() => {
    if (toast.message) {
      const timer = setTimeout(() => setToast({ message: "", type: "" }), 3000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const handleCommonChange = (e) => {
    const newData = { ...commonData, [e.target.name]: e.target.value };
    setCommonData(newData);
    localStorage.setItem("academicCommonData", JSON.stringify(newData));
  };

  const handleFormSectionChange = (sectionId, fieldName, value) => {
    setFormSections(prev => ({
      ...prev,
      [sectionId]: {
        ...(prev[sectionId] || {}),
        [fieldName]: value
      }
    }));
  };


  const submitGlobalForm = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    let hasData = false;
    const parsedData = [];
    const timestamp = new Date().toLocaleString();
    const { instituteName, department, country, facultyName } = commonData;

    if (!instituteName || !department || !facultyName) {
      showToast("Please fill the required Common Details (Institute, Department, Faculty Name)", "error");
      return;
    }

    ACTIVITY_TYPES.forEach(activity => {
      if (!formSections[activity.id]) return;
      const sectionData = formSections[activity.id];
      const isFilled = Object.values(sectionData).some(val => val && val.trim() !== "");
      if (!isFilled) return;

      hasData = true;
      let orderedValues = [];
      const getVal = (name) => sectionData[name] || "";

      if (activity.id === "researchGrant") {
        orderedValues = [
           "", instituteName, facultyName, department,
           getVal("fundingAgency"), getVal("schemeName"), getVal("investigators"),
           getVal("projectTitle"), getVal("duration"), getVal("sanctionDate"), getVal("agencyType"),
           getVal("collaborationDetails"), getVal("projectDetails")
        ];
      } else if (activity.id === "conference") {
        orderedValues = [
           "", instituteName, department, 
           getVal("authors"), getVal("paperTitle"), getVal("conferenceDetails"),
           getVal("level"), getVal("organizers"), getVal("conferenceDates"), getVal("venue")
        ];
      } else if (activity.id === "seedMoney") {
        orderedValues = [
           "", getVal("projectCode"), getVal("facultyName") || facultyName, getVal("subDepartment"),
           getVal("schemeName"), getVal("investigators"), getVal("projectTitle"), getVal("duration"),
           getVal("sanctionDate"), getVal("startDate"), getVal("completionDate"), getVal("projectCost"),
           getVal("agencyType"), getVal("collaborationDetails"), getVal("projectDetails"), 
           getVal("amountUtilized"), getVal("projectStatus"), getVal("monthYear")
        ];
      } else {
        orderedValues = [ timestamp, instituteName, department, country, facultyName ];
        activity.fields.forEach(f => orderedValues.push(getVal(f.name)));
      }

      parsedData.push({
        section: activity.sheetSection,
        rows: [ orderedValues ]
      });
    });

    if (!hasData) {
      showToast("Please fill at least one activity section.", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      await axios.post(`${API_BASE_URL}/activity/bulk`, {
          fileName: activeFileName || "Default",
          parsedData
      });
      showToast("Data submitted successfully!");
      initFormSections();
      fetchStoredData();
      setCurrentView("excelManager");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      showToast("Submission failed: " + (err.response?.data?.error || err.message), "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const showToast = (message, type = "success") => setToast({ message, type });

  const openGlobalForm = () => {
    initFormSections();
    setCustomFields([]);
    setShowCustomFieldUI(false);
    setCurrentView("addData");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // --- Excel Manager Module Helpers ---
  const getSectionRecordCount = (sectionName) => {
    let count = 0;
    Object.values(storedData).forEach(fileData => {
      if (fileData[sectionName]) count += fileData[sectionName].length;
    });
    return count;
  };

  const initModuleForm = (activity) => {
    const data = {};
    activity.fields.forEach(f => {
      data[f.name] = f.type === "select" && f.options?.length ? f.options[0] : "";
    });
    setModuleFormData(data);
  };

  const handleModuleFormChange = (fieldName, value) => {
    setModuleFormData(prev => ({ ...prev, [fieldName]: value }));
  };

  const handleModuleSubmit = async (activity) => {
    if (isSubmitting) return;

    const isFilled = Object.values(moduleFormData).some(val => val && val.toString().trim() !== "");
    if (!isFilled) {
      showToast("Please fill in at least one field.", "error");
      return;
    }

    // Check required fields
    const missingRequired = activity.fields.filter(f => f.required && (!moduleFormData[f.name] || moduleFormData[f.name].toString().trim() === ""));
    if (missingRequired.length > 0) {
      showToast(`Please fill required field: ${missingRequired[0].label}`, "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const orderedValues = activity.fields.map(f => moduleFormData[f.name] || "");
      const fileName = activeFileName || "Default";

      await axios.post(`${API_BASE_URL}/activity/bulk`, {
        fileName,
        parsedData: [{
          section: activity.sheetSection,
          rows: [orderedValues]
        }]
      });

      showToast(`${activity.title} record added successfully!`);
      initModuleForm(activity);
      await fetchStoredData();
    } catch (err) {
      showToast("Submission failed: " + (err.response?.data?.error || err.message), "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const getModuleSectionRows = (sectionName) => {
    const rows = [];
    Object.entries(storedData).forEach(([fileName, fileData]) => {
      if (fileData[sectionName]) {
        fileData[sectionName].forEach((row, idx) => {
          rows.push({ fileName, section: sectionName, index: idx, row });
        });
      }
    });
    return rows;
  };

  const handleExport = async (fileName) => {
    try {
      showToast("Preparing Excel Export...", "success");
      window.open(`${API_BASE_URL}/export/activities?fileName=${encodeURIComponent(fileName)}`, '_blank');
    } catch (error) {
      showToast("Export failed: " + error.message, "error");
    }
  };

  const handleExportClick = () => {
    const files = Object.keys(storedData);
    if (files.length === 0) {
      showToast("No data to export", "error");
      return;
    }
    if (files.length === 1) {
      handleExport(files[0]);
      return;
    }
    setShowExportPicker(true);
  };

  const handleDeleteRecord = (fileName, section, index) => {
    setDeletingRow({ fileName, section, index });
  };

  const confirmDelete = async () => {
    if (!deletingRow) return;
    const { fileName, section, index } = deletingRow;
    const rowKey = `${fileName}_${section}_${index}`;
    setDeletingRow(null);
    setFadeOutRow(rowKey);
    
    setTimeout(async () => {
      try {
        await axios.delete(`${API_BASE_URL}/activity/${encodeURIComponent(fileName)}/${encodeURIComponent(section)}/${index}`);
        showToast("Record deleted successfully");
        fetchStoredData();
      } catch (err) {
        showToast("Delete failed: " + (err.response?.data?.error || err.message), "error");
      } finally {
        setFadeOutRow(null);
      }
    }, 250);
  };

  const handleEditStart = (fileName, section, index, values) => {
    setEditingRow({ fileName, section, index, values: [...values] });
  };

  const handleEditSave = async () => {
    if (!editingRow) return;
    try {
      await axios.put(
        `${API_BASE_URL}/activity/${encodeURIComponent(editingRow.fileName)}/${encodeURIComponent(editingRow.section)}/${editingRow.index}`,
        { values: editingRow.values }
      );
      showToast("Record updated");
      setEditingRow(null);
      fetchStoredData();
    } catch (err) {
      showToast("Update failed: " + (err.response?.data?.error || err.message), "error");
    }
  };

  const handleImportExcel = async (e) => {
    const importFile = e.target.files[0];
    if (!importFile) return;
    setIsImporting(true);
    try {
      const fd = new FormData();
      fd.append("excelFile", importFile);
      const res = await axios.post(`${API_BASE_URL}/import/excel`, fd, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      showToast(res.data.message || "File parsed successfully");
      if (res.data.fileName) setActiveFileName(res.data.fileName);
      setParsedExcelData({ fileName: res.data.fileName, sections: res.data.parsedData });
      // do not clear input yet if we are editing
      // do not change view, stay on excelManager to edit parsed data
    } catch (err) {
      showToast("Import failed: " + (err.response?.data?.error || err.message), "error");
    } finally {
      setIsImporting(false);
      if (excelInputRef.current) excelInputRef.current.value = "";
    }
  };

  const getTotalRecords = (sections) => {
    if (!sections) return 0;
    return Object.values(sections).reduce((sum, arr) => sum + (arr || []).length, 0);
  };

  const fileNames = Object.keys(storedData);
  const totalRecords = fileNames.reduce((sum, fn) => {
    return sum + getTotalRecords(storedData[fn]);
  }, 0);

  const flatSections = [];
  if (fileFilter === "all") {
    fileNames.forEach(fn => {
      const sections = storedData[fn] || {};
      Object.entries(sections)
        .filter(([sec]) => sectionFilter === "all" || sec === sectionFilter)
        .filter(([, rows]) => (rows || []).length > 0)
        .forEach(([sec, rows]) => {
          (rows || []).forEach((row, ri) => {
            flatSections.push({ fileName: fn, section: sec, index: ri, row });
          });
        });
    });
  } else {
    let rowsToRender = Object.entries(storedData[fileFilter] || {})
      .filter(([sec]) => sectionFilter === "all" || sec === sectionFilter)
      .filter(([, rows]) => (rows || []).length > 0)
      .flatMap(([sec, rows]) => 
        (rows || []).map((row, idx) => ({ 
          fileName: fileFilter, 
          section: sec, 
          index: idx, 
          row 
        }))
      );
    flatSections.push(...rowsToRender);
  }

  const allSectionNames = [...new Set(fileNames.flatMap(fn => Object.keys(storedData[fn] || {})))];

  // ── Auth Guard ────────────────────────────────────────────────────────
  if (!isLoggedIn) {
    return <LoginPage onLoginSuccess={(user) => {
      setIsLoggedIn(true);
      setLoggedInUser(user);
      // Role-based redirect
      if (user.role === "student") {
        setCurrentView("excelManager");
        // Trigger the add-data flow for students
        setTimeout(() => { setNewFileName(""); setShowFileNamePrompt(true); }, 300);
      } else {
        setCurrentView("excelManager");
      }
    }} />;
  }
  // ─────────────────────────────────────────────────────────────────────

  const roleMeta = {
    admin:   { label: "Admin",   icon: "🛡️" },
    faculty: { label: "Faculty", icon: "👩‍🏫" },
    student: { label: "Student", icon: "🎓" }
  };
  const roleInfo = roleMeta[loggedInUser?.role] || { label: loggedInUser?.role || "User", icon: "👤" };

  return (
    <div className="layout">
      {/* File Name Prompt Modal */}
      {showFileNamePrompt && (
        <div className="modal-overlay animate-fade-in" onClick={() => setShowFileNamePrompt(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h3>Enter Excel File Name</h3>
            <p>This name will be used for the exported Excel file.</p>
            <input
              className="modal-input"
              type="text"
              placeholder="e.g. Faculty_Activity_Report_2026"
              value={newFileName}
              onChange={e => setNewFileName(e.target.value)}
              autoFocus
              onKeyDown={e => {
                if (e.key === 'Enter' && newFileName.trim()) {
                  setActiveFileName(newFileName.trim());
                  setShowFileNamePrompt(false);
                  openGlobalForm();
                }
              }}
            />
            <div className="modal-actions">
              <button className="btn small-btn cancel-btn" onClick={() => setShowFileNamePrompt(false)}>Cancel</button>
              <button className="btn primary-btn small-btn" onClick={() => {
                if (!newFileName.trim()) return;
                setActiveFileName(newFileName.trim());
                setShowFileNamePrompt(false);
                openGlobalForm();
              }}>Continue</button>
            </div>
          </div>
        </div>
      )}

      {/* Export File Picker Modal */}
      {showExportPicker && (
        <div className="modal-overlay animate-fade-in" onClick={() => setShowExportPicker(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h3>Which file do you want to export?</h3>
            <div className="file-picker-list">
              {fileNames.map(fn => (
                <button key={fn} className="file-picker-item" onClick={() => { setShowExportPicker(false); handleExport(fn); }}>
                  <span className="file-picker-name">{fn}</span>
                  <span className="file-picker-count">
                    <p className="card-value">{getTotalRecords(storedData[fn])} records</p>
                  </span>
                </button>
              ))}
            </div>
            <div className="modal-actions">
              <button className="btn small-btn cancel-btn" onClick={() => setShowExportPicker(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Top App Bar */}
      <header className="app-header">
        <div className="header-content">
          <div className="logo-group">
            <div className="logo-icon">📊</div>
            <div>
              <h1>Academic Data Portal</h1>
              <p>University Data Management</p>
            </div>
          </div>

          <div className="header-actions">
            <div className="header-user-group">
              {/* Role badge */}
              {loggedInUser && (
                <span className={`role-badge ${loggedInUser.role}`}>
                  {roleInfo.icon} {loggedInUser.displayName || roleInfo.label}
                </span>
              )}
              {/* Google Drive chip */}
              {isDriveAuthenticated ? (
                <div className="drive-chip connected" title="Connected to Google Drive & Sheets">
                  <div className="status-dot"></div>
                  <span>{userProfile?.name || "Connected"}</span>
                </div>
              ) : (
                <button
                  className="btn primary-btn small-btn glass"
                  onClick={() => window.location.href = `${API_BASE_URL}/auth/google`}
                >
                  Connect Drive / Sheets
                </button>
              )}
              {/* User Management Button for Admins */}
              {(loggedInUser?.role === "super_admin" || loggedInUser?.role === "admin") && (
                <button 
                  className={`btn small-btn glass ${currentView === "userManagement" ? "active" : ""}`}
                  onClick={() => setCurrentView(currentView === "userManagement" ? "dashboard" : "userManagement")}
                >
                  👥 Manage Users
                </button>
              )}
              {/* Logout */}
              <button className="logout-btn" onClick={handleLogout} title="Sign out">⏏ Logout</button>
            </div>
          </div>
        </div>
      </header>

      <main className="main-content">

        {/* VIEW: Stored Data Dashboard (Homepage) */}
        {currentView === "dashboard" && (
          <div className="dashboard-view animate-fade-in">
            <div className="dashboard-intro">
              <h2>UFAMS Activity Management</h2>
              <p>Manage and track all faculty activity records</p>
            </div>

            <div className="dashboard-actions">
              <button className="btn primary-btn action-btn" onClick={() => { setNewFileName(""); setShowFileNamePrompt(true); }}>
                Add Data
              </button>
              <button className="btn primary-btn action-btn manage-btn" onClick={() => setCurrentView("excelManager")}>
                Manage Excel
              </button>
            </div>
          </div>
        )}

        {/* VIEW: Add Data — massive single page form */}
        {currentView === "addData" && (
          <div className="dashboard-view animate-fade-in" style={{ maxWidth: '900px', margin: '0 auto' }}>
            <div className="form-header-bar">
              <button type="button" className="btn icon-btn" onClick={() => { setCurrentView("excelManager"); fetchStoredData(); }}>
                &larr; Back to Dashboard
              </button>
              <h2>Add New Data</h2>
              <div className="active-file-badge">{activeFileName || "Default"}</div>
            </div>

            <form className="glass-form" onSubmit={submitGlobalForm} style={{ marginBottom: '3rem' }}>
              {/* Common Details (applied across all data) */}
              <div className="form-section" style={{ borderBottom: '2px solid var(--border-color)', paddingBottom: '2rem', marginBottom: '2rem' }}>
                <h3 className="section-title" style={{ fontSize: '1.4rem' }}>Common Details</h3>
                <p style={{ color: "var(--text-light)", marginBottom: "1rem", fontSize: "0.9rem" }}>These details will be applied generally across the activities you fill below.</p>
                <div className="input-grid">
                  <div className="input-field">
                    <label>Institute Name</label>
                    <input name="instituteName" value={commonData.instituteName} onChange={handleCommonChange} required placeholder="e.g. MIT" />
                  </div>
                  <div className="input-field">
                    <label>Department</label>
                    <input name="department" value={commonData.department} onChange={handleCommonChange} required placeholder="e.g. Computer Science" />
                  </div>
                  <div className="input-field">
                    <label>Faculty Name</label>
                    <input name="facultyName" value={commonData.facultyName} onChange={handleCommonChange} required placeholder="Your Full Name" />
                  </div>
                  <div className="input-field">
                    <label>Country</label>
                    <input name="country" value={commonData.country} onChange={handleCommonChange} required placeholder="e.g. USA" />
                  </div>
                </div>
              </div>

              {/* Mapped Activity Forms */}
              {(ACTIVITY_TYPES || []).filter(a => (a.fields || []).length > 0).map(activity => (
                <div key={activity.id} className="form-section animate-fade-in" style={{ padding: '2rem 1rem', background: 'rgba(255,255,255,0.4)', borderRadius: '12px', marginBottom: '2rem', border: '1px solid rgba(226, 232, 240, 0.8)' }}>
                  <h3 className="section-title" style={{ color: 'var(--primary-color)', marginBottom: '1.2rem', paddingBottom: '0.5rem', borderBottom: '1px solid var(--border-color)' }}>
                    {activity.title}
                  </h3>
                  <div className="input-grid">
                    {(activity.fields || []).map(field => {
                       const val = formSections[activity.id]?.[field.name] || "";
                       return (
                          <div className="input-field" key={field.name} style={(field.type === 'text' && field.name.includes('Title')) || field.type === 'textarea' ? { gridColumn: "1 / -1" } : {}}>
                            <label>{field.label}</label>
                            {field.type === "select" ? (
                              <select value={val} onChange={(e) => handleFormSectionChange(activity.id, field.name, e.target.value)}>
                                <option value="" disabled>Select...</option>
                                {(field.options || []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                            ) : field.type === "textarea" ? (
                              <textarea
                                value={val}
                                onChange={(e) => handleFormSectionChange(activity.id, field.name, e.target.value)}
                                placeholder={`Enter ${field.label.toLowerCase()}`}
                                rows="3"
                                style={{ padding: "0.7rem 1rem", border: "1px solid var(--border-color)", borderRadius: "8px", fontFamily: "inherit", resize: "vertical" }}
                              ></textarea>
                            ) : (
                              <input
                                type={field.type}
                                value={val}
                                onChange={(e) => handleFormSectionChange(activity.id, field.name, e.target.value)}
                                min={field.type === "number" ? 0 : undefined}
                                placeholder={`Enter ${field.label.toLowerCase()}`}
                              />
                            )}
                          </div>
                       );
                    })}
                  </div>
                </div>
              ))}

              <div className="form-actions" style={{ gap: "10px", marginTop: "3rem", justifyContent: "flex-end" }}>
                <button type="button" className="btn primary-btn action-btn manage-btn" onClick={() => handleExport(activeFileName || "Default")}>
                  Export
                </button>
                <button type="submit" className="btn primary-btn submit-btn" disabled={isSubmitting} style={{ padding: '0.8rem 2.5rem', fontSize: '1.05rem' }}>
                  {isSubmitting ? <span className="spinner"></span> : "Submit Data"}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* VIEW: Excel Manager */}
        {currentView === "excelManager" && (
          <div className="dashboard-view animate-fade-in">
            <div className="form-header-bar">
              <button type="button" className="btn icon-btn" onClick={() => {
                if (excelManagerModule) {
                  setExcelManagerModule(null);
                } else {
                  setCurrentView("excelManager"); fetchStoredData();
                }
              }}>
                &larr; {excelManagerModule ? 'Back to Modules' : 'Back to Dashboard'}
              </button>
              <h2>{excelManagerModule ? `${excelManagerModule.icon} ${excelManagerModule.title}` : '📋 Excel Manager'}</h2>
              <div style={{ width: 44 }}></div>
            </div>

            {/* --- Parsed Excel Review (shown after upload) --- */}
            {parsedExcelData ? (
              <div className="parsed-excel-data">
                <div className="glass-form" style={{ marginBottom: "2rem", padding: "1.5rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                   <h3 style={{ margin: 0, color: "#0f172a" }}>Review & Edit Data ({parsedExcelData.fileName})</h3>
                   <div style={{ display: "flex", gap: "10px" }}>
                      <button className="btn small-btn cancel-btn" onClick={() => {
                        setParsedExcelData(null);
                        if (excelInputRef.current) excelInputRef.current.value = "";
                      }}>Cancel</button>
                      <button className="btn primary-btn small-btn" disabled={isSubmitting} onClick={async () => {
                         setIsSubmitting(true);
                         try {
                           await axios.post(`${API_BASE_URL}/activity/bulk`, {
                               fileName: parsedExcelData.fileName,
                               parsedData: parsedExcelData.sections
                           });
                           showToast("Records saved successfully");
                           setParsedExcelData(null);
                           if (excelInputRef.current) excelInputRef.current.value = "";
                           fetchStoredData();
                         } catch (err) {
                           showToast("Save failed: " + (err.response?.data?.error || err.message), "error");
                         } finally {
                           setIsSubmitting(false);
                         }
                      }}>
                         {isSubmitting ? <span className="spinner"></span> : "Submit Data"}
                      </button>
                      <button className="btn primary-btn small-btn manage-btn" onClick={() => handleExport(parsedExcelData.fileName)}>
                         Export
                      </button>
                   </div>
                </div>

                {(parsedExcelData.sections || []).length === 0 ? (
                   <p style={{ textAlign: "center", color: "var(--text-light)" }}>No recognizable sections found.</p>
                ) : (
                   (parsedExcelData.sections || []).map((sec, sIdx) => (
                      <div key={sec.section} className="glass-form" style={{ marginBottom: "2rem", padding: "1.5rem" }}>
                         <h4 className="section-title" style={{ fontSize: "1.1rem", marginBottom: "1rem", color: "var(--primary-color)" }}>{sec.section}</h4>
                         {(sec.rows || []).map((row, rIdx) => (
                            <div key={rIdx} className="input-grid" style={{ marginBottom: "1.5rem", paddingBottom: "1.5rem", borderBottom: rIdx < (sec.rows || []).length -1 ? "1px solid var(--border-color)" : "none" }}>
                               {(sec.headers || []).map((hdr, cIdx) => (
                                  <div key={cIdx} className="input-field">
                                     <label>{hdr}</label>
                                     <input 
                                        className="modal-input"
                                        style={{ background: "#fff", border: "1px solid var(--border-color)", padding: "0.6rem" }}
                                        value={row[cIdx] || ""} 
                                        onChange={(e) => {
                                           const newData = {...parsedExcelData};
                                           newData.sections[sIdx].rows[rIdx][cIdx] = e.target.value;
                                           setParsedExcelData(newData);
                                        }}
                                     />
                                  </div>
                               ))}
                            </div>
                         ))}
                      </div>
                   ))
                )}
              </div>

            /* --- Module Detail View --- */
            ) : excelManagerModule ? (
              <div className="module-detail animate-fade-in">
                {/* Add Data Form */}
                <div className="glass-form module-form">
                  <div className="module-form-header">
                    <h3 className="section-title"><span className="module-form-icon">{excelManagerModule.icon}</span> Add {excelManagerModule.title}</h3>
                    <span className="module-record-badge">{getSectionRecordCount(excelManagerModule.sheetSection)} records</span>
                  </div>

                  {excelManagerModule.fields.length === 0 ? (
                    <p style={{ color: 'var(--text-light)', textAlign: 'center', padding: '2rem' }}>This module does not have input fields.</p>
                  ) : (
                    <>
                      <div className="input-grid">
                        {excelManagerModule.fields.map(field => {
                          const val = moduleFormData[field.name] || "";
                          return (
                            <div className="input-field" key={field.name} style={(field.type === 'textarea' || (field.type === 'text' && field.name.includes('Title'))) ? { gridColumn: '1 / -1' } : {}}>
                              <label>{field.label} {field.required && <span style={{ color: '#ef4444' }}>*</span>}</label>
                              {field.type === "select" ? (
                                <select value={val} onChange={(e) => handleModuleFormChange(field.name, e.target.value)}>
                                  <option value="" disabled>Select...</option>
                                  {(field.options || []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                                </select>
                              ) : field.type === "textarea" ? (
                                <textarea
                                  value={val}
                                  onChange={(e) => handleModuleFormChange(field.name, e.target.value)}
                                  placeholder={`Enter ${field.label.toLowerCase()}`}
                                  rows="3"
                                  style={{ padding: '0.7rem 1rem', border: '1px solid var(--border-color)', borderRadius: '8px', fontFamily: 'inherit', resize: 'vertical', fontSize: '0.95rem' }}
                                />
                              ) : (
                                <input
                                  type={field.type}
                                  value={val}
                                  onChange={(e) => handleModuleFormChange(field.name, e.target.value)}
                                  min={field.type === "number" ? 0 : undefined}
                                  placeholder={`Enter ${field.label.toLowerCase()}`}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="module-form-actions">
                        <button type="button" className="btn small-btn cancel-btn" onClick={() => initModuleForm(excelManagerModule)}>Clear Form</button>
                        <button
                          type="button"
                          className="btn primary-btn module-submit-btn"
                          disabled={isSubmitting}
                          onClick={() => handleModuleSubmit(excelManagerModule)}
                        >
                          {isSubmitting ? <span className="spinner"></span> : '＋ Add Data'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

            /* --- Module Cards Grid --- */
            ) : (
              <div className="module-grid-container">
                {/* Toolbar: Import & Export */}
                <div className="module-toolbar">
                  <div className="module-toolbar-left">
                    <div className="file-upload-box excel-drop module-import-box">
                      <input
                        type="file"
                        ref={excelInputRef}
                        accept=".xlsx,.xls"
                        onChange={handleImportExcel}
                      />
                      <div className="drop-label">
                        {isImporting ? (
                          <><span className="spinner"></span> Importing...</>
                        ) : (
                          <>📥 Import Excel</>  
                        )}
                      </div>
                    </div>
                    <button className="btn primary-btn action-btn" style={{ fontSize: '0.9rem', padding: '0.6rem 1.5rem' }} onClick={handleExportClick}>
                      📤 Export Data
                    </button>
                  </div>
                  <div className="module-toolbar-right">
                    <span className="record-count">{totalRecords} total records</span>
                  </div>
                </div>

                {/* Activity Module Cards */}
                <div className="module-grid">
                  {ACTIVITY_TYPES.filter(a => (a.fields || []).length > 0).map(activity => {
                    const count = getSectionRecordCount(activity.sheetSection);
                    return (
                      <div
                        key={activity.id}
                        className="module-card"
                        onClick={() => {
                          setExcelManagerModule(activity);
                          initModuleForm(activity);
                          if (!activeFileName) setActiveFileName("Default");
                        }}
                      >
                        <div className="module-card-icon">{activity.icon}</div>
                        <div className="module-card-body">
                          <div className="module-card-title">{activity.title}</div>
                          <div className="module-card-meta">{activity.fields.length} fields</div>
                        </div>
                        {count > 0 && (
                          <div className="module-card-badge">{count}</div>
                        )}
                        <div className="module-card-arrow">→</div>
                      </div>
                    );
                  })}
                </div>

                {/* Stored Data Section on Excel Manager Main Page */}
                <div className="stored-data-container glass-form" style={{ marginTop: '2rem' }}>
                  <div className="stored-data-header">
                    <h3>📊 Stored Data</h3>
                    <div className="stored-data-controls">
                      <span className="record-count">{totalRecords} record{totalRecords !== 1 ? 's' : ''}</span>
                    </div>
                  </div>

                  {totalRecords === 0 ? (
                    <div className="empty-state">
                      <p>No activity records stored yet.</p>
                      <p>Click a module above to add records or use <strong>Import Excel</strong> to import data.</p>
                    </div>
                  ) : (
                    <div className="data-sections">
                      <div className="data-section-block">
                        <div className="table-wrapper">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>File Name</th>
                                <th>Section Name</th>
                                <th>Faculty Name</th>
                                <th>Department</th>
                                <th>Activity Title</th>
                                <th>Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(flatSections || []).map(({ fileName, section, index, row }, tableIndex) => {
                                const getVal = (idx) => row[idx] || "-";
                                let faculty = "-";
                                let dept = getVal(2);
                                let title = "-";

                                if (section.includes("Seed Money")) {
                                  faculty = getVal(2);
                                  dept = getVal(3);
                                  title = getVal(6);
                                } else if (section.includes("E Content") || section.includes("Sports") || section.includes("Capacity") || section.includes("Online Course") || section.includes("Placement") || section.includes("Professional Dev") || section.includes("Faculty Dev")) {
                                   faculty = getVal(1) || getVal(2);
                                   dept = getVal(2) || getVal(3);
                                   title = getVal(3) || getVal(4) || getVal(5);
                                } else {
                                  faculty = getVal(4);
                                  if (!faculty || faculty.trim() === "") faculty = getVal(1);
                                  dept = getVal(2);
                                  title = getVal(5) || getVal(6) || getVal(7);
                                }

                                const rowKey = `${fileName}_${section}_${index}`;

                                return (
                                  <tr key={rowKey} className={`data-row ${fadeOutRow === rowKey ? 'animate-fade-out' : ''}`}>
                                    <td title={fileName}>{(fileName?.length || 0) > 20 ? fileName.slice(0, 20) + "..." : (fileName || "")}</td>
                                    <td title={section}>{(section?.length || 0) > 25 ? section.slice(0, 25) + "..." : (section || "")}</td>
                                    <td>{faculty}</td>
                                    <td>{dept}</td>
                                    <td title={title}>{(title?.length || 0) > 30 ? title.slice(0, 30) + "..." : (title || "")}</td>
                                    <td className="action-cell">
                                      <button className="btn small-btn edit-btn" onClick={() => handleEditStart(fileName, section, index, row)}>Edit</button>
                                      <button className="btn small-btn delete-btn" onClick={() => handleDeleteRecord(fileName, section, index)}>Delete</button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Edit Modal */}
                  {editingRow && (
                    <div className="modal-overlay animate-fade-in" onClick={() => setEditingRow(null)}>
                      <div className="modal-box" style={{ maxWidth: "600px", maxHeight: "90vh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
                        <h3>Edit Record</h3>
                        <p style={{ marginBottom: "0.5rem", fontSize: "0.85rem", color: "var(--primary-color)" }}>
                          File: <strong>{editingRow.fileName}</strong> | Section: <strong>{editingRow.section}</strong>
                        </p>
                        <div style={{ display: "grid", gap: "10px", marginTop: "1rem" }}>
                          {(editingRow.values || []).map((val, ci) => (
                            <div key={ci} className="input-field">
                              <label>Column {ci + 1}</label>
                              <input
                                className="modal-input"
                                value={val}
                                onChange={e => {
                                  const newVals = [...editingRow.values];
                                  newVals[ci] = e.target.value;
                                  setEditingRow({ ...editingRow, values: newVals });
                                }}
                              />
                            </div>
                          ))}
                        </div>
                        <div className="modal-actions" style={{ marginTop: "2rem" }}>
                          <button className="btn small-btn cancel-btn" onClick={() => setEditingRow(null)}>Cancel</button>
                          <button className="btn primary-btn small-btn" onClick={handleEditSave}>Save Changes</button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Delete Confirmation Modal */}
                  {deletingRow && (
                    <div className="modal-overlay animate-fade-in" onClick={() => setDeletingRow(null)}>
                      <div className="modal-box" onClick={e => e.stopPropagation()}>
                        <h3>Confirm Deletion</h3>
                        <p>Are you sure you want to delete this record from <strong>{deletingRow.section}</strong>?</p>
                        <div className="modal-actions" style={{ marginTop: "2rem" }}>
                          <button className="btn small-btn cancel-btn" onClick={() => setDeletingRow(null)}>Cancel</button>
                          <button className="btn primary-btn small-btn" style={{ background: "#ef4444" }} onClick={confirmDelete}>Delete</button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* VIEW: User Management Dashboard (Admins purely) */}
        {currentView === "userManagement" && (
          <div className="dashboard-view animate-fade-in">
             <div className="form-header-bar">
               <button type="button" className="btn icon-btn" onClick={() => setCurrentView("dashboard")}>
                 &larr; Back to Dashboard
               </button>
               <h2>👥 User Management</h2>
               <div style={{ width: 44 }}></div>
             </div>
             <UserManagement currentUser={loggedInUser} />
          </div>
        )}

      </main>

      {/* Global Toast */}
      <div className={`toast-container ${toast.message ? "visible" : ""} ${toast.type}`}>
        <div className="toast-content">
          {toast.type === "error" ? "⚠️" : "✅"} {toast.message}
        </div>
      </div>
    </div>
  );
}

export default App;




/* ============================================================
   UserManagement Component — RBAC Administration
   ============================================================ */
function UserManagement({ currentUser }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUserData, setNewUserData] = useState({ fullName: "", username: "", email: "", mobile: "", password: "", role: "student" });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE_URL}/api/users`);
      setUsers(res.data || []);
      setError("");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to fetch users");
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await axios.post(`${API_BASE_URL}/api/users`, newUserData);
      setShowCreateModal(false);
      setNewUserData({ fullName: "", username: "", email: "", mobile: "", password: "", role: "student" });
      fetchUsers();
    } catch (err) {
      alert("Error: " + (err.response?.data?.error || err.message));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async (id, username) => {
    if (!window.confirm(`Are you sure you want to delete user '${username}'?`)) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/users/${id}`);
      fetchUsers();
    } catch (err) {
      alert("Error: " + (err.response?.data?.error || err.message));
    }
  };

  const handleRoleChange = async (id, newRole) => {
    if (!window.confirm(`Change role to ${newRole}?`)) return;
    try {
      await axios.patch(`${API_BASE_URL}/api/users/${id}/role`, { role: newRole });
      fetchUsers();
    } catch (err) {
      alert("Role update failed: " + (err.response?.data?.error || err.message));
    }
  };

  if (loading) return <div style={{ textAlign: "center", padding: "2rem" }}><span className="spinner"></span> Loading users...</div>;
  if (error) return <div className="login-error shake">⚠️ {error}</div>;

  return (
    <div className="glass-form module-form" style={{ padding: "2rem" }}>
       <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
         <h3 style={{ margin: 0, color: "var(--primary-color)" }}>System Users</h3>
         <button className="btn primary-btn small-btn" onClick={() => setShowCreateModal(true)}>+ Create New User</button>
       </div>

       <div className="table-wrapper">
         <table className="data-table">
           <thead>
             <tr>
               <th>Name</th>
               <th>Username</th>
               <th>Role</th>
               <th>Email</th>
               <th>Actions</th>
             </tr>
           </thead>
           <tbody>
             {users.map(u => (
               <tr key={u._id}>
                 <td>{u.fullName || "-"}</td>
                 <td>{u.username}</td>
                 <td>
                   {currentUser.role === "super_admin" && u.role !== "super_admin" ? (
                     <select 
                        value={u.role} 
                        onChange={(e) => handleRoleChange(u._id, e.target.value)}
                        style={{ padding: "0.2rem", borderRadius: "4px" }}
                     >
                        <option value="admin">Admin</option>
                        <option value="faculty">Faculty</option>
                        <option value="student">Student</option>
                     </select>
                   ) : (
                     <span className={`role-badge ${u.role}`}>{u.role}</span>
                   )}
                 </td>
                 <td>{u.email}</td>
                 <td className="action-cell">
                   {u.role !== "super_admin" && (
                      <button className="btn small-btn delete-btn" onClick={() => handleDeleteUser(u._id, u.username)}>Delete</button>
                   )}
                 </td>
               </tr>
             ))}
           </tbody>
         </table>
       </div>

       {showCreateModal && (
         <div className="modal-overlay animate-fade-in" onClick={() => setShowCreateModal(false)}>
           <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: "500px" }}>
             <h3 style={{ marginBottom: "1.5rem" }}>Create New User</h3>
             <form onSubmit={handleCreateUser} className="input-grid" style={{ gap: "15px" }}>
               <div className="input-field" style={{ gridColumn: "1 / -1" }}>
                 <label>Full Name</label>
                 <input required value={newUserData.fullName} onChange={e => setNewUserData({...newUserData, fullName: e.target.value})} className="modal-input" />
               </div>
               <div className="input-field">
                 <label>Username</label>
                 <input required value={newUserData.username} onChange={e => setNewUserData({...newUserData, username: e.target.value})} className="modal-input" />
               </div>
               <div className="input-field">
                 <label>Email</label>
                 <input type="email" required value={newUserData.email} onChange={e => setNewUserData({...newUserData, email: e.target.value})} className="modal-input" />
               </div>
               <div className="input-field">
                 <label>Password</label>
                 <input type="password" required value={newUserData.password} onChange={e => setNewUserData({...newUserData, password: e.target.value})} className="modal-input" />
               </div>
               <div className="input-field">
                 <label>Phone</label>
                 <input required value={newUserData.mobile} onChange={e => setNewUserData({...newUserData, mobile: e.target.value})} className="modal-input" />
               </div>
               <div className="input-field" style={{ gridColumn: "1 / -1" }}>
                 <label>Role</label>
                 <select required className="modal-input" value={newUserData.role} onChange={e => setNewUserData({...newUserData, role: e.target.value})}>
                   {currentUser.role === "super_admin" && <option value="admin">Admin</option>}
                   <option value="faculty">Faculty</option>
                   <option value="student">Student</option>
                 </select>
               </div>
               
               <div className="modal-actions" style={{ gridColumn: "1 / -1", marginTop: "1rem" }}>
                 <button type="button" className="btn small-btn cancel-btn" onClick={() => setShowCreateModal(false)}>Cancel</button>
                 <button type="submit" className="btn primary-btn small-btn" disabled={submitting}>
                   {submitting ? "Creating..." : "Create User"}
                 </button>
               </div>
             </form>
           </div>
         </div>
       )}
    </div>
  );
}


/* ============================================================
   AuthPage — Tabbed Login + Signup Component
   ============================================================ */
function LoginPage({ onLoginSuccess }) {
  const [activeTab, setActiveTab] = useState("login"); // "login" | "signup"
  const [prevTab, setPrevTab]     = useState(null);

  const switchTab = (tab) => {
    if (tab === activeTab) return;
    setPrevTab(activeTab);
    setActiveTab(tab);
  };

  // Slide direction class
  const slideClass = prevTab === null ? "" : activeTab === "signup" ? "tab-slide-in" : "tab-slide-in-rev";

  return (
    <div className="login-page">
      <div className={`login-card ${activeTab === "signup" ? "signup-mode" : ""}`}>
        {/* Brand */}
        <div className="login-logo">
          <span className="login-logo-icon">📊</span>
          <h1>Academic Data Portal</h1>
          <p>University Data Management System</p>
        </div>

        {/* Tabs */}
        <div className="auth-tabs">
          <button className={`auth-tab ${activeTab === "login"  ? "active" : ""}`} onClick={() => switchTab("login")}>🔐 Login</button>
          <button className={`auth-tab ${activeTab === "signup" ? "active" : ""}`} onClick={() => switchTab("signup")}>✨ Sign Up</button>
        </div>

        {/* Panel */}
        <div key={activeTab} className={slideClass}>
          {activeTab === "login"
            ? <LoginForm  onSuccess={onLoginSuccess} onSwitchToSignup={() => switchTab("signup")} />
            : <SignupForm onSuccess={onLoginSuccess} onSwitchToLogin={() => switchTab("login")} />
          }
        </div>
      </div>
    </div>
  );
}

/* ── Login Form ─────────────────────────────────────────────── */
function LoginForm({ onSuccess, onSwitchToSignup }) {
  const [username,     setUsername]     = useState("");
  const [password,     setPassword]     = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading,    setIsLoading]    = useState(false);
  const [error,        setError]        = useState("");
  const [shakeKey,     setShakeKey]     = useState(0);

  const triggerShake = () => setShakeKey(k => k + 1);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!username.trim() || !password.trim()) {
      setError("Please enter username and password");
      triggerShake();
      return;
    }
    setIsLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/auth/login`, { username: username.trim(), password });
      const { token, role, username: uname, displayName } = res.data;
      localStorage.setItem("authToken", token);
      const user = { role, username: uname, displayName };
      localStorage.setItem("authUser", JSON.stringify(user));
      onSuccess(user);
    } catch (err) {
      setError(err.response?.data?.error || "Login failed. Please try again.");
      triggerShake();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form className="login-form" onSubmit={handleSubmit} noValidate>
      {error && <div key={shakeKey} className="login-error shake">⚠️ {error}</div>}

      <div className="login-field">
        <label htmlFor="l-username">Username</label>
        <div className="login-input-wrap">
          <input id="l-username" type="text" placeholder="Enter your username"
            value={username} onChange={e => setUsername(e.target.value)}
            autoComplete="username" autoFocus disabled={isLoading} />
        </div>
      </div>

      <div className="login-field">
        <label htmlFor="l-password">Password</label>
        <div className="login-input-wrap">
          <input id="l-password" type={showPassword ? "text" : "password"}
            placeholder="Enter your password"
            value={password} onChange={e => setPassword(e.target.value)}
            autoComplete="current-password" disabled={isLoading} />
          <button type="button" className="login-eye-btn" tabIndex={-1}
            onClick={() => setShowPassword(v => !v)}
            title={showPassword ? "Hide password" : "Show password"}>
            {showPassword ? "🙈" : "👁️"}
          </button>
        </div>
      </div>

      <button type="submit" className="login-btn" disabled={isLoading} style={{ marginTop: "1rem" }}>
        {isLoading ? <><span className="login-spinner"></span> Signing in...</> : "Sign In →"}
      </button>

      <div className="login-hint" style={{ marginTop: "1.5rem" }}>
        <p>
          Need an account?&nbsp;
          <button type="button" className="login-cred-chip" onClick={onSwitchToSignup}>
            Register Here
          </button>
        </p>
      </div>
    </form>
  );
}

/* ── Signup Form ─────────────────────────────────────────────── */
/* NOTE: All fields are spelled out directly in JSX (no inner component
   helper). Defining a component inside render() causes React to unmount +
   remount it on every state change, which loses focus after every keystroke.
   By inlining each field the reconciler keeps the same DOM node → zero lag. */
function SignupForm({ onSuccess, onSwitchToLogin }) {
  // Individual state for each field keeps updates surgical and avoids stale-closure bugs
  const [fullName,         setFullName]         = useState("");
  const [username,         setUsername]         = useState("");
  const [email,            setEmail]            = useState("");
  const [mobile,           setMobile]           = useState("");
  const [dateOfBirth,      setDateOfBirth]      = useState("");
  const [enrollmentNumber, setEnrollmentNumber] = useState("");
  const [password,         setPassword]         = useState("");
  const [role,             setRole]             = useState("");
  const [showPassword,     setShowPassword]     = useState(false);

  const [isLoading,   setIsLoading]   = useState(false);
  const [globalError, setGlobalError] = useState("");
  const [successMsg,  setSuccessMsg]  = useState("");
  const [shakeKey,    setShakeKey]    = useState(0);

  // touched + errors per field
  const [touched,     setTouched]     = useState({});
  const [fieldErrors, setFieldErrors] = useState({});

  const triggerShake = () => setShakeKey(k => k + 1);

  // Pure validator — takes current role explicitly so it never reads stale state
  const validate = useCallback((name, value, currentRole) => {
    switch (name) {
      case "fullName":
        return value.trim().length < 2 ? "At least 2 characters required" : "";
      case "username":
        if (!value.trim()) return "Username is required";
        if (!/^[a-zA-Z0-9_]{3,30}$/.test(value.trim()))
          return "3–30 chars: letters, numbers or underscore only";
        return "";
      case "email":
        return !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(value.trim())
          ? "Please enter a valid email address" : "";
      case "mobile":
        return !/^\d{10}$/.test(value.replace(/\s/g, ""))
          ? "Must be exactly 10 digits" : "";
      case "dateOfBirth":
        return !value ? "Date of birth is required" : "";
      case "enrollmentNumber":
        return currentRole === "student" && !value.trim()
          ? "Required for students" : "";
      case "password":
        if (!value) return "Password is required";
        return "";
      case "role":
        return !value ? "Please select a role" : "";
      default: return "";
    }
  }, []);

  // Generic change handler — fires real-time validation if field was previously touched
  const onChange = useCallback((name, value, setter, currentRole) => {
    setter(value);
    setTouched(prev => {
      if (!prev[name]) return prev;           // not touched yet → skip validation
      const err = validate(name, value, currentRole);
      setFieldErrors(fe => ({ ...fe, [name]: err }));
      return prev;
    });
  }, [validate]);

  const onBlur = useCallback((name, value, currentRole) => {
    setTouched(prev => ({ ...prev, [name]: true }));
    setFieldErrors(fe => ({ ...fe, [name]: validate(name, value, currentRole) }));
  }, [validate]);



  const handleSubmit = async (e) => {
    e.preventDefault();
    setGlobalError(""); setSuccessMsg("");

    // Validate all fields at once
    const snapshot = { fullName, username, email, mobile, dateOfBirth, enrollmentNumber, password, role };
    const allTouched = Object.fromEntries(Object.keys(snapshot).map(k => [k, true]));
    const errors     = Object.fromEntries(Object.keys(snapshot).map(k => [k, validate(k, snapshot[k], role)]));
    setTouched(allTouched);
    setFieldErrors(errors);
    const hasEmpty = Object.entries(snapshot).some(([k, v]) => k !== 'enrollmentNumber' && !String(v).trim());
    if (hasEmpty || (role === 'student' && !String(snapshot.enrollmentNumber).trim())) {
      setGlobalError("All fields are required");
      triggerShake();
      return;
    }

    if (Object.values(errors).some(Boolean)) {
      setGlobalError("Please fix the highlighted errors before submitting.");
      triggerShake();
      return;
    }

    setIsLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/auth/signup`, snapshot);
      const { token, role: r, username: uname, displayName } = res.data;
      setSuccessMsg("🎉 Account created! Logging you in...");
      localStorage.setItem("authToken", token);
      const user = { role: r, username: uname, displayName };
      localStorage.setItem("authUser", JSON.stringify(user));
      setTimeout(() => onSuccess(user), 1200);
    } catch (err) {
      const data = err.response?.data;
      const msg  = data?.message || data?.error || "Signup failed. Please try again.";
      if (data?.field) {
        setFieldErrors(fe => ({ ...fe, [data.field]: msg }));
        setTouched(t  => ({ ...t,  [data.field]: true }));
      }
      setGlobalError(msg);
      triggerShake();
    } finally {
      setIsLoading(false);
    }
  };

  // Shorthand for field error display
  const FErr = ({ name }) =>
    touched[name] && fieldErrors[name]
      ? <span className="field-error">⚠ {fieldErrors[name]}</span>
      : null;

  const errClass = (name) =>
    touched[name] && fieldErrors[name] ? "input-err" : "";

  return (
    <div>
      {globalError && !successMsg && (
        <div key={shakeKey} className="login-error shake">⚠️ {globalError}</div>
      )}
      {successMsg && <div className="login-success">{successMsg}</div>}

      <form className="login-form" onSubmit={handleSubmit} noValidate>
        {/* ── Single-page grid of all fields ── */}
        <div className="signup-grid">

          {/* Full Name — spans both columns */}
          <div className="login-field full-width">
            <label htmlFor="su-fullName">Full Name</label>
            <div className="login-input-wrap">
              <input
                id="su-fullName"
                type="text"
                placeholder="Your full name"
                value={fullName}
                onChange={e => onChange("fullName", e.target.value, setFullName, role)}
                onBlur={() => onBlur("fullName", fullName, role)}
                className={errClass("fullName")}
                autoFocus
                disabled={isLoading}
              />
            </div>
            <FErr name="fullName" />
          </div>

          {/* Username */}
          <div className="login-field">
            <label htmlFor="su-username">Username</label>
            <div className="login-input-wrap">
              <input
                id="su-username"
                type="text"
                placeholder="e.g. john_doe"
                value={username}
                onChange={e => onChange("username", e.target.value, setUsername, role)}
                onBlur={() => onBlur("username", username, role)}
                className={errClass("username")}
                autoComplete="username"
                disabled={isLoading}
              />
            </div>
            <FErr name="username" />
          </div>

          {/* Email */}
          <div className="login-field">
            <label htmlFor="su-email">Email ID</label>
            <div className="login-input-wrap">
              <input
                id="su-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={e => onChange("email", e.target.value, setEmail, role)}
                onBlur={() => onBlur("email", email, role)}
                className={errClass("email")}
                autoComplete="email"
                disabled={isLoading}
              />
            </div>
            <FErr name="email" />
          </div>

          {/* Mobile */}
          <div className="login-field">
            <label htmlFor="su-mobile">Mobile Number</label>
            <div className="login-input-wrap">
              <input
                id="su-mobile"
                type="tel"
                placeholder="10-digit number"
                value={mobile}
                onChange={e => onChange("mobile", e.target.value, setMobile, role)}
                onBlur={() => onBlur("mobile", mobile, role)}
                className={errClass("mobile")}
                maxLength={10}
                disabled={isLoading}
              />
            </div>
            <FErr name="mobile" />
          </div>

          {/* Date of Birth */}
          <div className="login-field">
            <label htmlFor="su-dob">Date of Birth</label>
            <div className="login-input-wrap">
              <input
                id="su-dob"
                type="date"
                value={dateOfBirth}
                onChange={e => onChange("dateOfBirth", e.target.value, setDateOfBirth, role)}
                onBlur={() => onBlur("dateOfBirth", dateOfBirth, role)}
                className={errClass("dateOfBirth")}
                disabled={isLoading}
              />
            </div>
            <FErr name="dateOfBirth" />
          </div>

          {/* Enrollment Number */}
          <div className="login-field">
            <label htmlFor="su-enroll">
              Enrollment No.&nbsp;
              <span style={{ fontWeight: 400, opacity: 0.6 }}>{role !== "student" ? "(optional)" : ""}</span>
            </label>
            <div className="login-input-wrap">
              <input
                id="su-enroll"
                type="text"
                placeholder="Unique enrollment number"
                value={enrollmentNumber}
                onChange={e => onChange("enrollmentNumber", e.target.value, setEnrollmentNumber, role)}
                onBlur={() => onBlur("enrollmentNumber", enrollmentNumber, role)}
                className={errClass("enrollmentNumber")}
                disabled={isLoading}
              />
            </div>
            <FErr name="enrollmentNumber" />
          </div>

          {/* Password — full width */}
          <div className="login-field full-width">
            <label htmlFor="su-password">Password</label>
            <div className="login-input-wrap">
              <input
                id="su-password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter a password"
                value={password}
                onChange={e => onChange("password", e.target.value, setPassword, role)}
                onBlur={() => onBlur("password", password, role)}
                className={errClass("password")}
                autoComplete="new-password"
                disabled={isLoading}
              />
              <button
                type="button"
                className="login-eye-btn"
                tabIndex={-1}
                onClick={() => setShowPassword(v => !v)}
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? "🙈" : "👁️"}
              </button>
            </div>
            <FErr name="password" />
          </div>

          {/* Role selector — full width */}
          <div className="login-field full-width">
            <label>Select Your Role</label>
            <div className="role-selector">
              {[
                { val: "admin",   icon: "🛡️", label: "Admin"   },
                { val: "faculty", icon: "👩‍🏫", label: "Faculty" },
                { val: "student", icon: "🎓", label: "Student"  },
              ].map(r => (
                <button
                  key={r.val}
                  type="button"
                  className={`role-option${role === r.val ? ` selected-${r.val}` : ""}`}
                  onClick={() => {
                    setRole(r.val);
                    setTouched(t => ({ ...t, role: true }));
                    setFieldErrors(fe => ({ ...fe, role: "" }));
                  }}
                  disabled={isLoading}
                >
                  {r.icon} {r.label}
                </button>
              ))}
            </div>
            <FErr name="role" />
          </div>

        </div>{/* end signup-grid */}

        {/* Submit */}
        <button
          type="submit"
          className="login-btn"
          disabled={isLoading}
          style={{ marginTop: "1.5rem" }}
        >
          {isLoading
            ? <><span className="login-spinner" /> Creating Account…</>
            : "Register →"}
        </button>

        <div className="login-hint" style={{ marginTop: "1rem" }}>
          <p>
            Already have an account?&nbsp;
            <button
              type="button"
              className="login-cred-chip"
              onClick={onSwitchToLogin}
            >
              Sign In
            </button>
          </p>
        </div>
      </form>
    </div>
  );
}
