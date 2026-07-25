"""
Phase 2 — Document Structure Engine (Code Only)
=================================================
Builds the Collection → Forms → Sections → Groups → Fields hierarchy
purely from Phase 1 output. No LLM calls.

Every node retains a sourceRef pointing back to its Phase 1 block.
"""

import re
import uuid
import logging
from typing import Dict, Any, List, Optional
from dataclasses import dataclass, field

from app.services.pipeline.phase1_parser import (
    ParsedDocument, DocumentBlock,
    BLOCK_HEADING, BLOCK_FIELD_LABEL, BLOCK_TABLE,
    BLOCK_CHECKBOX, BLOCK_FORM_MARKER, BLOCK_FIELD_INPUT,
    BLOCK_LIST, BLOCK_PARAGRAPH,
)
from app.services.pipeline.pipeline_logger import StageLog, create_stage_timer, finish_stage

logger = logging.getLogger("ai_backend.pipeline.phase2")


# ═══════════════════════════════════════════════════════════════════
# Hierarchy Nodes
# ═══════════════════════════════════════════════════════════════════

@dataclass
class FieldNode:
    """A detected field within a section/group."""
    field_id: str = ""
    label: str = ""
    value: str = ""
    field_type: str = "text"  # Will be refined in Phase 3
    required: bool = False
    confidence: float = 0.0
    resolved_by: str = "code"  # "code" | "ml" | "llm"
    source_ref: Dict[str, Any] = field(default_factory=dict)
    options: List[str] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        d = {
            "id": self.field_id,
            "name": _to_camel_case(self.label),
            "label": self.label,
            "type": self.field_type,
            "required": self.required,
            "confidence": round(self.confidence, 3),
            "resolvedBy": self.resolved_by,
            "sourceRef": self.source_ref,
        }
        if self.value:
            d["value"] = self.value
        if self.options:
            d["options"] = self.options
        return d


@dataclass
class SectionNode:
    """A section within a form."""
    title: str = ""
    fields: List[FieldNode] = field(default_factory=list)
    source_ref: Dict[str, Any] = field(default_factory=dict)


@dataclass
class FormNode:
    """A form (module) within the document."""
    form_id: str = ""
    name: str = ""
    icon: str = "📋"
    sections: List[SectionNode] = field(default_factory=list)
    source_ref: Dict[str, Any] = field(default_factory=dict)
    metadata: Dict[str, Any] = field(default_factory=dict)

    @property
    def all_fields(self) -> List[FieldNode]:
        """Flatten all fields across sections."""
        result = []
        for sec in self.sections:
            result.extend(sec.fields)
        return result


@dataclass
class DocumentHierarchy:
    """The complete Collection → Forms → Sections → Fields tree."""
    collection_name: str = ""
    forms: List[FormNode] = field(default_factory=list)
    stage_log: Optional[StageLog] = None

    @property
    def total_fields(self) -> int:
        return sum(len(f.all_fields) for f in self.forms)

    @property
    def total_forms(self) -> int:
        return len(self.forms)


# ═══════════════════════════════════════════════════════════════════
# Icon Registry
# ═══════════════════════════════════════════════════════════════════

_ICON_MAP = {
    "personal": "👤", "contact": "📞", "education": "🎓", "experience": "💼",
    "publication": "📝", "research": "🔬", "project": "📊", "patent": "⚙️",
    "award": "🏆", "certification": "📜", "seminar": "🎤", "workshop": "🔧",
    "fdp": "📚", "teaching": "🏫", "phd": "🎓", "guidance": "🧭",
    "placement": "📈", "infrastructure": "🏗️", "laboratory": "🧪",
    "library": "📖", "finance": "💰", "hostel": "🏠", "scholarship": "🎁",
    "alumni": "🤝", "event": "🎉", "sport": "⚽", "nss": "🤲", "ncc": "🎖️",
    "examination": "📋", "attendance": "✅", "accreditation": "🏅",
    "governance": "🏛️", "feedback": "💬", "extension": "🌍", "best practice": "⭐",
    "grant": "💸", "mou": "🤝", "collaboration": "🤝", "industry": "🏭",
}


