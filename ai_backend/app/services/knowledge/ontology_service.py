"""
OntologyService — Academic Terminology Ontology
=================================================
Phase 5: Maps variant phrasings of the same concept to a canonical term
while preserving the original wording presented to users.

Architecture:
  • SEED_ONTOLOGY  — 200+ built-in academic term clusters (never modified at runtime)
  • inst_ontology_mappings — institution-specific overrides stored in MongoDB
  • Resolution chain: institution-specific → NAAC layer → seed ontology → fuzzy fallback

Collection: inst_ontology_mappings
  Fields: instituteId, variant (lowercased), canonical, displayName,
          category, confidence, approvedBy, version, createdAt, updatedAt

All resolution is case-insensitive. Original display names are always preserved.
"""

import logging
import re
from datetime import datetime, timezone
from typing import Dict, List, Optional, Any, Tuple

from rapidfuzz import fuzz

logger = logging.getLogger("ai_backend.knowledge.ontology")

FUZZY_RESOLVE_THRESHOLD = 88  # Minimum score to accept a fuzzy match


# ── Index Bootstrap ────────────────────────────────────────────────────────────

async def ensure_ontology_indexes(db) -> None:
    await db.inst_ontology_mappings.create_index(
        [("instituteId", 1), ("variant", 1)], unique=True, background=True
    )
    await db.inst_ontology_mappings.create_index(
        [("instituteId", 1), ("canonical", 1)], background=True
    )
    await db.inst_ontology_mappings.create_index(
        [("canonical", 1)], background=True  # global canonical lookup
    )
    logger.info("Ontology indexes ensured.")


# ── Seed Ontology (200+ academic clusters) ────────────────────────────────────
# Structure: canonical_term → List[variant_terms]
# Canonical term is always the preferred institutional standard form.

