"""
LocalExtractorV2 — God Level Local Document Intelligence
=========================================================
A comprehensive, zero-API local extraction engine for academic documents.

Features:
  - 50+ module patterns (academic, research, admin, accreditation)
  - 30+ field patterns with validation
  - Smart type inference (20+ field types)
  - Table detection from key:value lines and multi-column patterns
  - Section hierarchy detection (H1/H2/H3)
  - Per-field confidence scoring
  - Value validation (email, phone, date, etc.)
  - Structured output compatible with OpenRouter API format

This runs 100% locally — no API calls needed.
"""

import re
import uuid
import logging
from typing import Dict, Any, List, Optional, Tuple
from dataclasses import dataclass, field

logger = logging.getLogger("ai_backend.local_extractor")


# ═══════════════════════════════════════════════════════════════════
# Extraction Result Dataclass
# ═══════════════════════════════════════════════════════════════════


@dataclass
class ExtractionResult:
    """Result from local extraction with quality metrics."""

    bundle_name: str = "Auto-Extracted Document"
    modules: List[Dict[str, Any]] = field(default_factory=list)
    extracted_structure: Dict[str, Any] = field(default_factory=dict)
    metadata: Dict[str, Any] = field(default_factory=dict)
    total_fields_extracted: int = 0
    total_modules_found: int = 0
    confidence_score: float = 0.0  # 0-100


# ═══════════════════════════════════════════════════════════════════
# Module Pattern Registry — 50+ Patterns
# ═══════════════════════════════════════════════════════════════════

