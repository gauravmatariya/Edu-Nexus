"""
FieldFilterStage — Phase 2 Document Intelligence Engine
=========================================================
Semantic filter that removes non-genuine fields from the hierarchy
before they reach the ModuleGenerationStage.

Filter rules applied:
1. Serial number columns (is_serial_number=True) — always dropped
2. Formula error values (#REF!, #N/A, etc.) — dropped
3. Pure numeric field names (Sr.No artifacts) — dropped
4. Field name length < 2 — dropped
5. Decorative label patterns (page, note, instructions, etc.) — dropped
6. "From / To" date-range labels — split into two fields
7. Section title bleed (field name == parent module name) — dropped
8. Intra-section duplicates — keep highest-confidence instance
9. Cross-module same-name fields — both kept (independent modules)
"""

import re
from typing import Set, Tuple
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.field_filter")

# ─────────────────────────────────────────────────────────────────────────────
# Filter pattern sets
# ─────────────────────────────────────────────────────────────────────────────

# Exact labels that are never genuine fields
DECORATIVE_LABELS: Set[str] = {
    "proof document", "supporting document", "attach document",
    "instructions", "note", "notes", "legend", "key",
    "guidelines", "format", "template", "report format",
    "to be filled", "fill in", "please fill", "use separate",
    "as applicable", "if applicable", "not applicable", "na",
    "page", "page no", "date of report", "prepared by", "approved by",
    "checked by", "verified by", "signature", "seal", "stamp",
    "authorized signatory", "signature of head", "signature of principal",
    "counter signature", "office seal", "official seal",
    "enclosure", "enclosures", "annexure", "annexures",
    "attach", "attached", "attachment", "attachments",
    "total", "grand total", "sub total", "subtotal", "sum",
    "average", "avg", "mean", "min", "max", "count",
}

# Excel formula error strings
FORMULA_ERRORS: Set[str] = {"#REF!", "#N/A", "#DIV/0!", "#VALUE!", "#NAME?", "#NULL!", "#NUM!"}

# Serial number patterns (duplicated from spreadsheet parser for self-contained use)
SERIAL_COMPACT_PATTERNS: Set[str] = {
    "srno", "sno", "slno", "no", "sr", "sl", "index", "seq",
    "serial", "srl", "rowno", "entryno", "item",
}

# Date-range split patterns
DATE_RANGE_PATTERNS = [
    re.compile(r"from\s*/\s*to", re.IGNORECASE),
    re.compile(r"from\s*-\s*to", re.IGNORECASE),
    re.compile(r"start\s*/\s*end", re.IGNORECASE),
    re.compile(r"from\s*&\s*to", re.IGNORECASE),
]


def _normalize_name(text: str) -> str:
    """Strip punctuation and lowercase for comparison."""
    return re.sub(r"[^\w\s]", "", text.lower()).strip()


def _is_serial_field(name: str) -> bool:
    """Check if a field name is a serial number column."""
    norm = _normalize_name(name)
    compact = norm.replace(" ", "").replace(".", "")
    if compact in SERIAL_COMPACT_PATTERNS:
        return True
    if re.match(r"^\d+$", norm):
        return True
    return False


def _is_decorative_field(name: str) -> bool:
    """Check if a field name matches a known non-genuine decorative pattern."""
    norm = _normalize_name(name)
    return norm in DECORATIVE_LABELS


def _is_formula_error_field(name: str) -> bool:
    """Check if the field name itself is a formula error value."""
    return name.strip() in FORMULA_ERRORS


def _is_date_range(name: str) -> bool:
    """Check if the field name is a date-range that should be split."""
    for pattern in DATE_RANGE_PATTERNS:
        if pattern.search(name):
            return True
    return False


def _split_date_range(node: DocumentNode) -> Tuple[DocumentNode, DocumentNode]:
    """
    Split a 'From / To' label node into two separate LABEL nodes.
    The source_ref of both is inherited from the original node.
    """
    from_node = DocumentNode(
        node_type=node.node_type,
        text="From:",
        layout=node.layout,
        metadata={**node.metadata, "splitFrom": node.node_id},
        source_ref=node.source_ref,
        confidence=node.confidence,
    )
    to_node = DocumentNode(
        node_type=node.node_type,
        text="To:",
        layout=node.layout,
        metadata={**node.metadata, "splitFrom": node.node_id},
        source_ref=node.source_ref,
        confidence=node.confidence,
    )
    return from_node, to_node