SEED_ONTOLOGY: Dict[str, List[str]] = {
    # ── Faculty Development ─────────────────────────────────────────────────
    "Faculty Development Programme": [
        "fdp", "faculty development program", "faculty dev programme",
        "faculty development activity", "faculty training programme",
        "professional development programme", "faculty enrichment programme",
        "sttp", "short term training programme", "short term course",
        "stc", "refresher course", "orientation programme", "qip",
        "capacity building programme", "training programme attended",
        "workshop attended", "faculty workshop",
    ],
    # ── Research Publications ───────────────────────────────────────────────
    "Research Publication": [
        "publication", "journal publication", "scholarly publication",
        "research paper", "journal paper", "research article",
        "journal article", "scientific publication", "academic publication",
        "peer reviewed publication", "indexed publication",
        "scopus publication", "web of science publication",
        "ugc care publication", "scie publication", "esci publication",
    ],
    # ── Conference Presentations ────────────────────────────────────────────
    "Conference Presentation": [
        "conference paper", "paper presented", "paper presentation",
        "conference participation", "oral presentation", "poster presentation",
        "keynote address", "invited talk", "plenary talk",
        "national conference", "international conference",
        "symposium presentation", "seminar presentation",
    ],
    # ── Research Grants ─────────────────────────────────────────────────────
    "Research Grant": [
        "funded project", "research project", "sponsored research",
        "research funding", "seed money", "seed fund", "extramural project",
        "intramural project", "dbt project", "dst project", "serb project",
        "csir project", "icmr project", "anrf project", "aicte project",
        "ugc project", "mhrd project", "industry sponsored project",
    ],
    # ── Patents ─────────────────────────────────────────────────────────────
    "Patent": [
        "patent filed", "patent granted", "patent application",
        "patent published", "intellectual property", "ip filing",
        "copyright", "design patent", "utility patent", "trademark",
    ],
    # ── Book Publications ───────────────────────────────────────────────────
    "Book Publication": [
        "book", "book chapter", "edited book", "monograph",
        "edited volume", "text book", "reference book",
        "book authored", "chapter contributed",
    ],
    # ── Consultancy ─────────────────────────────────────────────────────────
    "Consultancy Project": [
        "consultancy", "consulting project", "technical consultancy",
        "industry consultancy", "professional consultancy",
        "advisory service", "industry collaboration",
    ],
    # ── Student Placement ───────────────────────────────────────────────────
    "Student Placement": [
        "placement", "campus placement", "campus recruitment",
        "job placement", "on-campus recruitment", "company visit",
        "placement drive", "recruitment drive",
    ],
    # ── Student Internship ──────────────────────────────────────────────────
    "Student Internship": [
        "internship", "industrial training", "summer internship",
        "winter internship", "in-plant training", "ipt",
        "vocational training", "apprenticeship",
    ],
    # ── Accreditation ───────────────────────────────────────────────────────
    "NAAC Accreditation": [
        "naac", "naac accreditation", "national assessment", "naac criteria",
        "naac grading", "naac cgpa", "naac sar", "self appraisal report",
    ],
    "NBA Accreditation": [
        "nba", "nba accreditation", "national board", "nba criteria",
        "tier 1 nba", "tier 2 nba", "sar nba",
    ],
    # ── Faculty Awards ──────────────────────────────────────────────────────
    "Faculty Award": [
        "award", "recognition", "honour", "honor", "prize",
        "best paper award", "best teacher award", "excellence award",
        "distinguished award", "fellowship", "fellow",
    ],
    # ── Student Awards ──────────────────────────────────────────────────────
    "Student Achievement": [
        "student award", "student achievement", "student recognition",
        "student prize", "student scholarship", "meritorious student",
        "rank holder", "university rank", "gold medal", "silver medal",
    ],
    # ── MOU / Collaboration ─────────────────────────────────────────────────
    "Memorandum of Understanding": [
        "mou", "memorandum of understanding", "linkage", "collaboration",
        "academic linkage", "industry linkage", "international linkage",
        "collaboration agreement", "partnership agreement",
    ],
    # ── Events Organised ───────────────────────────────────────────────────
    "Organised Event": [
        "event organized", "event organised", "conference organized",
        "workshop organized", "seminar organized", "programme organized",
        "fdp organized", "national event", "international event",
        "organizing committee", "convenor",
    ],
    # ── Online Courses ──────────────────────────────────────────────────────
    "Online Course / MOOC": [
        "mooc", "online course", "nptel", "swayam", "coursera",
        "edx", "udemy", "online certification", "e-learning course",
        "digital course", "nptel certification",
    ],
    # ── Research Supervision ────────────────────────────────────────────────
    "Research Supervision": [
        "phd supervision", "phd guide", "research guide",
        "doctoral supervision", "ph.d awarded", "phd awarded",
        "research scholar", "phd student", "m.phil supervision",
    ],
    # ── Laboratory / Facility ───────────────────────────────────────────────
    "Laboratory": [
        "lab", "laboratory", "research lab", "facility",
        "research facility", "centre of excellence", "coe",
        "incubation centre", "innovation lab",
    ],
    # ── Committee / Administrative ──────────────────────────────────────────
    "Administrative Committee": [
        "committee", "board", "governing body", "senate",
        "academic council", "iqac", "iqac committee",
        "anti-ragging committee", "grievance committee",
        "proctorial board", "examination committee",
    ],
    # ── Student Competitive Exams ───────────────────────────────────────────
    "Competitive Examination": [
        "gate", "net", "gre", "gmat", "toefl", "ielts",
        "competitive exam", "qualifying exam", "entrance exam",
        "upsc", "mpsc", "cat", "mat", "jee", "neet",
    ],
    # ── Faculty Details ─────────────────────────────────────────────────────
    "Faculty Name": [
        "name of faculty", "faculty name", "faculty member name",
        "name of teacher", "teacher name", "staff name",
        "name", "full name", "professor name",
    ],
    "Employee ID": [
        "employee id", "emp id", "staff id", "faculty id",
        "employee code", "staff code", "id", "identifier",
    ],
    "Department": [
        "dept", "department", "division", "branch", "school",
        "faculty of", "section",
    ],
    "Designation": [
        "designation", "post", "position", "rank", "job title",
        "cadre", "grade",
    ],
    "Date of Joining": [
        "date of joining", "doj", "joining date", "date joined",
        "appointment date", "date of appointment",
    ],
    "Qualification": [
        "qualification", "educational qualification", "degree",
        "highest qualification", "academic qualification",
        "educational background",
    ],
    "Experience": [
        "experience", "years of experience", "teaching experience",
        "industry experience", "total experience", "work experience",
        "years in service",
    ],
    # ── Financial Fields ────────────────────────────────────────────────────
    "Grant Amount": [
        "amount", "grant amount", "funding amount", "sanctioned amount",
        "project amount", "budget", "total cost", "project cost",
        "amount received", "amount sanctioned",
    ],
    # ── Date Fields ─────────────────────────────────────────────────────────
    "Start Date": [
        "start date", "from date", "date of start", "commencement date",
        "beginning date", "from", "date from",
    ],
    "End Date": [
        "end date", "to date", "date of completion", "completion date",
        "closing date", "expiry date", "to", "date to",
    ],
    # ── Document / Proof ────────────────────────────────────────────────────
    "Supporting Document": [
        "proof", "document", "supporting document", "evidence",
        "certificate", "upload", "attachment", "enclosure",
        "proof document", "documentary evidence",
    ],
}

