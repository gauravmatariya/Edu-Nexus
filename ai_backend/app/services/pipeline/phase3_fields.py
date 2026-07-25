"""
Phase 3 — Field Detection (Deterministic Rules)
=================================================
Detect field types using explicit regex, format patterns, positional cues,
and control-type signatures. NOT LLM inference.

Each rule is independently unit-testable and returns type + confidence.
Fields below PARSER_CONFIDENCE are flagged for Phase 4 ML.
"""

import re
import logging
from typing import Dict, Any, List, Tuple, Optional

from app.services.pipeline.phase2_structure import DocumentHierarchy, FieldNode
from app.services.pipeline.confidence import should_escalate_to_ml
from app.services.pipeline.pipeline_logger import StageLog, create_stage_timer, finish_stage

logger = logging.getLogger("ai_backend.pipeline.phase3")


# ═══════════════════════════════════════════════════════════════════
# Field Type Detection Rules
# ═══════════════════════════════════════════════════════════════════
# Each rule: (label_regex | value_regex, inferred_type, confidence)
# Ordered by specificity — first match wins within a category.

# Detect by VALUE pattern
VALUE_RULES: List[Tuple[re.Pattern, str, float]] = [
    # Email
    (re.compile(r'^[a-zA-Z0-9_.+\-]+@[a-zA-Z0-9\-]+\.[a-zA-Z]{2,}$'), "email", 0.98),
    # URL
    (re.compile(r'^https?://\S+', re.I), "url", 0.95),
    (re.compile(r'^www\.\S+', re.I), "url", 0.90),
    # Phone (Indian and international)
    (re.compile(r'^[+]?91[\s\-]?\d{10}$'), "tel", 0.95),
    (re.compile(r'^[+]?\d[\d\s\-\(\)]{7,15}$'), "tel", 0.85),
    # Date patterns
    (re.compile(r'^\d{1,2}[/\-\.]\d{1,2}[/\-\.]\d{2,4}$'), "date", 0.95),
    (re.compile(r'^\d{4}[/\-\.]\d{1,2}[/\-\.]\d{1,2}$'), "date", 0.95),
    (re.compile(r'^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*[\s\-,]+\d{1,2}[\s\-,]+\d{4}$', re.I), "date", 0.92),
    # Year
    (re.compile(r'^(?:19|20)\d{2}$'), "year", 0.88),
    (re.compile(r'^(?:19|20)\d{2}\s*[-–—to]+\s*(?:19|20)\d{2}$'), "year", 0.90),
    # Currency (INR)
    (re.compile(r'^[₹Rs\.INR\$USD€]+\s*[\d,]+(?:\.\d{1,2})?$', re.I), "currency", 0.93),
    (re.compile(r'^[\d,]+(?:\.\d{1,2})?\s*(?:lakhs?|crores?|INR|Rs\.?)$', re.I), "currency", 0.90),
    # Percentage
    (re.compile(r'^\d+(?:\.\d+)?\s*%$'), "number", 0.88),
    # Pure number
    (re.compile(r'^\d{1,10}$'), "number", 0.70),
    # Yes/No
    (re.compile(r'^(?:Yes|No)(?:\s*[/\\|,]\s*(?:Yes|No))?$', re.I), "checkbox", 0.92),
    # Boolean
    (re.compile(r'^(?:True|False)$', re.I), "checkbox", 0.88),
]

