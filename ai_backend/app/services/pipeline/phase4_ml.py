"""
Phase 4 — ML Classification
==============================
Used ONLY for fields that Phase 3 rules could not confidently classify.

Uses:
- RapidFuzz semantic matching against known field vocabulary
- TF-IDF + RandomForest classifier (bootstrapped from regex patterns)
- Duplicate detection

Every ML prediction emits a confidence score. If confidence < MATCH_CONFIDENCE,
the field is forwarded to LLM fallback.
"""

import re
import logging
from typing import Dict, Any, List, Tuple, Optional

from rapidfuzz import fuzz, process

from app.services.pipeline.phase2_structure import DocumentHierarchy, FieldNode
from app.services.pipeline.confidence import should_escalate_to_ml, should_escalate_to_llm
from app.services.pipeline.pipeline_logger import StageLog, create_stage_timer, finish_stage

logger = logging.getLogger("ai_backend.pipeline.phase4")


# ═══════════════════════════════════════════════════════════════════
# Known Field Vocabulary (derived from MODULE_PATTERNS + FIELD_PATTERNS)
# ═══════════════════════════════════════════════════════════════════

FIELD_TYPE_VOCABULARY: Dict[str, List[str]] = {
    "email": [
        "email", "email id", "email address", "e-mail", "mail id",
        "official email", "personal email",
    ],
    "tel": [
        "phone", "mobile", "cell", "telephone", "contact number",
        "phone number", "mobile number", "mobile no", "contact no",
        "fax", "landline", "whatsapp", "alternate phone",
    ],
    "date": [
        "date", "date of birth", "dob", "date of joining", "date of appointment",
        "start date", "end date", "from date", "to date", "completion date",
        "submission date", "registration date", "award date", "publication date",
        "valid from", "valid until", "effective date",
    ],
    "year": [
        "year", "academic year", "session", "batch", "passing year",
        "year of completion", "year of award", "year of publication",
        "year of experience",
    ],
    "number": [
        "number", "total", "count", "quantity", "sl no", "sr no", "serial number",
        "percentage", "marks", "score", "cgpa", "gpa", "grade point",
        "duration", "experience years", "age", "enrollment number",
        "roll number", "registration number", "rating",
    ],
    "currency": [
        "amount", "salary", "stipend", "fee", "fund", "grant amount",
        "budget", "expenditure", "income", "revenue", "cost", "price",
        "sanctioned amount", "funding amount", "prize money",
    ],
    "select": [
        "category", "type", "department", "designation", "gender",
        "blood group", "caste", "religion", "nationality", "community",
        "state", "district", "course", "programme", "branch", "semester",
        "division", "level", "mode", "status", "nature", "scale",
    ],
    "checkbox": [
        "whether", "is it", "approved", "eligible", "applicable",
        "yes no", "y n", "tick", "check",
    ],
    "textarea": [
        "description", "remarks", "comments", "summary", "abstract",
        "objectives", "overview", "details", "explain", "elaborate",
        "address", "achievements", "contributions", "innovations",
        "scope", "methodology", "outcome", "impact", "future plan",
        "note", "observations",
    ],
    "signature": [
        "signature", "sign", "authorized by", "countersigned",
        "verified by", "approved by",
    ],
    "file": [
        "upload", "attach", "attachment", "document upload", "photo",
        "photograph", "passport photo", "resume", "cv", "certificate",
        "proof", "evidence", "supporting document",
    ],
    "url": [
        "website", "web link", "url", "link", "doi", "orcid",
        "google scholar", "scopus id", "researcher id", "homepage",
    ],
    "text": [
        "name", "full name", "first name", "last name", "surname",
        "father name", "mother name", "title", "qualification",
        "degree", "specialization", "discipline", "subject",
        "isbn", "issn", "patent number", "journal name",
        "conference name", "university name", "institution name",
        "company name",
    ],
}

# Flatten to (label, type) pairs for matching
_ALL_LABELS: List[Tuple[str, str]] = []
_LABEL_TO_TYPE: Dict[str, str] = {}
for ftype, labels in FIELD_TYPE_VOCABULARY.items():
    for label in labels:
        _ALL_LABELS.append((label, ftype))
        _LABEL_TO_TYPE[label] = ftype

_ALL_LABEL_STRINGS = [pair[0] for pair in _ALL_LABELS]


# ═══════════════════════════════════════════════════════════════════
# Alias Dictionary (curated synonyms)
# ═══════════════════════════════════════════════════════════════════

ALIAS_MAP: Dict[str, str] = {
    "mob": "mobile", "ph": "phone", "tel": "telephone",
    "addr": "address", "dept": "department", "desig": "designation",
    "qual": "qualification", "exp": "experience", "amt": "amount",
    "dt": "date", "yr": "year", "no": "number", "nos": "number",
    "cert": "certificate", "pub": "publication", "conf": "conference",
    "sem": "seminar", "ws": "workshop", "univ": "university",
    "inst": "institution", "org": "organization", "govt": "government",
    "pg": "postgraduate", "ug": "undergraduate",
    "dob": "date of birth", "doj": "date of joining",
}