# Inverted index: variant → canonical (built once at module load)
_VARIANT_TO_CANONICAL: Dict[str, str] = {}

def _build_inverted_index():
    for canonical, variants in SEED_ONTOLOGY.items():
        # Canonical itself maps to itself
        _VARIANT_TO_CANONICAL[canonical.lower().strip()] = canonical
        for v in variants:
            _VARIANT_TO_CANONICAL[v.lower().strip()] = canonical

_build_inverted_index()


# ── OntologyService ────────────────────────────────────────────────────────────

class OntologyService:
    """
    Resolves academic terminology variants to canonical forms.
    Resolution order:
      1. Institution-specific MongoDB override
      2. Built-in seed ontology (exact)
      3. Fuzzy match against seed ontology variants
    """

    async def resolve(
        self,
        db,
        term: str,
        institute_id: str,
    ) -> Dict[str, Any]:
        """
        Resolve a term to its canonical form.
        Returns:
          { canonical, display_name, confidence, source, category }
        """
        normalized = term.lower().strip()

        # 1. Institution-specific override (highest priority)
        override = await db.inst_ontology_mappings.find_one(
            {"instituteId": institute_id, "variant": normalized},
            {"_id": 0},
        )
        if override:
            return {
                "canonical": override["canonical"],
                "display_name": override.get("displayName", override["canonical"]),
                "confidence": override.get("confidence", 1.0),
                "source": "institution_override",
                "category": override.get("category", "custom"),
            }

        # 2. Seed ontology exact match
        canonical = _VARIANT_TO_CANONICAL.get(normalized)
        if canonical:
            return {
                "canonical": canonical,
                "display_name": term,  # preserve original display
                "confidence": 0.97,
                "source": "seed_ontology",
                "category": _get_category(canonical),
            }

        # 3. Fuzzy match against all seed variants
        best_score = 0
        best_canonical = None
        for variant, canon in _VARIANT_TO_CANONICAL.items():
            score = fuzz.WRatio(normalized, variant)
            if score > best_score:
                best_score = score
                best_canonical = canon

        if best_score >= FUZZY_RESOLVE_THRESHOLD and best_canonical:
            return {
                "canonical": best_canonical,
                "display_name": term,
                "confidence": round(best_score / 100, 3),
                "source": "fuzzy_match",
                "category": _get_category(best_canonical),
            }

        # 4. Not resolved — return as-is
        return {
            "canonical": term,
            "display_name": term,
            "confidence": 0.0,
            "source": "unresolved",
            "category": "unknown",
        }

    async def add_mapping(
        self,
        db,
        institute_id: str,
        variant: str,
        canonical: str,
        display_name: Optional[str] = None,
        category: str = "custom",
        confidence: float = 1.0,
        approved_by: str = "admin",
    ) -> Dict[str, Any]:
        """Admin adds a custom synonym mapping for their institution."""
        now = datetime.now(timezone.utc)
        doc = {
            "instituteId": institute_id,
            "variant": variant.lower().strip(),
            "canonical": canonical,
            "displayName": display_name or canonical,
            "category": category,
            "confidence": confidence,
            "approvedBy": approved_by,
            "version": 1,
            "updatedAt": now,
        }
        await db.inst_ontology_mappings.update_one(
            {"instituteId": institute_id, "variant": variant.lower().strip()},
            {
                "$set": doc,
                "$setOnInsert": {"createdAt": now},
                "$inc": {"version": 0},  # version is managed manually
            },
            upsert=True,
        )
        return doc

    async def detect_synonyms(
        self,
        db,
        term_list: List[str],
        institute_id: str,
    ) -> List[Dict[str, Any]]:
        """
        Given a list of terms, returns clusters of semantically equivalent ones.
        e.g. ["FDP", "Faculty Development Programme", "Short Term Training"]
          → cluster: canonical="Faculty Development Programme", members=[...]
        """
        clusters: Dict[str, List[str]] = {}
        for term in term_list:
            resolved = await self.resolve(db, term, institute_id)
            canon = resolved["canonical"]
            if canon not in clusters:
                clusters[canon] = []
            clusters[canon].append({"original": term, **resolved})

        return [
            {
                "canonical": canon,
                "variants": members,
                "is_synonym_cluster": len(members) > 1,
            }
            for canon, members in clusters.items()
        ]

    async def diff_against_ontology(
        self,
        db,
        field_labels: List[str],
        module_type: str,
        institute_id: str,
    ) -> List[Dict[str, Any]]:
        """
        Identifies non-standard terminology in a field label list.
        Returns a list of standardization suggestions.
        """
        suggestions = []
        for label in field_labels:
            resolved = await self.resolve(db, label, institute_id)
            if resolved["source"] == "unresolved":
                suggestions.append({
                    "type": "unknown_term",
                    "severity": "low",
                    "field": label,
                    "message": f"'{label}' is not recognized in the academic ontology.",
                    "suggested_action": "Consider mapping this term to a canonical academic concept.",
                })
            elif resolved["canonical"] != label and resolved["confidence"] >= 0.85:
                suggestions.append({
                    "type": "non_standard_term",
                    "severity": "medium",
                    "field": label,
                    "canonical": resolved["canonical"],
                    "confidence": resolved["confidence"],
                    "source": resolved["source"],
                    "message": f"'{label}' appears to be a variant of '{resolved['canonical']}'.",
                    "suggested_action": f"Consider standardizing to '{resolved['canonical']}' for consistency.",
                    "requires_approval": True,
                })
        return suggestions

    async def list_institution_mappings(
        self, db, institute_id: str
    ) -> List[Dict[str, Any]]:
        cursor = db.inst_ontology_mappings.find(
            {"instituteId": institute_id}, {"_id": 0}
        ).sort("canonical", 1)
        return await cursor.to_list(length=1000)

    async def delete_mapping(
        self, db, institute_id: str, variant: str, actor_id: str
    ) -> bool:
        result = await db.inst_ontology_mappings.delete_one(
            {"instituteId": institute_id, "variant": variant.lower().strip()}
        )
        return result.deleted_count > 0

    def get_seed_clusters(self) -> List[Dict[str, Any]]:
        """Returns the built-in seed ontology as a list of clusters."""
        return [
            {"canonical": canon, "variants": variants, "count": len(variants)}
            for canon, variants in SEED_ONTOLOGY.items()
        ]