# Detect by LABEL pattern
LABEL_RULES: List[Tuple[re.Pattern, str, float]] = [
    # ── Email ──
    (re.compile(r'(?:e[\s\-]?mail|email\s+(?:id|address))', re.I), "email", 0.95),
    # ── Phone ──
    (re.compile(r'(?:phone|mobile|cell|contact\s+no|tel(?:ephone)?|whatsapp)', re.I), "tel", 0.93),
    (re.compile(r'(?:fax|landline)', re.I), "tel", 0.88),
    # ── Date ──
    (re.compile(r'(?:date\s+of\s+(?:birth|joining|appointment|retirement|completion|submission|starting|registration|award|publication))', re.I), "date", 0.95),
    (re.compile(r'(?:^date$|from\s+date|to\s+date|start\s+date|end\s+date|valid\s+(?:from|till|until|upto))', re.I), "date", 0.92),
    (re.compile(r'(?:DOB|d\.o\.b|birth\s+date)', re.I), "date", 0.95),
    (re.compile(r'(?:year\s+of\s+|academic\s+year|session|batch|passing\s+year)', re.I), "year", 0.90),
    # ── Number ──
    (re.compile(r'(?:number\s+of|total\s+(?:no|number|count)|count|quantity|no\.\s+of|sr\.?\s*no|sl\.?\s*no|s\.?\s*no)', re.I), "number", 0.88),
    (re.compile(r'(?:percentage|marks\s+obtained|score|CGPA|GPA|grade\s+point|rating)', re.I), "number", 0.88),
    (re.compile(r'(?:duration|experience\s+(?:in\s+)?years|years?\s+of\s+experience)', re.I), "number", 0.85),
    (re.compile(r'(?:age|weight|height|area|enrollment|enrolment|roll\s+no|registration\s+no)', re.I), "number", 0.85),
    (re.compile(r'(?:Aadhar|Aadhaar|PAN|GSTIN|UDISE|AISHE)', re.I), "text", 0.90),
    # ── Currency ──
    (re.compile(r'(?:amount|salary|stipend|fee|fund|grant|budget|expenditure|income|revenue|cost|price|prize\s+money)', re.I), "currency", 0.90),
    (re.compile(r'(?:Rs\.?|INR|₹|\$|USD|sanctioned\s+amount|funding\s+amount)', re.I), "currency", 0.92),
    # ── Select / Dropdown ──
    (re.compile(r'(?:select|choose|category|type\s+of|department|designation|gender|blood\s+group|caste|religion|nationality|community|state|district|course|programme|branch|semester|division)', re.I), "select", 0.80),
    (re.compile(r'(?:level\s+of|mode\s+of|status\s+of|nature\s+of|scale\s+of)', re.I), "select", 0.78),
    # ── Checkbox ──
    (re.compile(r'(?:whether|is\s+it|do\s+you|have\s+you|are\s+you|if\s+yes|if\s+applicable|tick|check|approved|approved\?|eligible)', re.I), "checkbox", 0.88),
    (re.compile(r'(?:yes\s*/\s*no|Y\s*/\s*N)', re.I), "checkbox", 0.92),
    # ── Textarea ──
    (re.compile(r'(?:description|remarks|comments|summary|abstract|objectives?|brief|overview|details\s+of|provide\s+details|explain|elaborate|specify|note|observations?)', re.I), "textarea", 0.88),
    (re.compile(r'(?:address|permanent\s+address|correspondence\s+address|postal\s+address|residential\s+address)', re.I), "textarea", 0.85),
    (re.compile(r'(?:achievements?|contributions?|innovations?|scope|methodology|outcome|impact|future\s+plan)', re.I), "textarea", 0.82),
    (re.compile(r'(?:title\s+of\s+(?:paper|thesis|project|book)|name\s+of\s+(?:journal|conference|seminar|workshop|scheme|programme|college|university|institution|company|organization|supervisor|guide))', re.I), "text", 0.88),
    # ── Signature ──
    (re.compile(r'(?:signature|sign(?:ed)?(?:\s+by)?|authorized\s+by|countersigned|verified\s+by|approved\s+by\s+sign)', re.I), "signature", 0.92),
    # ── File upload ──
    (re.compile(r'(?:upload|attach|attachment|document\s+(?:upload|attach)|photo(?:graph)?|passport\s+(?:size\s+)?photo|resume|CV|certificate|proof|evidence|supporting\s+document)', re.I), "file", 0.90),
    # ── URL ──
    (re.compile(r'(?:website|web\s+link|URL|link|DOI|ORCID|Google\s+Scholar|Scopus\s+ID|Researcher\s+ID|homepage)', re.I), "url", 0.90),
    # ── Name-type ──
    (re.compile(r'(?:^name$|full\s+name|first\s+name|last\s+name|surname|father|mother|spouse|guardian|employee\s+name|faculty\s+name|student\s+name)', re.I), "text", 0.92),
    # ── Qualification ──
    (re.compile(r'(?:qualification|degree|specialization|discipline|stream|subject|major)', re.I), "text", 0.85),
    # ── ISBN / ISSN ──
    (re.compile(r'(?:ISBN|ISSN|DOI|patent\s+(?:no|number))', re.I), "text", 0.90),
]


# ═══════════════════════════════════════════════════════════════════
# Required Field Detection
# ═══════════════════════════════════════════════════════════════════

_REQUIRED_KEYWORDS = re.compile(
    r'(?:required|mandatory|compulsory|\*$|^\*|\(required\)|\(mandatory\))',
    re.I
)


def _detect_required(label: str) -> bool:
    """Detect if a field is required from label cues."""
    return bool(_REQUIRED_KEYWORDS.search(label))


# ═══════════════════════════════════════════════════════════════════
# Options Detection
# ═══════════════════════════════════════════════════════════════════

