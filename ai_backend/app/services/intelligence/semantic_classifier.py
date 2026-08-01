"""
SemanticClassifier — Academic Document Intelligence
=====================================================
Deterministic, LLM-free classifier for academic and institutional documents.

Responsibilities:
  1. Module category detection (research, placement, conference, etc.)
  2. Field semantic role tagging (person_name, date, currency, identifier, etc.)
  3. role_access inference (faculty-only / student-only / shared)
  4. Icon assignment
  5. Select-candidate inference from data row values

All logic is rule-based using keyword dictionaries + AliasEngine.
No LLM, no external calls, no dependencies beyond the standard library.
"""

import re
from typing import List, Dict, Any, Optional, Set, Tuple

# ─────────────────────────────────────────────────────────────────────────────
# Module Category Taxonomy
# ─────────────────────────────────────────────────────────────────────────────

CATEGORY_KEYWORDS: Dict[str, List[str]] = {
    "research_grant": [
        "research grant", "research project", "funded project", "sponsored research",
        "seed money", "seed fund", "extramural", "intramural", "r&d", "funding agency",
    ],
    "publication": [
        "publication", "journal", "paper", "book chapter", "book", "article",
        "issn", "isbn", "scopus", "web of science", "ugc", "indexed", "publisher",
        "proceedings", "monograph", "edited volume",
    ],
    "conference": [
        "conference", "seminar", "symposium", "workshop attended", "fdp attended",
        "paper presented", "keynote", "invited talk", "proceedings", "oral presentation",
    ],
    "patent": [
        "patent", "intellectual property", "ip", "invention", "application number",
        "patent number", "filing", "grant", "copyright", "trademark",
    ],
    "consultancy": [
        "consultancy", "consulting", "consultancy project", "industry collaboration",
        "sponsored consultancy", "technical consultancy", "advisory",
    ],
    "placement": [
        "placement", "internship", "campus recruitment", "company", "salary", "package",
        "job offer", "recruited", "batch size", "placed students", "lpa", "ctc",
    ],
    "faculty_development": [
        "fdp", "faculty development", "sttp", "short term training", "stc", "refresher",
        "orientation", "qip", "professional development", "capacity building", "training attended",
    ],
    "student_activity": [
        "student achievement", "student award", "online course", "mooc", "nptel", "swayam",
        "competitive exam", "gate", "net", "gre", "qualifying exam", "student internship",
        "student project", "student club",
    ],
    "events_organized": [
        "organized", "organizer", "convenor", "organizing committee", "event organized",
        "workshop organized", "seminar organized", "symposium organized", "webinar organized",
        "program organized", "participants count", "sponsored by",
    ],
    "mou_collaboration": [
        "mou", "memorandum of understanding", "collaboration", "linkage", "partnership",
        "agreement", "joint programme", "affiliate", "twinning", "scope of mou",
    ],
    "phd_research": [
        "phd", "doctoral", "thesis", "research scholar", "guide", "co-guide", "supervisor",
        "year of award", "year of registration", "dissertation",
    ],
    "award_recognition": [
        "award", "recognition", "prize", "honour", "medal", "fellowship received",
        "distinction", "national level award", "international level award",
    ],
    "accreditation": [
        "naac", "nba", "nirf", "aqar", "sar", "criteria", "key indicator", "metric",
        "accreditation", "ranking", "assessment", "quality", "iqac",
    ],
    "infrastructure": [
        "infrastructure", "facility", "equipment", "laboratory", "lab", "library",
        "classroom", "hostel", "wi-fi", "internet", "ict", "software", "hardware",
        "instrument", "installation",
    ],
    "financial": [
        "budget", "expenditure", "receipt", "fee", "income", "accounts", "finance",
        "grant received", "amount", "rupees", "inr", "scholarship amount", "stipend",
    ],
    "career_counseling": [
        "career counseling", "career guidance", "placement training", "aptitude", "mock test",
        "resume", "interview preparation", "soft skills",
    ],
    "sports_cultural": [
        "sports", "cultural", "fest", "competition", "inter-college", "intra-college",
        "tournament", "game", "athletics", "nss", "ncc", "cultural program",
    ],
    "administrative": [
        "staff", "employee", "faculty list", "designation", "department", "joining date",
        "leave", "attendance", "workload", "teaching load", "administrative",
    ],
}