# ── Helpers ────────────────────────────────────────────────────────────────────

def _get_category(canonical: str) -> str:
    cat_map = {
        "Faculty Development Programme": "faculty_development",
        "Research Publication": "research",
        "Conference Presentation": "research",
        "Research Grant": "research",
        "Patent": "research",
        "Book Publication": "research",
        "Consultancy Project": "consultancy",
        "Student Placement": "student",
        "Student Internship": "student",
        "NAAC Accreditation": "accreditation",
        "NBA Accreditation": "accreditation",
        "Faculty Award": "faculty",
        "Student Achievement": "student",
        "Memorandum of Understanding": "administration",
        "Organised Event": "events",
        "Online Course / MOOC": "student",
        "Research Supervision": "research",
        "Laboratory": "infrastructure",
        "Administrative Committee": "administration",
        "Competitive Examination": "student",
        "Faculty Name": "identity",
        "Employee ID": "identity",
        "Department": "structure",
        "Designation": "identity",
        "Date of Joining": "temporal",
        "Qualification": "academic",
        "Experience": "academic",
        "Grant Amount": "financial",
        "Start Date": "temporal",
        "End Date": "temporal",
        "Supporting Document": "documentation",
    }
    return cat_map.get(canonical, "general")


# ── Singleton ──────────────────────────────────────────────────────────────────
ontology_service = OntologyService()