class FieldFilterStage(PipelineStage):
    """
    Stage: Semantic Field Filter (Phase 2).

    Inserted between FieldDetectionStage and ModuleGenerationStage.
    Cleans the hierarchy to remove noise, serial columns, decorative labels,
    duplicates, and section-title bleed before module generation.
    """

    @property
    def stage_name(self) -> str:
        return "FieldFilter"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.warnings.append("FieldFilter: No root node, skipping.")
            return context

        # Collect all module names for bleed detection
        module_names = self._collect_module_names(context.root_node)

        filtered_count = 0
        split_count = 0

        def apply_filter(node: DocumentNode, parent_module_name: str = ""):
            nonlocal filtered_count, split_count

            # Track current module name for bleed detection
            current_module = parent_module_name
            if node.node_type == "MODULE":
                current_module = _normalize_name(node.text)

            if node.node_type == "SECTION":
                new_children = []
                # Track seen field names within this section scope
                seen_in_section: dict = {}  # norm_name → confidence

                for child in node.children:
                    if child.node_type != "FIELD":
                        new_children.append(child)
                        continue

                    field_name = child.text.strip()
                    norm = _normalize_name(field_name)

                    # ── Rule 1: Serial number columns ──
                    if child.is_serial_number or _is_serial_field(field_name):
                        logger.debug(f"FieldFilter: Dropped serial field '{field_name}'")
                        filtered_count += 1
                        continue

                    # ── Rule 2: Formula errors ──
                    if _is_formula_error_field(field_name):
                        logger.debug(f"FieldFilter: Dropped formula error field '{field_name}'")
                        filtered_count += 1
                        continue

                    # ── Rule 3: Pure numeric ──
                    try:
                        float(norm.replace(",", ""))
                        logger.debug(f"FieldFilter: Dropped numeric field '{field_name}'")
                        filtered_count += 1
                        continue
                    except ValueError:
                        pass

                    # ── Rule 4: Name too short ──
                    if len(norm) < 2:
                        filtered_count += 1
                        continue

                    # ── Rule 5: Decorative label ──
                    if _is_decorative_field(field_name):
                        logger.debug(f"FieldFilter: Dropped decorative field '{field_name}'")
                        filtered_count += 1
                        continue

                    # ── Rule 6: Date-range split ──
                    if _is_date_range(field_name):
                        from_node, to_node = _split_date_range(child)
                        new_children.extend([from_node, to_node])
                        split_count += 1
                        continue

                    # ── Rule 7: Section title bleed ──
                    if current_module and norm == current_module:
                        logger.debug(f"FieldFilter: Dropped title-bleed field '{field_name}'")
                        filtered_count += 1
                        continue

                    # ── Rule 8: Intra-section duplicate ──
                    field_conf = child.metadata.get("confidence", 70.0)
                    if norm in seen_in_section:
                        existing_conf = seen_in_section[norm]
                        if field_conf <= existing_conf:
                            logger.debug(f"FieldFilter: Dropped duplicate field '{field_name}'")
                            filtered_count += 1
                            continue
                        else:
                            # New one is higher confidence — remove old one
                            new_children = [
                                c for c in new_children
                                if not (c.node_type == "FIELD" and _normalize_name(c.text) == norm)
                            ]
                            filtered_count += 1

                    seen_in_section[norm] = field_conf
                    new_children.append(child)

                node.children = new_children

            # Recurse into children
            for child in list(node.children):
                apply_filter(child, current_module)

        apply_filter(context.root_node)

        logger.info(
            f"FieldFilter: Removed {filtered_count} noise field(s), "
            f"split {split_count} date-range field(s)."
        )
        result.metadata["field_filter"] = {
            "removed": filtered_count,
            "split": split_count,
        }
        return context

    def _collect_module_names(self, root: DocumentNode) -> Set[str]:
        """Collect all module names for section-title bleed detection."""
        names = set()

        def traverse(node: DocumentNode):
            if node.node_type == "MODULE":
                names.add(_normalize_name(node.text))
            for child in node.children:
                traverse(child)

        traverse(root)
        return names
