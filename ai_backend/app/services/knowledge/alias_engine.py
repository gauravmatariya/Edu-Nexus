"""
AliasEngine — Institutional Terminology Resolution
====================================================
Resolves common abbreviations, alternate names, and synonyms found in
academic and government documents. Python-first, no LLM dependency.

Lookup priority:
  1. Exact alias match (normalised lowercase)
  2. Known institutional abbreviations (hardcoded seed dictionary)
  3. User-confirmed corrections stored in the knowledge base
"""

from typing import Dict, List, Optional, Set

# ---------------------------------------------------------------------------
# Seed dictionary: institutional abbreviations → canonical term
# Covers NAAC, NBA, UGC, AICTE, government, and common university terminology
# ---------------------------------------------------------------------------
INSTITUTIONAL_ALIAS_SEED: Dict[str, str] = {
    # Academic leadership
    "hod": "Head of Department",
    "h.o.d": "Head of Department",
    "head of dept": "Head of Department",
    "dept head": "Head of Department",
    "chairperson": "Head of Department",
    "vc": "Vice Chancellor",
    "v.c.": "Vice Chancellor",
    "registrar": "Registrar",
    "dean": "Dean",
    "principal": "Principal",
    "director": "Director",
    # Quality & Accreditation
    "naac": "National Assessment and Accreditation Council",
    "nba": "National Board of Accreditation",
    "iqac": "Internal Quality Assurance Cell",
    "aqar": "Annual Quality Assurance Report",
    "sar": "Self Assessment Report",
    "sis": "Student Information System",
    "nirf": "National Institutional Ranking Framework",
    "aicte": "All India Council for Technical Education",
    "ugc": "University Grants Commission",
    "mhrd": "Ministry of Human Resource Development",
    # Programs & Degrees
    "ug": "Undergraduate",
    "pg": "Postgraduate",
    "phd": "Doctor of Philosophy",
    "m.tech": "Master of Technology",
    "b.tech": "Bachelor of Technology",
    "m.e.": "Master of Engineering",
    "b.e.": "Bachelor of Engineering",
    "mba": "Master of Business Administration",
    "bba": "Bachelor of Business Administration",
    "mca": "Master of Computer Applications",
    "bca": "Bachelor of Computer Applications",
    "msc": "Master of Science",
    "bsc": "Bachelor of Science",
    "m.com": "Master of Commerce",
    "b.com": "Bachelor of Commerce",
    "ma": "Master of Arts",
    "ba": "Bachelor of Arts",
    "llm": "Master of Laws",
    "llb": "Bachelor of Laws",
    "mbbs": "Bachelor of Medicine and Bachelor of Surgery",
    "md": "Doctor of Medicine",
    # Academic terms
    "gpa": "Grade Point Average",
    "cgpa": "Cumulative Grade Point Average",
    "sgpa": "Semester Grade Point Average",
    "sem": "Semester",
    "dept": "Department",
    "prog": "Program",
    "subj": "Subject",
    "nos": "Number of Students",
    "no of students": "Number of Students",
    "ay": "Academic Year",
    "dob": "Date of Birth",
    "doe": "Date of Enrollment",
    "doj": "Date of Joining",
    # Research
    "pi": "Principal Investigator",
    "co-pi": "Co-Principal Investigator",
    "srf": "Senior Research Fellow",
    "jrf": "Junior Research Fellow",
    # Infrastructure
    "lab": "Laboratory",
    "lib": "Library",
    "cls": "Classroom",
    "ict": "Information and Communication Technology",
    "lms": "Learning Management System",
    "erp": "Enterprise Resource Planning",
    # Documents
    "aadhaar": "Aadhaar Number",
    "pan": "Permanent Account Number",
    "pdf": "Portable Document Format",
    "mou": "Memorandum of Understanding",
    "moa": "Memorandum of Agreement",
    "noc": "No Objection Certificate",
    # Events and Programs (Phase 5 additions)
    "fdp": "Faculty Development Programme",
    "faculty development program": "Faculty Development Programme",
    "sttp": "Short Term Training Programme",
    "stc": "Short Term Course",
    "qip": "Quality Improvement Programme",
    "conference": "Conference Participation",
    "seminar": "Seminar",
    "workshop": "Workshop",
    "symposium": "Symposium",
    # Publications & Research (Phase 5 additions)
    "research publication": "Journal Publication",
    "scholarly publication": "Journal Publication",
    "journal article": "Journal Publication",
    "book chapter": "Book Chapter",
    "patent": "Patent Details",
    "project": "Research Project",
    "consultancy": "Consultancy Project",
    "seed money": "Seed Money Project"
}