def _icon_for_name(name: str) -> str:
    """Pick an icon based on keyword match in the form name."""
    lower = name.lower()
    for keyword, icon in _ICON_MAP.items():
        if keyword in lower:
            return icon
    return "📋"


# ═══════════════════════════════════════════════════════════════════
# Structure Engine
# ═══════════════════════════════════════════════════════════════════

class Phase2StructureEngine:
    """
    Build document hierarchy purely from Phase 1 classified blocks.
    No LLM calls — rule-based inference only.
    """

    def build(self, parsed_doc: ParsedDocument) -> DocumentHierarchy:
        """
        Build hierarchy from parsed document.

        Rules:
        - FORM_MARKER → new Form
        - H1 heading → new Form (if no FORM_MARKERs exist)
        - H2 heading → new Section
        - H3 heading → sub-section (appended to current section name)
        - FIELD_LABEL → new Field in current section
        - CHECKBOX → checkbox field
        - TABLE → table field or repeating group
        - FIELD_INPUT (PDF widget) → field
        - Spreadsheet sheets → each sheet = form (via metadata)
        """
        stage = create_stage_timer("structure")

        blocks = parsed_doc.blocks
        hierarchy = DocumentHierarchy(
            collection_name=self._derive_collection_name(parsed_doc),
        )

        if not blocks:
            stage = finish_stage(stage)
            hierarchy.stage_log = stage
            return hierarchy

        # Check strategy: do we have explicit FORM markers?
        has_form_markers = any(b.block_type == BLOCK_FORM_MARKER for b in blocks)

        # Choose the appropriate builder
        if has_form_markers:
            hierarchy.forms = self._build_from_markers(blocks)
        else:
            hierarchy.forms = self._build_from_headings(blocks)

        # Handle edge case: no forms detected at all
        if not hierarchy.forms:
            hierarchy.forms = self._build_single_form(blocks, parsed_doc.file_name)

        # Assign IDs and icons
        seen_names = set()
        for form in hierarchy.forms:
            form.form_id = str(uuid.uuid4())
            form.icon = _icon_for_name(form.name)
            # Deduplicate names
            orig_name = form.name
            counter = 2
            while form.name in seen_names:
                form.name = f"{orig_name} {counter}"
                counter += 1
            seen_names.add(form.name)
            # Assign field IDs
            for section in form.sections:
                for fld in section.fields:
                    fld.field_id = str(uuid.uuid4())

        stage.items_out = len(hierarchy.forms)
        stage.details = {
            "formsDetected": len(hierarchy.forms),
            "totalFields": hierarchy.total_fields,
            "strategy": "markers" if has_form_markers else "headings",
        }
        stage = finish_stage(stage)
        hierarchy.stage_log = stage

        logger.info(
            f"Phase2: {len(hierarchy.forms)} forms, {hierarchy.total_fields} fields "
            f"(strategy={stage.details['strategy']}, {stage.duration_ms:.0f}ms)"
        )

        # Per-form debug log
        for i, form in enumerate(hierarchy.forms):
            field_count = len(form.all_fields)
            section_count = len(form.sections)
            if field_count == 0:
                logger.warning(
                    f"Phase2: Form {i+1} '{form.name}' has 0 fields "
                    f"({section_count} sections)"
                )
            else:
                logger.debug(
                    f"Phase2: Form {i+1} '{form.name}': "
                    f"{field_count} fields, {section_count} sections"
                )

        return hierarchy

    # ─── Strategy: Build from FORM markers ─────────────────────

    def _build_from_markers(self, blocks: List[DocumentBlock]) -> List[FormNode]:
        """Build forms from explicit === FORM: ... === markers."""
        forms: List[FormNode] = []
        current_form: Optional[FormNode] = None
        current_section: Optional[SectionNode] = None

        for block in blocks:
            if block.block_type == BLOCK_FORM_MARKER:
                # Start new form
                if current_form:
                    if current_section:
                        current_form.sections.append(current_section)
                    forms.append(current_form)
                current_form = FormNode(
                    name=self._clean_heading(block.content),
                    source_ref=block.position,
                )
                current_section = SectionNode(title="Main", source_ref=block.position)

            elif current_form:
                if block.block_type == BLOCK_HEADING:
                    # Sub-section within form
                    if current_section:
                        current_form.sections.append(current_section)
                    current_section = SectionNode(
                        title=self._clean_heading(block.content),
                        source_ref=block.position,
                    )
                else:
                    if current_section is None:
                        current_section = SectionNode(title="Main")
                    self._add_block_as_field(block, current_section)

        # Flush last form
        if current_form:
            if current_section:
                current_form.sections.append(current_section)
            forms.append(current_form)

        return forms

    # ─── Strategy: Build from headings ──────────────────────────

    def _build_from_headings(self, blocks: List[DocumentBlock]) -> List[FormNode]:
        """Build forms from heading hierarchy (H1=form, H2=section, H3=group)."""
        forms: List[FormNode] = []
        current_form: Optional[FormNode] = None
        current_section: Optional[SectionNode] = None

        for block in blocks:
            if block.block_type == BLOCK_HEADING and block.level == 1:
                # H1 → new form
                if current_form:
                    if current_section and current_section.fields:
                        current_form.sections.append(current_section)
                    forms.append(current_form)
                current_form = FormNode(
                    name=self._clean_heading(block.content),
                    source_ref=block.position,
                )
                current_section = SectionNode(title="Main", source_ref=block.position)

            elif block.block_type == BLOCK_HEADING and block.level == 2:
                # H2 → new section within form
                if current_form is None:
                    current_form = FormNode(
                        name=self._clean_heading(block.content),
                        source_ref=block.position,
                    )
                    current_section = SectionNode(title="Main", source_ref=block.position)
                else:
                    if current_section:
                        current_form.sections.append(current_section)
                    current_section = SectionNode(
                        title=self._clean_heading(block.content),
                        source_ref=block.position,
                    )

            elif block.block_type == BLOCK_HEADING and block.level == 3:
                # H3 → sub-group (we treat as a section too for simplicity)
                if current_form is None:
                    current_form = FormNode(name=self._clean_heading(block.content),
                                            source_ref=block.position)
                if current_section:
                    current_form.sections.append(current_section)
                current_section = SectionNode(
                    title=self._clean_heading(block.content),
                    source_ref=block.position,
                )

            else:
                # Non-heading block → field in current section
                if current_form is None:
                    current_form = FormNode(name="Document", source_ref=block.position)
                if current_section is None:
                    current_section = SectionNode(title="Main")
                self._add_block_as_field(block, current_section)

        # Flush last form
        if current_form:
            if current_section and current_section.fields:
                current_form.sections.append(current_section)
            forms.append(current_form)

        return forms

    # ─── Fallback: Single form ──────────────────────────────────

    def _build_single_form(self, blocks: List[DocumentBlock], file_name: str) -> List[FormNode]:
        """Build a single form from all blocks when no structure is detected."""
        form = FormNode(
            name=self._derive_form_name(file_name),
            source_ref={"line": 1},
        )
        section = SectionNode(title="Main")

        for block in blocks:
            self._add_block_as_field(block, section)

        if section.fields:
            form.sections.append(section)

        return [form]

    # ─── Block-to-field conversion ──────────────────────────────

    def _add_block_as_field(self, block: DocumentBlock, section: SectionNode):
        """Convert a non-heading block into a FieldNode and add to section."""
        if block.block_type == BLOCK_FIELD_LABEL:
            key = block.metadata.get("key", block.content)
            val = block.metadata.get("value", "")
            section.fields.append(FieldNode(
                label=key,
                value=val,
                field_type="text",  # Refined in Phase 3
                confidence=0.0,  # Set in Phase 3
                source_ref=block.position,
            ))
        elif block.block_type == BLOCK_CHECKBOX:
            section.fields.append(FieldNode(
                label=self._extract_checkbox_label(block.content),
                field_type="checkbox",
                confidence=0.85,
                resolved_by="code",
                source_ref=block.position,
            ))
        elif block.block_type == BLOCK_FIELD_INPUT:
            section.fields.append(FieldNode(
                label=block.content,
                field_type=block.metadata.get("widgetType", "text"),
                confidence=0.9,  # PDF widget = high confidence
                resolved_by="code",
                source_ref=block.position,
            ))
        elif block.block_type == BLOCK_TABLE:
            section.fields.append(FieldNode(
                label="Table Data",
                field_type="table",
                confidence=0.8,
                resolved_by="code",
                source_ref=block.position,
                metadata={"rawContent": block.content},
            ))
        elif block.block_type == BLOCK_LIST:
            section.fields.append(FieldNode(
                label=self._clean_list_item(block.content),
                field_type="text",
                confidence=0.0,  # Set in Phase 3
                source_ref=block.position,
            ))
        # Skip BLOCK_PARAGRAPH only if it's a real long sentence (>100 chars ending in period)
        elif block.block_type == BLOCK_PARAGRAPH:
            text = block.content.strip()
            # Accept short standalone text as a potential field
            if len(text) > 2 and len(text) < 80:
                section.fields.append(FieldNode(
                    label=text,
                    field_type="text",
                    confidence=0.0,  # Set in Phase 3
                    source_ref=block.position,
                ))
            # Long text = textarea field
            elif len(text) >= 80:
                section.fields.append(FieldNode(
                    label=text[:60],
                    value=text,
                    field_type="textarea",
                    confidence=0.5,
                    source_ref=block.position,
                ))

    # ─── Utilities ──────────────────────────────────────────────

    def _derive_collection_name(self, doc: ParsedDocument) -> str:
        """Derive a collection name from file name."""
        name = doc.file_name
        if name:
            clean = re.sub(r'\.[^.]+$', '', name)
            clean = re.sub(r'[_\-]+', ' ', clean).strip()
            if clean:
                return clean
        return "Document Collection"

    def _derive_form_name(self, file_name: str) -> str:
        if file_name:
            clean = re.sub(r'\.[^.]+$', '', file_name)
            clean = re.sub(r'[_\-]+', ' ', clean).strip()
            return clean[:50] if clean else "Document"
        return "Document"

    def _clean_heading(self, text: str) -> str:
        """Remove numbering and cleanup heading text."""
        clean = re.sub(r'^[\d\.IVX]+[\.\)]\s*', '', text).strip()
        clean = re.sub(r'[:–—\-]+$', '', clean).strip()
        clean = re.sub(r'^=+\s*FORM:\s*', '', clean).strip()
        clean = re.sub(r'\s*=+$', '', clean).strip()
        return clean[:60] if clean else text[:60]

    def _extract_checkbox_label(self, text: str) -> str:
        """Extract label text from checkbox content."""
        clean = re.sub(r'[☐☑✓✗□■◻◼\u2610\u2611\u2612]', '', text).strip()
        return clean if clean else "Checkbox"

    def _clean_list_item(self, text: str) -> str:
        """Clean a list item."""
        return re.sub(r'^[\s]*[•\-\*\u2022]\s+', '', text).strip()


def _to_camel_case(text: str) -> str:
    """Convert text to camelCase for field names."""
    clean = re.sub(r'[^a-zA-Z0-9\s]', '', text)
    words = clean.split()
    if not words:
        return "field"
    result = words[0].lower()
    for w in words[1:]:
        if w:
            result += w[0].upper() + w[1:].lower()
    if result and not result[0].isalpha():
        result = "f" + result
    return result[:40]


# Singleton
phase2_structure = Phase2StructureEngine()