# Category → (icon, role_access)
CATEGORY_META: Dict[str, Tuple[str, List[str]]] = {
    "research_grant":    ("💰", ["faculty"]),
    "publication":       ("📄", ["faculty"]),
    "conference":        ("🎤", ["faculty", "student"]),
    "patent":            ("💡", ["faculty"]),
    "consultancy":       ("🤝", ["faculty"]),
    "placement":         ("🏢", ["faculty", "student"]),
    "faculty_development": ("📈", ["faculty"]),
    "student_activity":  ("🎓", ["faculty", "student"]),
    "events_organized":  ("🏫", ["faculty"]),
    "mou_collaboration": ("🤝", ["faculty"]),
    "phd_research":      ("🎓", ["faculty"]),
    "award_recognition": ("🏆", ["faculty", "student"]),
    "accreditation":     ("🎖️", ["faculty"]),
    "infrastructure":    ("🏗️", ["faculty"]),
    "financial":         ("💳", ["faculty"]),
    "career_counseling": ("🧭", ["faculty"]),
    "sports_cultural":   ("🏅", ["faculty", "student"]),
    "administrative":    ("🏢", ["faculty"]),
    "unknown":           ("📋", ["faculty", "student"]),
}

# ─────────────────────────────────────────────────────────────────────────────
# Field Semantic Role Taxonomy
# ─────────────────────────────────────────────────────────────────────────────

SEMANTIC_ROLE_PATTERNS: List[Tuple[str, str]] = [
    # Serial / identifier — MUST be first to catch Sr.No before person_name
    (r"\b(sr\.?\s*no\.?|s\.?\s*no\.?|sl\.?\s*no\.?|sno|serial|index|#|item\s*no)\b", "serial_number"),
    # Person names
    (r"\b(name|author|investigator|faculty|staff|student|scholar|awardee|inventor|"
     r"applicant|researcher|co\s*author|principal investigator|co-investigator|guide|"
     r"supervisor|convenor|coordinator|employee)\b", "person_name"),
    # Identifiers
    (r"\b(code|id|number|no\.?|roll|registration|application|employee code|employee id|"
     r"patent number|issn|isbn|pan|aadhaar|enrollment)\b", "identifier"),
    # Dates
    (r"\b(date|from|to|start|end|completion|sanction|joining|submission|publication|"
     r"month|year|duration|period|ay|academic year|semester)\b", "temporal"),
    # Currency / numeric amounts
    (r"\b(amount|cost|budget|salary|stipend|fee|inr|rupees|lpa|ctc|expenditure|"
     r"grant amount|project cost|funding|price|value)\b", "currency"),
    # URL / web links
    (r"\b(link|url|weblink|website|portal|doi|web of science|scopus id)\b", "url"),
    # Contact
    (r"\b(email|phone|mobile|contact|tel|fax)\b", "contact"),
    # Level / category (select candidates)
    (r"\b(level|type|category|mode|status|stage|nature|kind|class|tier)\b", "enumeration"),
    # Count / numeric
    (r"\b(count|number of|nos\.?|total|participants|students|faculty|publications|papers)\b", "count"),
    # Attachment / file
    (r"\b(file|attachment|document|proof|certificate|upload|scan)\b", "attachment"),
    # Remarks / description
    (r"\b(remark|detail|description|note|comment|observation|particulars|brief|abstract|"
     r"title|subject|topic)\b", "descriptive"),
    # Signature
    (r"\b(signature|sign|thumb impression)\b", "signature"),
]

# Field type override based on semantic role
ROLE_TO_FIELD_TYPE: Dict[str, str] = {
    "serial_number": "number",
    "person_name": "text",
    "identifier": "text",
    "temporal": "date",
    "currency": "number",
    "url": "url",
    "contact": "phone",
    "enumeration": "select",
    "count": "number",
    "attachment": "file",
    "descriptive": "textarea",
    "signature": "signature",
}

# Select option seeds for common enumeration fields
SELECT_OPTIONS_SEED: Dict[str, List[str]] = {
    "level": ["National", "International", "State", "District", "Institute"],
    "mode": ["Online", "Offline", "Hybrid"],
    "type": ["Government", "Non-Government", "Industry", "Academic", "NGO", "Other"],
    "status": ["Ongoing", "Completed", "Pending", "Cancelled"],
    "category": ["Teaching", "Non-Teaching", "Research", "Administrative"],
    "nature": ["Full Time", "Part Time", "Contract", "Visiting"],
    "gender": ["Male", "Female", "Other"],
    "month": ["January", "February", "March", "April", "May", "June",
              "July", "August", "September", "October", "November", "December"],
}

# ─────────────────────────────────────────────────────────────────────────────
# SemanticClassifier
# ─────────────────────────────────────────────────────────────────────────────