# Reverse index: canonical → set of aliases
_REVERSE_INDEX: Dict[str, Set[str]] = {}
for _alias, _canonical in INSTITUTIONAL_ALIAS_SEED.items():
    _REVERSE_INDEX.setdefault(_canonical.lower(), set()).add(_alias)


class AliasEngine:
    """
    Resolves institutional abbreviations and synonyms to canonical terms.
    Can be extended at runtime with verified corrections from the knowledge base.
    """

    # Runtime aliases learned from user corrections (lowercase → canonical)
    _runtime_registry: Dict[str, str] = {}

    # Cache timestamp for DB-loaded mappings (avoid re-querying on every request)
    _db_loaded_at: float = 0.0
    _DB_CACHE_TTL: float = 300.0  # 5 minutes — matches Node FieldMapping cache TTL

    @classmethod
    def resolve(cls, term: str) -> str:
        """
        Returns the canonical term for a given alias or abbreviation.
        Falls back to the lowercased original term if no alias is found.
        """
        key = term.strip().lower()
        # 1. Runtime learned aliases (highest priority — includes DB FieldMapping)
        if key in cls._runtime_registry:
            return cls._runtime_registry[key]
        # 2. Seed dictionary
        if key in INSTITUTIONAL_ALIAS_SEED:
            return INSTITUTIONAL_ALIAS_SEED[key]
        return key  # No alias found; return lowercased key to match standardKey

    @classmethod
    def expand(cls, term: str) -> List[str]:
        """
        Returns all known aliases for a given term (canonical or alias).
        Used to broaden search queries.
        """
        canonical = cls.resolve(term).lower()
        aliases = list(_REVERSE_INDEX.get(canonical, set()))
        # Add the canonical and the original term
        result = list({term.lower(), canonical} | set(aliases))
        return result

    @classmethod
    def learn(cls, alias: str, canonical: str):
        """Register a new alias from a verified user correction."""
        cls._runtime_registry[alias.strip().lower()] = canonical

    @classmethod
    def is_same_concept(cls, term_a: str, term_b: str) -> bool:
        """Returns True if both terms resolve to the same canonical concept."""
        return cls.resolve(term_a).lower() == cls.resolve(term_b).lower()

    @classmethod
    async def load_from_db(cls, db) -> int:
        """
        Loads FieldMapping entries from MongoDB into the runtime registry.
        Each mapping's originalNames are registered as aliases for its standardKey.
        This bridges the Node.js FieldMapping DB to the Python AI Engine.

        Called at startup and refreshed every 5 minutes (TTL-cached).
        Returns the number of aliases loaded.
        """
        import time as _time
        now = _time.monotonic()
        if now - cls._db_loaded_at < cls._DB_CACHE_TTL and cls._db_loaded_at > 0:
            return 0  # Cache still valid; skip DB query

        loaded = 0
        try:
            mappings = await db.fieldmappings.find({}).to_list(length=500)
            for mapping in mappings:
                canonical = mapping.get("standardKey", "").strip()
                if not canonical:
                    continue
                original_names = mapping.get("originalNames", [])
                for name in original_names:
                    alias_key = name.strip().lower()
                    if alias_key and alias_key != canonical.lower():
                        cls._runtime_registry[alias_key] = canonical
                        loaded += 1
            cls._db_loaded_at = now
        except Exception as e:
            # Non-fatal: log and fall back to hardcoded seed
            import logging as _logging
            _logging.getLogger("ai_backend.alias_engine").warning(
                f"[AliasEngine] FieldMapping DB load failed (using seed only): {e}"
            )
        return loaded