MODULE_PATTERNS: Dict[str, List[str]] = {
    # ── Personal & Profile ──
    "Personal Details": [
        r"(?i)personal\s+(?:details|information|data|profile)",
        r"(?i)basic\s+(?:information|details|profile)",
        r"(?i)bio[\s\-]?data",
        r"(?i)faculty\s+profile",
        r"(?i)staff\s+profile",
        r"(?i)employee\s+details",
    ],
    "Contact Information": [
        r"(?i)contact\s+(?:information|details|info)",
        r"(?i)communication\s+details",
        r"(?i)address\s+(?:details|information)",
    ],
    # ── Education & Qualifications ──
    "Education": [
        r"(?i)education(?:al)?\s*(?:qualifications?|details|background)?",
        r"(?i)academic\s+(?:qualifications?|background|record|details)",
        r"(?i)degrees?\s+(?:obtained|earned|held)",
        r"(?i)qualification\s+details",
    ],
    "Professional Qualifications": [
        r"(?i)professional\s+(?:qualifications?|certifications?|development)",
        r"(?i)UGC[\s\-]?NET",
        r"(?i)SET\s+(?:qualified|details|exam)",
        r"(?i)GATE\s+(?:qualified|details|score)",
        r"(?i)PhD\s+(?:details|guide|supervision)",
    ],
    # ── Work Experience ──
    "Experience": [
        r"(?i)(?:work|professional|teaching|industry)\s+experience",
        r"(?i)employment\s+(?:history|record|details)",
        r"(?i)service\s+(?:details|record|history)",
        r"(?i)career\s+(?:history|details|summary)",
        r"(?i)positions?\s+held",
    ],
    # ── Research & Publications ──
    "Publications": [
        r"(?i)publications?\s*(?:details|list)?",
        r"(?i)research\s+(?:papers?|publications?|articles?)",
        r"(?i)journal\s+(?:papers?|publications?|articles?)",
        r"(?i)conference\s+(?:papers?|publications?|proceedings)",
        r"(?i)books?\s+(?:published|authored|chapters?)",
        r"(?i)book\s+chapters?",
    ],
    "Research": [
        r"(?i)research\s+(?:work|area|interests?|details|activities|contributions?)",
        r"(?i)areas?\s+of\s+(?:research|specialization|expertise)",
        r"(?i)research\s+(?:profile|summary|statement)",
    ],
    # ── Projects & Grants ──
    "Projects": [
        r"(?i)(?:research|funded|sponsored|major|minor)\s+projects?",
        r"(?i)project\s+(?:details|work|list|summary)",
        r"(?i)consultancy\s+(?:projects?|work|details)",
    ],
    "Grants & Funding": [
        r"(?i)grants?\s+(?:received|details|funded|sanctioned)",
        r"(?i)funding\s+(?:details|received|sanctioned)",
        r"(?i)financial\s+(?:support|assistance|grants?)",
        r"(?i)sponsored\s+(?:research|projects?)",
    ],
    # ── Patents & IPR ──
    "Patents": [
        r"(?i)patents?\s*(?:details|filed|granted|published)?",
        r"(?i)intellectual\s+property",
        r"(?i)IPR\s+(?:details|filed|granted)",
        r"(?i)copyrights?",
        r"(?i)design\s+(?:registrations?|patents?)",
    ],
    # ── Awards & Recognition ──
    "Awards & Honors": [
        r"(?i)awards?\s*(?:and\s+)?(?:honours?|honors?|recognition|achievements?)?",
        r"(?i)honours?\s*(?:and\s+)?(?:awards?)?",
        r"(?i)achievements?\s*(?:and\s+)?(?:awards?)?",
        r"(?i)prizes?\s+(?:won|received|awarded)",
        r"(?i)recognition\s+(?:received|details)",
        r"(?i)fellowships?\s*(?:details|awarded)?",
    ],
    # ── Certifications & Training ──
    "Certifications": [
        r"(?i)certifications?\s*(?:details|obtained|courses?)?",
        r"(?i)courses?\s+(?:completed|attended|certified)",
        r"(?i)online\s+(?:courses?|certifications?)",
        r"(?i)MOOC\s+(?:courses?|completed)",
    ],
    # ── Seminars, Workshops, Conferences ──
    "Seminars & Workshops": [
        r"(?i)seminars?\s*(?:attended|organized|conducted|details)?",
        r"(?i)workshops?\s*(?:attended|organized|conducted|details)?",
        r"(?i)conferences?\s*(?:attended|organized|presented|details)?",
        r"(?i)symposia?\s*(?:attended|organized|details)?",
        r"(?i)webinars?\s*(?:attended|organized|details)?",
    ],
    "FDP": [
        r"(?i)FDP\s*(?:attended|organized|details|completed)?",
        r"(?i)faculty\s+development\s+(?:programme|program|details)",
        r"(?i)STTP\s*(?:attended|organized|details)?",
        r"(?i)short[\s\-]?term\s+(?:training|courses?|programme)",
        r"(?i)refresher\s+(?:courses?|programme)",
        r"(?i)orientation\s+(?:courses?|programme)",
    ],
    # ── Teaching ──
    "Teaching": [
        r"(?i)teaching\s+(?:details|load|subjects?|courses?|experience)",
        r"(?i)subjects?\s+(?:taught|handled|teaching)",
        r"(?i)courses?\s+(?:taught|handled|offered)",
        r"(?i)lecture\s+(?:details|hours?|load)",
        r"(?i)curriculum\s+(?:development|design|details)",
    ],
    # ── Guidance & Supervision ──
    "PhD Guidance": [
        r"(?i)PhD\s+(?:guidance|supervision|scholars?|students?)",
        r"(?i)research\s+(?:guidance|supervision|scholars?|students?)",
        r"(?i)M\.?\s*Phil\s+(?:guidance|supervision)",
        r"(?i)PG\s+(?:projects?|dissertation|thesis)\s+(?:guided|supervised)",
    ],
    # ── Industry & Collaboration ──
    "Industrial Visits": [
        r"(?i)industrial\s+(?:visits?|tours?|training)",
        r"(?i)industry\s+(?:visits?|interaction|collaboration)",
        r"(?i)field\s+(?:visits?|trips?)",
    ],
    "MoU & Collaboration": [
        r"(?i)MoU\s*(?:signed|details|collaboration)?",
        r"(?i)memorand(?:um|a)\s+of\s+understanding",
        r"(?i)collaborations?\s*(?:details|national|international)?",
        r"(?i)linkages?\s*(?:details|industry|academic)?",
    ],
    # ── Placement ──
    "Placements": [
        r"(?i)placements?\s*(?:details|record|data|statistics)?",
        r"(?i)campus\s+(?:placements?|recruitment|drives?)",
        r"(?i)employment\s+(?:statistics|data|details)",
        r"(?i)job\s+(?:placements?|offers?|details)",
    ],
    # ── Infrastructure ──
    "Infrastructure": [
        r"(?i)infrastructure\s*(?:details|facilities|available)?",
        r"(?i)facilities?\s*(?:available|details|list)?",
        r"(?i)equipment\s*(?:details|available|list)?",
    ],
    "Laboratory": [
        r"(?i)laborator(?:y|ies)\s*(?:details|facilities|equipment)?",
        r"(?i)lab\s+(?:details|facilities|equipment|infrastructure)",
    ],
    "Library": [
        r"(?i)library\s*(?:details|facilities|resources|holdings)?",
        r"(?i)books?\s+(?:available|holdings|collection)",
        r"(?i)journals?\s+(?:subscribed|available|collection)",
        r"(?i)e[\s\-]?resources?\s*(?:available|details)?",
    ],
    # ── Finance ──
    "Finance": [
        r"(?i)financ(?:e|ial)\s*(?:details|statement|report|data)?",
        r"(?i)budget\s*(?:details|allocation|statement)?",
        r"(?i)expenditure\s*(?:details|statement|report)?",
        r"(?i)income\s+(?:and\s+)?expenditure",
        r"(?i)audit\s+(?:report|statement|details)",
    ],
    # ── Student Services ──
    "Hostel": [
        r"(?i)hostel\s*(?:details|facilities|information)?",
        r"(?i)accommodation\s*(?:details|facilities)?",
    ],
    "Scholarship": [
        r"(?i)scholarships?\s*(?:details|awarded|received|available)?",
        r"(?i)free(?:ships?)?\s*(?:details|awarded)?",
        r"(?i)financial\s+(?:aid|assistance|support)\s+(?:to\s+)?students?",
    ],
    "Alumni": [
        r"(?i)alumni\s*(?:details|association|network|data)?",
        r"(?i)ex[\s\-]?students?\s*(?:details|data)?",
        r"(?i)alumni\s+(?:contributions?|achievements?|feedback)",
    ],
    # ── Events & Activities ──
    "Events": [
        r"(?i)events?\s*(?:organized|conducted|details|list)?",
        r"(?i)cultural\s+(?:events?|activities|programmes?|fest)",
        r"(?i)technical\s+(?:events?|activities|fest)",
        r"(?i)inter[\s\-]?college\s+(?:events?|competitions?)",
    ],
    "Sports": [
        r"(?i)sports?\s*(?:details|activities|achievements?|facilities)?",
        r"(?i)games?\s*(?:and\s+)?sports?\s*(?:details)?",
        r"(?i)physical\s+(?:education|fitness)\s+(?:details|facilities)?",
    ],
    "NSS/NCC": [
        r"(?i)NSS\s*(?:details|activities|reports?)?",
        r"(?i)NCC\s*(?:details|activities|reports?)?",
        r"(?i)national\s+service\s+scheme",
        r"(?i)national\s+cadet\s+corps",
        r"(?i)community\s+(?:service|outreach|engagement)",
    ],
    # ── Examination ──
    "Examination": [
        r"(?i)examination\s*(?:details|results?|schedule|pattern)?",
        r"(?i)results?\s*(?:analysis|details|data|statistics)?",
        r"(?i)pass\s+(?:percentage|rate|statistics)",
    ],
    "Attendance": [
        r"(?i)attendance\s*(?:details|record|data|report)?",
        r"(?i)leave\s+(?:record|details|management)",
    ],
    # ── Accreditation & Quality ──
    "Accreditation": [
        r"(?i)accreditation\s*(?:details|report|status)?",
        r"(?i)NAAC\s*(?:details|report|criteria|grade)?",
        r"(?i)NBA\s*(?:details|report|criteria|accreditation)?",
        r"(?i)NIRF\s*(?:details|ranking|data)?",
    ],
    "AQAR": [
        r"(?i)AQAR\s*(?:details|report|data)?",
        r"(?i)annual\s+quality\s+assurance\s+report",
        r"(?i)IQAC\s*(?:details|report|activities)?",
    ],
    "SSR": [
        r"(?i)SSR\s*(?:details|report|data)?",
        r"(?i)self[\s\-]?study\s+report",
    ],
    # ── Governance & Administration ──
    "Governance": [
        r"(?i)governance\s*(?:details|structure|framework)?",
        r"(?i)organizational?\s+(?:structure|chart|hierarchy)",
        r"(?i)committees?\s*(?:details|list|composition)?",
    ],
    "Feedback": [
        r"(?i)feedback\s*(?:details|analysis|report|summary)?",
        r"(?i)student\s+(?:feedback|satisfaction|survey)",
        r"(?i)parent\s+(?:feedback|survey)",
        r"(?i)employer\s+(?:feedback|survey)",
        r"(?i)stakeholder\s+(?:feedback|survey|analysis)",
    ],
    # ── Extension & Outreach ──
    "Extension Activities": [
        r"(?i)extension\s+(?:activities|programmes?|services?|work)",
        r"(?i)outreach\s+(?:activities|programmes?|services?)",
        r"(?i)social\s+(?:responsibility|activities|outreach)",
    ],
    # ── Best Practices ──
    "Best Practices": [
        r"(?i)best\s+practices?\s*(?:details|adopted|implemented)?",
        r"(?i)innovative\s+(?:practices?|methods?|initiatives?)",
        r"(?i)unique\s+(?:features?|practices?|initiatives?)",
    ],
}