def _detect_options(value: str, label: str = "") -> List[str]:
    """Detect options for select/radio/checkbox fields from value or label."""
    if not value:
        return []

    # "Yes / No" or "Yes/No"
    if re.match(r'(?i)^(yes|no)\s*[/\\|,]\s*(yes|no)$', value):
        return ["Yes", "No"]

    # Slash-separated options: "Option1 / Option2 / Option3"
    if "/" in value:
        parts = [p.strip() for p in value.split("/") if p.strip()]
        if 2 <= len(parts) <= 10 and all(len(p) < 40 for p in parts):
            return parts

    # Comma-separated if looks like options (all short)
    if "," in value:
        parts = [p.strip() for p in value.split(",") if p.strip()]
        if 2 <= len(parts) <= 10 and all(len(p) < 40 for p in parts):
            return parts

    # Gender-specific
    if re.match(r'(?i)^(?:male|female|other|transgender)(?:\s*[/,]\s*(?:male|female|other|transgender))*$', value):
        return ["Male", "Female", "Other"]

    return []


# ═══════════════════════════════════════════════════════════════════
# Phase 3: Main Field Detector
# ═══════════════════════════════════════════════════════════════════

class Phase3FieldDetector:
    """
    Apply deterministic rules to every field in the hierarchy.
    Returns updated hierarchy with types and confidence scores.
    Fields below PARSER_CONFIDENCE are flagged for Phase 4 ML.
    """

    def detect(self, hierarchy: DocumentHierarchy) -> DocumentHierarchy:
        """
        Apply field detection rules to all fields.

        Returns:
            Updated hierarchy with field types and confidence scores.
        """
        stage = create_stage_timer("fields")
        total_fields = 0
        low_confidence_fields = 0
        confidences: List[float] = []

        for form in hierarchy.forms:
            for section in form.sections:
                for fld in section.fields:
                    total_fields += 1

                    # Skip fields already confidently typed (e.g. PDF widgets, checkboxes)
                    if fld.confidence >= 0.8:
                        confidences.append(fld.confidence)
                        continue

                    # Run detection
                    detected_type, conf = self._detect_field_type(fld.label, fld.value)
                    fld.field_type = detected_type
                    fld.confidence = conf
                    fld.resolved_by = "code"
                    confidences.append(conf)

                    # Required detection
                    if _detect_required(fld.label):
                        fld.required = True

                    # Options detection
                    if detected_type in ("select", "radio", "checkbox"):
                        opts = _detect_options(fld.value, fld.label)
                        if opts:
                            fld.options = opts

                    # Flag for ML if low confidence
                    if should_escalate_to_ml(conf):
                        low_confidence_fields += 1

        stage.items_in = total_fields
        stage.items_out = total_fields
        stage.avg_confidence = sum(confidences) / len(confidences) if confidences else 0.0
        stage.low_confidence_count = low_confidence_fields
        stage.details = {
            "fieldsDetected": total_fields,
            "avgConfidence": round(stage.avg_confidence, 3),
            "lowConfidenceCount": low_confidence_fields,
        }
        stage = finish_stage(stage)
        hierarchy.stage_log = stage if not hierarchy.stage_log else hierarchy.stage_log

        # Store the fields stage log on the hierarchy for pipeline logger
        hierarchy._fields_stage = stage

        logger.info(
            f"Phase3: {total_fields} fields typed, avg confidence {stage.avg_confidence:.2f}, "
            f"{low_confidence_fields} flagged for ML ({stage.duration_ms:.0f}ms)"
        )

        return hierarchy

    def _detect_field_type(self, label: str, value: str) -> Tuple[str, float]:
        """
        Detect field type and confidence from label + value.
        Tries value rules first (more specific), then label rules.
        Returns (type, confidence).
        """
        best_type = "text"
        best_conf = 0.5  # Default for unclassified

        # 1. Value-based detection (if value exists)
        if value and value.strip():
            for pattern, ftype, conf in VALUE_RULES:
                if pattern.search(value.strip()):
                    if conf > best_conf:
                        best_type = ftype
                        best_conf = conf
                    break  # First match wins

        # 2. Label-based detection (always check even if value matched)
        if label:
            for pattern, ftype, conf in LABEL_RULES:
                if pattern.search(label):
                    # Label match can override value match if higher confidence
                    if conf > best_conf:
                        best_type = ftype
                        best_conf = conf
                    break  # First match wins

        # 3. Fallback heuristics
        if best_conf <= 0.5:
            # Long value → textarea
            if value and len(value) > 200:
                best_type = "textarea"
                best_conf = 0.72
            # Short label that looks like a standard field
            elif label and len(label) < 30:
                best_conf = 0.55  # Low but not uncertain

        return best_type, best_conf


# Singleton
phase3_fields = Phase3FieldDetector()