class SemanticClassifier:
    """
    Deterministic academic semantic classifier.

    Entry points:
      classify_module(name, fields)  →  enriched module dict
      tag_field(label, name, current_type)  →  enriched field dict
    """

    @classmethod
    def classify_module(
        cls,
        module_name: str,
        fields: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """
        Returns: {category, icon, roleAccess, semanticTags}
        """
        category = cls._detect_category(module_name, fields)
        icon, role_access = CATEGORY_META.get(category, CATEGORY_META["unknown"])
        tags = cls._extract_semantic_tags(module_name, fields)

        return {
            "category": category,
            "icon": icon,
            "roleAccess": role_access,
            "semanticTags": tags,
        }

    @classmethod
    def tag_field(
        cls,
        label: str,
        name: str,
        current_type: str,
        data_values: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Enriches a field with: semanticRole, fieldType override, inferredOptions, standardKey.
        Only overrides type if current_type is 'text' or 'unknown'.
        """
        text = (label + " " + name).lower()
        role = cls._detect_role(text)

        # Derive standardKey (snake_case normalized label)
        standard_key = _to_snake_case(label or name)

        # Optionally override field type
        suggested_type = ROLE_TO_FIELD_TYPE.get(role, current_type)
        final_type = suggested_type if current_type in ("text", "unknown", "") else current_type

        # Infer select options
        inferred_options = cls._infer_options(role, label, data_values or [])

        return {
            "semanticRole": role,
            "fieldType": final_type,
            "inferredOptions": inferred_options,
            "standardKey": standard_key,
        }

    @classmethod
    def _detect_category(cls, name: str, fields: List[Dict[str, Any]]) -> str:
        """Score each category against module name + field labels."""
        combined_text = (name + " " + " ".join(
            f.get("label", f.get("name", "")) for f in fields
        )).lower()

        scores: Dict[str, int] = {}
        for category, keywords in CATEGORY_KEYWORDS.items():
            score = sum(1 for kw in keywords if kw in combined_text)
            if score > 0:
                scores[category] = score

        if not scores:
            return "unknown"
        return max(scores, key=lambda k: scores[k])

    @classmethod
    def _detect_role(cls, text: str) -> str:
        """Match text against semantic role patterns in priority order."""
        for pattern, role in SEMANTIC_ROLE_PATTERNS:
            if re.search(pattern, text, re.IGNORECASE):
                return role
        return "descriptive"

    @classmethod
    def _extract_semantic_tags(cls, name: str, fields: List[Dict[str, Any]]) -> List[str]:
        """Extract semantic tags from the module for indexing."""
        tags: Set[str] = set()
        combined = (name + " " + " ".join(
            f.get("label", f.get("name", "")) for f in fields
        )).lower()

        tag_keywords = {
            "has_dates": [r"\bdate\b", r"\bfrom\b", r"\bto\b"],
            "has_funding": [r"\bamount\b", r"\bgrant\b", r"\bcost\b", r"\bfunding\b"],
            "has_people": [r"\bname\b", r"\bfaculty\b", r"\bauthor\b", r"\binvestigator\b"],
            "has_publications": [r"\bjou?rnal\b", r"\bissn\b", r"\bpublisher\b"],
            "has_links": [r"\burl\b", r"\blink\b", r"\bdoi\b"],
            "has_counts": [r"\bcount\b", r"\bnumber of\b", r"\bparticipants\b"],
        }
        for tag, patterns in tag_keywords.items():
            if any(re.search(p, combined, re.IGNORECASE) for p in patterns):
                tags.add(tag)

        return sorted(tags)

    @classmethod
    def _infer_options(
        cls,
        role: str,
        label: str,
        data_values: List[str],
    ) -> List[str]:
        """
        Infer select options.
        Priority:
          1. Seed options for known enumeration labels
          2. Distinct data row values if ≤12 unique values
        """
        if role != "enumeration":
            return []

        label_lower = label.lower().strip()

        # 1. Seed options
        for seed_key, options in SELECT_OPTIONS_SEED.items():
            if seed_key in label_lower:
                return options

        # 2. Distinct data values (capped at 12)
        unique_vals = list(dict.fromkeys(
            v.strip() for v in data_values if v and v.strip()
        ))
        if 2 <= len(unique_vals) <= 12:
            return unique_vals

        return []


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _to_snake_case(text: str) -> str:
    """Convert a label to a snake_case standard key."""
    cleaned = re.sub(r"[^a-zA-Z0-9\s]", " ", text.strip().lower())
    cleaned = re.sub(r"\s+", "_", cleaned.strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return cleaned[:60] or "field"