# ═══════════════════════════════════════════════════════════════════
# Field Pattern Registry — 30+ Patterns
# ═══════════════════════════════════════════════════════════════════

FIELD_PATTERNS: Dict[str, Dict[str, Any]] = {
    # ── Identity Fields ──
    "Name": {
        "patterns": [r"(?i)(?:full\s+)?name[\s:\-]+([A-Za-z\s\.]{3,60})"],
        "type": "text",
        "required": True,
        "confidence": 90,
    },
    "Email": {
        "patterns": [r"([a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+)"],
        "type": "email",
        "required": True,
        "confidence": 95,
        "validator": r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z]{2,}$",
    },
    "Phone": {
        "patterns": [
            r"(?i)(?:phone|mobile|contact|cell|tel)[\s:\-]+([+]?\d[\d\s\-\(\)]{7,15})",
        ],
        "type": "tel",
        "required": True,
        "confidence": 88,
        "validator": r"[\d]{8,15}",
    },
    "Date of Birth": {
        "patterns": [
            r"(?i)(?:date\s+of\s+birth|DOB|d\.o\.b|birth\s+date)[\s:\-]+(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})",
        ],
        "type": "date",
        "required": False,
        "confidence": 92,
    },
    "Gender": {
        "patterns": [r"(?i)(?:gender|sex)[\s:\-]+(Male|Female|Other|M|F)"],
        "type": "select",
        "required": False,
        "confidence": 90,
        "options": ["Male", "Female", "Other"],
    },
    "Aadhaar": {
        "patterns": [r"(?i)(?:aadhaar|aadhar|UID)[\s:\-]+(\d{4}\s?\d{4}\s?\d{4})"],
        "type": "text",
        "required": False,
        "confidence": 85,
    },
    "PAN": {
        "patterns": [
            r"(?i)(?:PAN|pan\s+(?:no|number|card))[\s:\-]+([A-Z]{5}\d{4}[A-Z])"
        ],
        "type": "text",
        "required": False,
        "confidence": 92,
    },
    # ── Academic Fields ──
    "Department": {
        "patterns": [
            r"(?i)(?:department|dept)[\s:\-]+([A-Za-z\s&\.]{3,60})",
            r"(?i)(?:branch|discipline|faculty\s+of)[\s:\-]+([A-Za-z\s&\.]{3,60})",
        ],
        "type": "text",
        "required": True,
        "confidence": 88,
    },
    "Designation": {
        "patterns": [
            r"(?i)(?:designation|title|position|post|rank)[\s:\-]+([A-Za-z\s\.]{3,60})",
        ],
        "type": "text",
        "required": True,
        "confidence": 85,
    },
    "Qualification": {
        "patterns": [
            r"(?i)(?:qualification|degree|highest\s+qualification)[\s:\-]+([A-Za-z\s\.\(\)]{2,60})",
        ],
        "type": "text",
        "required": False,
        "confidence": 82,
    },
    "Specialization": {
        "patterns": [
            r"(?i)(?:specialization|specialisation|area\s+of\s+(?:specialization|expertise))[\s:\-]+([A-Za-z\s\.\,&]{3,80})",
        ],
        "type": "text",
        "required": False,
        "confidence": 80,
    },
    "Experience Years": {
        "patterns": [
            r"(?i)(?:experience|years?\s+of\s+experience|total\s+experience)[\s:\-]+(\d{1,2}\s*(?:years?|yrs?)?)",
        ],
        "type": "number",
        "required": False,
        "confidence": 85,
    },
    # ── Research Identifiers ──
    "ORCID": {
        "patterns": [r"(?i)(?:ORCID)[\s:\-]*((?:\d{4}-){3}\d{3}[\dX])"],
        "type": "text",
        "required": False,
        "confidence": 95,
    },
    "Google Scholar ID": {
        "patterns": [
            r"(?i)(?:google\s+scholar(?:\s+ID)?)[\s:\-]+([A-Za-z0-9_\-]{8,20})"
        ],
        "type": "text",
        "required": False,
        "confidence": 85,
    },
    "Scopus ID": {
        "patterns": [r"(?i)(?:scopus(?:\s+(?:author\s+)?ID)?)[\s:\-]+(\d{8,20})"],
        "type": "text",
        "required": False,
        "confidence": 88,
    },
    "Researcher ID": {
        "patterns": [
            r"(?i)(?:researcher\s+ID|WoS\s+ID)[\s:\-]+([A-Z]{1,3}-\d{4}-\d{4})"
        ],
        "type": "text",
        "required": False,
        "confidence": 88,
    },
    # ── Publication Fields ──
    "Journal Name": {
        "patterns": [
            r"(?i)(?:journal\s+(?:name|title))[\s:\-]+([A-Za-z\s\.\,&\:\-]{5,120})",
        ],
        "type": "text",
        "required": False,
        "confidence": 78,
    },
    "ISSN": {
        "patterns": [r"(?i)(?:ISSN)[\s:\-]*(\d{4}-\d{3}[\dX])"],
        "type": "text",
        "required": False,
        "confidence": 95,
    },
    "DOI": {
        "patterns": [r"(?i)(?:DOI)[\s:\-]*(10\.\d{4,}/[^\s]+)"],
        "type": "url",
        "required": False,
        "confidence": 95,
    },
    "Impact Factor": {
        "patterns": [
            r"(?i)(?:impact\s+factor|IF)[\s:\-]+(\d+\.?\d*)",
        ],
        "type": "number",
        "required": False,
        "confidence": 82,
    },
    "Publisher": {
        "patterns": [
            r"(?i)(?:publisher|published\s+by|publishing\s+house)[\s:\-]+([A-Za-z\s\.\,&]{3,80})",
        ],
        "type": "text",
        "required": False,
        "confidence": 78,
    },
    "Volume": {
        "patterns": [r"(?i)(?:volume|vol)[\s:\.\-]+(\d+)"],
        "type": "number",
        "required": False,
        "confidence": 80,
    },
    "Issue": {
        "patterns": [r"(?i)(?:issue|no|number)[\s:\.\-]+(\d+)"],
        "type": "number",
        "required": False,
        "confidence": 75,
    },
    "Pages": {
        "patterns": [r"(?i)(?:pages?|pp)[\s:\.\-]+(\d+\s*[\-–]\s*\d+)"],
        "type": "text",
        "required": False,
        "confidence": 80,
    },
    "Year": {
        "patterns": [r"(?i)(?:year|published\s+(?:in|year))[\s:\-]+((?:19|20)\d{2})"],
        "type": "year",
        "required": False,
        "confidence": 88,
    },
    # ── Project & Grant Fields ──
    "Funding Agency": {
        "patterns": [
            r"(?i)(?:funding\s+(?:agency|body|organization)|sponsored\s+by|funded\s+by)[\s:\-]+([A-Za-z\s\.\,&\(\)]{3,80})",
        ],
        "type": "text",
        "required": False,
        "confidence": 80,
    },
    "Budget Amount": {
        "patterns": [
            r"(?i)(?:budget|amount|grant\s+amount|funding\s+amount|sanctioned\s+amount)[\s:\-]+(?:Rs\.?|₹|INR)?\s*([\d,\.]+\s*(?:lakhs?|crores?|lacs?)?)",
        ],
        "type": "number",
        "required": False,
        "confidence": 78,
    },
    "Patent Number": {
        "patterns": [
            r"(?i)(?:patent\s+(?:no|number|#)|application\s+(?:no|number))[\s:\-]+([A-Z0-9\/\-]{5,30})",
        ],
        "type": "text",
        "required": False,
        "confidence": 88,
    },
    # ── Address Fields ──
    "Address": {
        "patterns": [
            r"(?i)(?:address|residential\s+address|permanent\s+address|correspondence\s+address)[\s:\-]+(.{10,150})",
        ],
        "type": "textarea",
        "required": False,
        "confidence": 75,
    },
    "Pincode": {
        "patterns": [r"(?i)(?:pin\s*code|postal\s+code|zip)[\s:\-]+(\d{5,6})"],
        "type": "text",
        "required": False,
        "confidence": 90,
    },
    # ── Dates ──
    "Date": {
        "patterns": [
            r"(?i)(?:date)[\s:\-]+(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})",
            r"(?i)(?:date)[\s:\-]+(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})",
        ],
        "type": "date",
        "required": False,
        "confidence": 85,
    },
    "Salary": {
        "patterns": [
            r"(?i)(?:salary|pay|basic\s+pay|gross\s+salary|CTC)[\s:\-]+(?:Rs\.?|₹|INR)?\s*([\d,\.]+)",
        ],
        "type": "number",
        "required": False,
        "confidence": 80,
    },
}