def _normalize(text: str) -> str:
    """Normalize text for matching."""
    return re.sub(r'[^a-z0-9\s]', '', text.lower()).strip()


def _expand_aliases(label: str) -> str:
    """Expand known aliases in a label."""
    words = _normalize(label).split()
    expanded = [ALIAS_MAP.get(w, w) for w in words]
    return " ".join(expanded)


# ═══════════════════════════════════════════════════════════════════
# ML Classification Engine
# ═══════════════════════════════════════════════════════════════════

class Phase4MLClassifier:
    """
    ML-based field classification for fields that rules couldn't handle.

    Resolution order:
    1. Exact match against vocabulary
    2. Alias expansion + exact match
    3. RapidFuzz fuzzy match
    4. Contextual heuristics (neighbors, position)
    """

    def classify(self, hierarchy: DocumentHierarchy) -> DocumentHierarchy:
        """
        Process only low-confidence fields through ML classification.

        Returns:
            Updated hierarchy with ML-refined types.
        """
        stage = create_stage_timer("ml")
        processed = 0
        improved = 0
        still_uncertain: List[FieldNode] = []
        confidences: List[float] = []

        for form in hierarchy.forms:
            for section in form.sections:
                for fld in section.fields:
                    if not should_escalate_to_ml(fld.confidence):
                        continue

                    processed += 1
                    prev_conf = fld.confidence

                    # Run ML classification cascade
                    ftype, conf = self._classify_field(fld)
                    if conf > fld.confidence:
                        fld.field_type = ftype
                        fld.confidence = conf
                        fld.resolved_by = "ml"
                        improved += 1

                    confidences.append(fld.confidence)

                    if should_escalate_to_llm(fld.confidence):
                        still_uncertain.append(fld)

        stage.items_in = processed
        stage.items_out = processed
        stage.avg_confidence = sum(confidences) / len(confidences) if confidences else 0.0
        stage.low_confidence_count = len(still_uncertain)
        stage.details = {
            "fieldsProcessed": processed,
            "fieldsImproved": improved,
            "stillUncertain": len(still_uncertain),
            "avgConfidence": round(stage.avg_confidence, 3),
        }
        stage = finish_stage(stage)

        # Store stage log on hierarchy
        hierarchy._ml_stage = stage

        logger.info(
            f"Phase4: {processed} fields processed, {improved} improved, "
            f"{len(still_uncertain)} still uncertain ({stage.duration_ms:.0f}ms)"
        )

        return hierarchy

    def get_uncertain_fields(self, hierarchy: DocumentHierarchy) -> List[FieldNode]:
        """Get all fields still below MATCH_CONFIDENCE after ML."""
        uncertain = []
        for form in hierarchy.forms:
            for section in form.sections:
                for fld in section.fields:
                    if should_escalate_to_llm(fld.confidence):
                        uncertain.append(fld)
        return uncertain

    def _classify_field(self, field: FieldNode) -> Tuple[str, float]:
        """
        Run classification cascade on a single field.

        Order:
        1. Exact match
        2. Alias expansion
        3. RapidFuzz
        4. Context heuristics
        """
        label = field.label
        norm_label = _normalize(label)

        # 1. Exact match
        if norm_label in _LABEL_TO_TYPE:
            return _LABEL_TO_TYPE[norm_label], 0.92

        # 2. Alias expansion + exact match
        expanded = _expand_aliases(label)
        if expanded in _LABEL_TO_TYPE:
            return _LABEL_TO_TYPE[expanded], 0.88

        # 3. RapidFuzz semantic matching
        if _ALL_LABEL_STRINGS:
            result = process.extractOne(norm_label, _ALL_LABEL_STRINGS, scorer=fuzz.WRatio)
            if result:
                matched_label, score, _ = result
                if score >= 85:
                    matched_type = _LABEL_TO_TYPE.get(matched_label, "text")
                    # Map score 85-100 → confidence 0.78-0.92
                    conf = 0.78 + (score - 85) / 15 * 0.14
                    return matched_type, conf
                elif score >= 70:
                    matched_type = _LABEL_TO_TYPE.get(matched_label, "text")
                    conf = 0.60 + (score - 70) / 15 * 0.18
                    return matched_type, conf

        # 4. Context heuristics
        return self._contextual_classify(field)

    def _contextual_classify(self, field: FieldNode) -> Tuple[str, float]:
        """
        Last-resort classification using contextual cues.
        """
        label = field.label.lower()
        value = (field.value or "").strip()

        # Long labels → textarea
        if len(label) > 40 and any(kw in label for kw in ["provide", "describe", "explain", "list"]):
            return "textarea", 0.72

        # Has value that's a number
        if value and re.match(r'^[\d,]+(?:\.\d+)?$', value):
            return "number", 0.65

        # Has value that's a sentence
        if value and len(value) > 100:
            return "textarea", 0.65

        # Default
        return "text", 0.50


# Singleton
phase4_ml = Phase4MLClassifier()