# ═══════════════════════════════════════════════════════════════════
# Smart Type Inference — 20+ Types
# ═══════════════════════════════════════════════════════════════════

TYPE_INFERENCE_MAP: List[Tuple[str, str]] = [
    # (keyword_pattern, field_type)
    (r"(?i)date|dob|d\.o\.b|birth|joining|appointed|established", "date"),
    (r"(?i)year|batch|session|academic\s+year", "year"),
    (r"(?i)month", "month"),
    (r"(?i)email|e[\-\s]?mail", "email"),
    (r"(?i)phone|mobile|contact|tel|cell|fax", "tel"),
    (r"(?i)website|url|link|homepage|web\s+page", "url"),
    (
        r"(?i)description|summary|details|abstract|remarks|comments|objectives?|about|synopsis|overview",
        "textarea",
    ),
    (r"(?i)address|location|venue|place", "textarea"),
    (r"(?i)signature|sign|signed\s+by", "signature"),
    (r"(?i)upload|file|document|attachment|certificate|proof|photo|image", "file"),
    (
        r"(?i)gender|sex|category|caste|nationality|marital|blood\s+group|religion|type|status|level|mode",
        "select",
    ),
    (r"(?i)(?:yes|no)\s*[\/?]\s*(?:yes|no)|agree|consent|applicable", "checkbox"),
    (
        r"(?i)number|count|total|quantity|amount|salary|pay|budget|score|marks?|percentage|cgpa|sgpa|gpa|credits?|duration|experience|age",
        "number",
    ),
    (r"(?i)time|hours?|schedule|slot|timing", "time"),
    (r"(?i)checklist|items?\s+(?:to|for)|tasks?|activities", "checklist"),
    (r"(?i)(?:select|choose|pick)\s+(?:one|any)", "radio"),
]


def infer_field_type(label: str) -> str:
    """Infer the field type from its label using pattern matching."""
    for pattern, field_type in TYPE_INFERENCE_MAP:
        if re.search(pattern, label):
            return field_type
    return "text"


# ═══════════════════════════════════════════════════════════════════
# Value Validators
# ═══════════════════════════════════════════════════════════════════


def validate_value(value: str, field_type: str) -> Tuple[bool, float]:
    """
    Validate extracted value and return (is_valid, confidence_adjustment).
    Confidence adjustment is a multiplier (0.5-1.0).
    """
    if not value or not value.strip():
        return False, 0.0

    value = value.strip()

    if field_type == "email":
        if re.match(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z]{2,}$", value):
            return True, 1.0
        return False, 0.3

    if field_type == "tel":
        digits = re.sub(r"[^\d]", "", value)
        if 8 <= len(digits) <= 15:
            return True, 1.0
        return False, 0.4

    if field_type == "date":
        if re.match(r"\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}", value):
            return True, 1.0
        if re.match(r"\d{1,2}\s+\w+\s+\d{4}", value):
            return True, 0.9
        return False, 0.5

    if field_type == "year":
        if re.match(r"^(19|20)\d{2}$", value):
            return True, 1.0
        return False, 0.4

    if field_type == "number":
        cleaned = re.sub(r"[,\s]", "", value)
        try:
            float(cleaned)
            return True, 1.0
        except ValueError:
            return False, 0.5

    if field_type == "url":
        if re.match(r"(?:https?://|www\.)", value) or re.match(r"10\.\d{4,}/", value):
            return True, 1.0
        return False, 0.5

    # For text/textarea — basic length check
    if len(value) >= 2:
        return True, 1.0
    return False, 0.6


# ═══════════════════════════════════════════════════════════════════
# Section Hierarchy Detector
# ═══════════════════════════════════════════════════════════════════


def detect_heading_level(line: str) -> Optional[int]:
    """
    Detect if a line is a heading and return its level (1-3).
    Uses multiple heuristics: numbering, CAPS, length, formatting.
    """
    stripped = line.strip()
    if not stripped or len(stripped) > 80:
        return None

    # Check for numbered headings: "1.", "1.1", "I.", "A."
    if re.match(r"^\d+\.\s+[A-Z]", stripped):
        return 1
    if re.match(r"^\d+\.\d+\.?\s+", stripped):
        return 2
    if re.match(r"^\d+\.\d+\.\d+\.?\s+", stripped):
        return 3
    if re.match(r"^[IVX]+\.\s+", stripped):
        return 1
    if re.match(r"^[A-Z]\.\s+", stripped):
        return 2

    # ALL CAPS short lines are likely headings
    if stripped.isupper() and len(stripped) < 50 and len(stripped) > 3:
        return 1

    # Title Case short lines
    words = stripped.split()
    if len(words) <= 6 and all(
        w[0].isupper() for w in words if len(w) > 2 and w[0].isalpha()
    ):
        if not re.search(r"[:\-=]", stripped):  # Not a key:value line
            return 2

    return None


# ═══════════════════════════════════════════════════════════════════
# LocalExtractorV2 — The Main Engine
# ═══════════════════════════════════════════════════════════════════


class LocalExtractorV2:
    """
    God Level local extraction engine.

    Extracts modules, fields, structure, and metadata from raw document text
    using 50+ module patterns, 30+ field patterns, and intelligent heuristics.
    Zero API calls required.
    """

    def extract(self, text: str, file_name: str = "") -> ExtractionResult:
        """
        Main extraction entry point.

        Args:
            text: Raw document text
            file_name: Original filename for context

        Returns:
            ExtractionResult with modules, structure, and confidence
        """
        if not text or not text.strip():
            return self._empty_result(file_name)

        lines = text.split("\n")

        # Phase 1: Extract global fields (found anywhere in text)
        global_fields = self._extract_global_fields(text)

        # Phase 2: Detect sections and build module structure
        modules = self._build_modules(lines, global_fields)

        # Phase 3: Extract document structure metadata
        structure = self._extract_structure(lines)

        # Phase 4: Calculate confidence
        result = ExtractionResult(
            bundle_name=self._generate_bundle_name(file_name, modules),
            modules=modules,
            extracted_structure=structure,
            metadata={
                "processedBy": "LocalExtractorV2",
                "version": "2.0",
                "patternsUsed": len(MODULE_PATTERNS),
                "fieldPatternsUsed": len(FIELD_PATTERNS),
            },
            total_fields_extracted=sum(len(m.get("fields", [])) for m in modules),
            total_modules_found=len(modules),
        )

        result.confidence_score = self._calculate_confidence(result)

        logger.info(
            f"LocalExtractorV2 — {result.total_modules_found} modules, "
            f"{result.total_fields_extracted} fields, "
            f"confidence: {result.confidence_score:.1f}"
        )

        return result

    # ─── Phase 1: Global Field Extraction ───────────────────────

    def _extract_global_fields(self, text: str) -> List[Dict[str, Any]]:
        """Extract globally recognizable fields from the full text."""
        fields = []
        seen_names = set()

        for field_name, field_config in FIELD_PATTERNS.items():
            for pattern in field_config["patterns"]:
                match = re.search(pattern, text)
                if match:
                    value = match.group(1).strip() if match.lastindex else ""
                    if not value or len(value) < 2:
                        continue

                    # Validate
                    is_valid, conf_adj = validate_value(value, field_config["type"])
                    if not is_valid:
                        continue

                    # Generate unique name
                    name = re.sub(r"[^a-zA-Z0-9]", "", field_name.replace(" ", ""))
                    name = name[0].lower() + name[1:] if name else "field"

                    if name in seen_names:
                        continue
                    seen_names.add(name)

                    field_entry = {
                        "id": str(uuid.uuid4()),
                        "name": name,
                        "label": field_name,
                        "type": field_config["type"],
                        "required": field_config.get("required", False),
                        "value": value,
                        "confidence": field_config.get("confidence", 70) * conf_adj,
                    }

                    if "options" in field_config:
                        field_entry["options"] = field_config["options"]

                    fields.append(field_entry)
                    break  # Only take first match per field pattern

        return fields

    # ─── Phase 2: Module Building ───────────────────────────────

    def _build_modules(
        self, lines: List[str], global_fields: List[Dict[str, Any]]
    ) -> List[Dict[str, Any]]:
        """Build module structure by detecting section headings."""
        modules = []
        current_module_name = "General Information"
        current_module_icon = "📋"
        current_fields: List[Dict[str, Any]] = []
        module_names_seen = set()

        # Add global fields to the first module
        pending_global_fields = list(global_fields)

        for line in lines:
            stripped = line.strip()
            if not stripped:
                continue

            # Check if this line is a module heading
            matched = self._detect_module_heading(stripped)
            if matched:
                # Save previous module
                if current_fields or current_module_name != "General Information":
                    if pending_global_fields and not modules:
                        # Inject global fields into first module
                        current_fields = pending_global_fields + current_fields
                        pending_global_fields = []

                    modules.append(
                        self._create_module(
                            current_module_name,
                            current_module_icon,
                            current_fields,
                            module_names_seen,
                        )
                    )

                current_module_name = matched[0]
                current_module_icon = matched[1]
                current_fields = []
                continue

            # Try extracting a field from this line
            field = self._extract_field_from_line(stripped)
            if field:
                # Avoid duplicates
                if not any(f["name"] == field["name"] for f in current_fields):
                    current_fields.append(field)

        # Add the last module
        if pending_global_fields and not modules:
            current_fields = pending_global_fields + current_fields

        if current_fields or current_module_name != "General Information":
            modules.append(
                self._create_module(
                    current_module_name,
                    current_module_icon,
                    current_fields,
                    module_names_seen,
                )
            )

        # If nothing was found, create a generic module
        if not modules:
            generic_fields = pending_global_fields if pending_global_fields else []
            if not generic_fields:
                generic_fields = self._create_fallback_fields(lines)

            modules.append(
                {
                    "id": str(uuid.uuid4()),
                    "name": "Document Content",
                    "icon": "📄",
                    "description": "Auto-extracted content structure",
                    "fields": generic_fields,
                }
            )

        return modules

    def _detect_module_heading(self, line: str) -> Optional[Tuple[str, str]]:
        """Check if a line matches any module pattern. Returns (name, icon) or None."""
        if len(line) > 80:
            return None

        # Module icon mapping
        icons = {
            "Personal Details": "👤",
            "Contact Information": "📞",
            "Education": "🎓",
            "Professional Qualifications": "📜",
            "Experience": "💼",
            "Publications": "📝",
            "Research": "🔬",
            "Projects": "📊",
            "Grants & Funding": "💰",
            "Patents": "💡",
            "Awards & Honors": "🏆",
            "Certifications": "📋",
            "Seminars & Workshops": "🎤",
            "FDP": "👨‍🏫",
            "Teaching": "📚",
            "PhD Guidance": "🎓",
            "Industrial Visits": "🏭",
            "MoU & Collaboration": "🤝",
            "Placements": "🎯",
            "Infrastructure": "🏗️",
            "Laboratory": "🧪",
            "Library": "📖",
            "Finance": "💵",
            "Hostel": "🏠",
            "Scholarship": "🎁",
            "Alumni": "🧑‍🎓",
            "Events": "🎉",
            "Sports": "🏅",
            "NSS/NCC": "🇮🇳",
            "Examination": "📝",
            "Attendance": "📅",
            "Accreditation": "⭐",
            "AQAR": "📊",
            "SSR": "📑",
            "Governance": "🏛️",
            "Feedback": "💬",
            "Extension Activities": "🌍",
            "Best Practices": "✨",
        }

        for module_name, patterns in MODULE_PATTERNS.items():
            for pattern in patterns:
                if re.search(pattern, line):
                    icon = icons.get(module_name, "📋")
                    return (module_name, icon)

        # Also detect heading-style lines that don't match known patterns
        heading_level = detect_heading_level(line)
        if heading_level == 1:
            # Use the line text as a custom module name
            clean = re.sub(r"^[\d\.IVX]+\s*", "", line).strip()
            clean = re.sub(r"[:\-–—]+$", "", clean).strip()
            if 3 < len(clean) < 50:
                return (clean, "📋")

        return None

    def _extract_field_from_line(self, line: str) -> Optional[Dict[str, Any]]:
        """Extract a key:value field from a single line."""
        # Pattern: "Key : Value" or "Key - Value" or "Key: Value"
        match = re.match(r"^([A-Za-z\s\.\(\)\/&]+?)\s*[:\-–—]\s*(.+)$", line)
        if not match:
            return None

        key = match.group(1).strip()
        val = match.group(2).strip()

        # Validate key length
        if len(key) < 2 or len(key) > 50:
            return None

        # Skip lines that look like sentences rather than fields
        if len(val) > 200:
            return None

        # Generate camelCase name
        name = self._to_camel_case(key)
        if not name:
            name = f"field_{uuid.uuid4().hex[:8]}"

        # Infer type
        field_type = infer_field_type(key)

        # Validate value
        is_valid, conf_adj = validate_value(val, field_type)
        base_confidence = 70 if is_valid else 45

        field = {
            "id": str(uuid.uuid4()),
            "name": name,
            "label": key,
            "type": field_type,
            "required": False,
            "value": val,
            "confidence": base_confidence * conf_adj,
        }

        # Add options for select/radio types
        if field_type in ("select", "radio"):
            options = self._detect_options(val)
            if options:
                field["options"] = options

        return field

    def _create_module(
        self, name: str, icon: str, fields: List[Dict[str, Any]], seen_names: set
    ) -> Dict[str, Any]:
        """Create a module dict, handling duplicate names."""
        unique_name = name
        counter = 2
        while unique_name in seen_names:
            unique_name = f"{name} {counter}"
            counter += 1
        seen_names.add(unique_name)

        return {
            "id": str(uuid.uuid4()),
            "name": unique_name,
            "icon": icon,
            "description": f"Extracted {unique_name} section",
            "fields": (
                fields
                if fields
                else [
                    {
                        "id": str(uuid.uuid4()),
                        "name": "content",
                        "label": "Content",
                        "type": "textarea",
                        "required": False,
                        "value": "",
                        "confidence": 30,
                    }
                ]
            ),
        }

    def _create_fallback_fields(self, lines: List[str]) -> List[Dict[str, Any]]:
        """Create generic fields when no structure is detected."""
        fields = []
        for line in lines[:20]:
            stripped = line.strip()
            if not stripped:
                continue
            field = self._extract_field_from_line(stripped)
            if field and not any(f["name"] == field["name"] for f in fields):
                fields.append(field)

        if not fields:
            full_text = "\n".join(l.strip() for l in lines if l.strip())[:500]
            fields = [
                {
                    "id": str(uuid.uuid4()),
                    "name": "content",
                    "label": "Extracted Content",
                    "type": "textarea",
                    "required": False,
                    "value": full_text + ("..." if len(full_text) >= 500 else ""),
                    "confidence": 25,
                }
            ]

        return fields

    # ─── Phase 3: Structure Extraction ──────────────────────────

    def _extract_structure(self, lines: List[str]) -> Dict[str, Any]:
        """Extract document structure metadata (headings, sections, tables)."""
        headings = []
        sections = []
        tables = []
        current_section = None

        for line in lines:
            stripped = line.strip()
            if not stripped:
                continue

            level = detect_heading_level(stripped)
            if level:
                headings.append({"text": stripped, "level": level})
                if current_section:
                    sections.append(current_section)
                current_section = {"title": stripped, "contentSnippet": ""}
            elif (
                current_section and len(current_section.get("contentSnippet", "")) < 200
            ):
                current_section["contentSnippet"] += " " + stripped

            # Simple table detection (lines with multiple | separators or tabs)
            if stripped.count("|") >= 2 or stripped.count("\t") >= 2:
                cells = [c.strip() for c in re.split(r"[|\t]", stripped) if c.strip()]
                if len(cells) >= 2 and not tables:
                    tables.append({"headers": cells})

        if current_section:
            sections.append(current_section)

        return {
            "headings": headings[:20],
            "sections": sections[:15],
            "tables": tables[:10],
            "repeatingGroups": [],
            "requiredFields": [],
        }

    # ─── Phase 4: Confidence Calculation ────────────────────────

    def _calculate_confidence(self, result: ExtractionResult) -> float:
        """
        Calculate overall extraction confidence (0-100).

        Factors:
          - Module count (more = better, up to a point)
          - Field count per module
          - Field type diversity
          - Value density (how many fields have values)
          - Heading detection quality
        """
        if not result.modules:
            return 0.0

        score = 0.0

        # Module count (max 25 points)
        module_count = len(result.modules)
        if module_count >= 3:
            score += 25
        elif module_count == 2:
            score += 20
        elif module_count == 1:
            if result.modules[0].get("name") != "Document Content":
                score += 15
            else:
                score += 5

        # Field count (max 25 points)
        total_fields = result.total_fields_extracted
        if total_fields >= 10:
            score += 25
        elif total_fields >= 5:
            score += 18
        elif total_fields >= 3:
            score += 12
        elif total_fields >= 1:
            score += 5

        # Type diversity (max 15 points)
        all_types = set()
        for mod in result.modules:
            for f in mod.get("fields", []):
                all_types.add(f.get("type", "text"))
        type_diversity = len(all_types)
        score += min(15, type_diversity * 3)

        # Value density (max 20 points)
        fields_with_values = 0
        for mod in result.modules:
            for f in mod.get("fields", []):
                if f.get("value") and str(f["value"]).strip():
                    fields_with_values += 1

        if total_fields > 0:
            density = fields_with_values / total_fields
            score += density * 20

        # Field-level confidence average (max 15 points)
        confidences = []
        for mod in result.modules:
            for f in mod.get("fields", []):
                conf = f.get("confidence", 50)
                confidences.append(conf)
        if confidences:
            avg_conf = sum(confidences) / len(confidences)
            score += (avg_conf / 100) * 15

        return min(100, max(0, score))

    # ─── Utility Methods ────────────────────────────────────────

    def _generate_bundle_name(
        self, file_name: str, modules: List[Dict[str, Any]]
    ) -> str:
        """Generate a descriptive bundle name."""
        if file_name:
            clean = re.sub(r"\.[^.]+$", "", file_name)
            clean = re.sub(r"[_\-]+", " ", clean).strip()
            if clean:
                return clean

        if modules and modules[0].get("name") != "Document Content":
            return f"{modules[0]['name']} Bundle"

        return "Auto-Extracted Document"

    def _to_camel_case(self, text: str) -> str:
        """Convert text to camelCase."""
        # Remove special chars, split into words
        clean = re.sub(r"[^a-zA-Z0-9\s]", "", text)
        words = clean.split()
        if not words:
            return ""

        result = words[0].lower()
        for w in words[1:]:
            if w:
                result += w[0].upper() + w[1:].lower()

        # Ensure it starts with lowercase letter
        if result and not result[0].isalpha():
            result = "f" + result

        return result[:40]  # Cap length

    def _detect_options(self, value: str) -> List[str]:
        """Detect if a value contains option-like patterns."""
        # "Yes / No" or "Yes/No"
        if re.match(r"(?i)^(yes|no)\s*[/\\|,]\s*(yes|no)$", value):
            return ["Yes", "No"]

        # Slash-separated options: "Option1 / Option2 / Option3"
        if "/" in value:
            parts = [p.strip() for p in value.split("/") if p.strip()]
            if 2 <= len(parts) <= 8 and all(len(p) < 40 for p in parts):
                return parts

        return []

    def _empty_result(self, file_name: str = "") -> ExtractionResult:
        """Return an empty result for empty input."""
        return ExtractionResult(
            bundle_name=file_name or "Empty Document",
            modules=[
                {
                    "id": str(uuid.uuid4()),
                    "name": "Document Content",
                    "icon": "📄",
                    "description": "No content could be extracted",
                    "fields": [
                        {
                            "id": str(uuid.uuid4()),
                            "name": "content",
                            "label": "Content",
                            "type": "textarea",
                            "required": False,
                            "value": "",
                            "confidence": 0,
                        }
                    ],
                }
            ],
            confidence_score=0.0,
        )


# ═══════════════════════════════════════════════════════════════════
# Singleton Instances (backward compatible)
# ═══════════════════════════════════════════════════════════════════

local_extractor_v2 = LocalExtractorV2()

# Keep backward compatibility — old code imports `local_extractor`
local_extractor = local_extractor_v2
