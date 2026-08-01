"""
ConfidenceValidatorStage — Phase 2 Document Intelligence Engine
================================================================
Evaluates confidence at every level of the hierarchy (Field → Section → Module)
and produces structured review flags for ambiguous or low-confidence detections.

Confidence tiers:
  HIGH   (≥ 0.85): auto-proceed, no flag
  MEDIUM (0.70–0.84): proceed with informational review flag
  LOW    (< 0.70): LLM escalation queued; blocking review flag

Review flags are stored in context.review_flags and returned in the API response.
The LLM escalation list is stored in context.global_metadata["llm_escalation_queue"].
"""

from typing import List, Dict, Any, Optional
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.confidence")

# ── Confidence thresholds ──
FIELD_HIGH_THRESHOLD = 0.85       # Auto-proceed
FIELD_MEDIUM_THRESHOLD = 0.70     # Informational flag
SECTION_HIGH_THRESHOLD = 0.80
SECTION_MEDIUM_THRESHOLD = 0.65
MODULE_HIGH_THRESHOLD = 0.75
MODULE_MINIMUM_THRESHOLD = 0.60   # Below this → entire module flagged for human review

# Header score → confidence mapping constant (matches spreadsheet parser)
HEADER_SCORE_MAX = 120.0


class ConfidenceValidatorStage(PipelineStage):
    """
    Stage: Confidence Validation + Review Flag Generation (Phase 2).

    Inserted after FieldFilterStage, before ModuleGenerationStage.
    Aggregates confidence bottom-up (field → section → module → collection)
    and emits structured review flags for any low-confidence entity.
    """

    @property
    def stage_name(self) -> str:
        return "ConfidenceValidator"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.warnings.append("ConfidenceValidator: No root node, skipping.")
            return context

        context.review_flags = []
        llm_queue: List[Dict[str, Any]] = []

        self._validate_node(context.root_node, context, llm_queue, result)

        if llm_queue:
            context.global_metadata["llm_escalation_queue"] = llm_queue
            logger.info(
                f"ConfidenceValidator: {len(llm_queue)} section(s) queued for LLM escalation."
            )

        high_flags = sum(1 for f in context.review_flags if f.get("severity") == "high")
        medium_flags = sum(1 for f in context.review_flags if f.get("severity") == "medium")

        logger.info(
            f"ConfidenceValidator: {len(context.review_flags)} flag(s) generated "
            f"({high_flags} high, {medium_flags} medium). "
            f"{len(llm_queue)} section(s) escalated to LLM."
        )

        result.metadata["confidence_summary"] = {
            "total_flags": len(context.review_flags),
            "high_severity": high_flags,
            "medium_severity": medium_flags,
            "llm_escalations": len(llm_queue),
        }
        return context

    # ─────────────────────────────────────────────────────────────────────────
    # Core validation traversal
    # ─────────────────────────────────────────────────────────────────────────
    def _validate_node(
        self,
        node: DocumentNode,
        context: PipelineContext,
        llm_queue: List[Dict[str, Any]],
        result: StageResult,
    ) -> float:
        """
        Recursively validate confidence. Returns the aggregated confidence
        of this node to enable bottom-up propagation.
        """
        if node.node_type == "FIELD":
            return self._validate_field(node, context)

        elif node.node_type == "SECTION":
            return self._validate_section(node, context, llm_queue, result)

        elif node.node_type == "MODULE":
            return self._validate_module(node, context, llm_queue, result)

        else:
            # Recurse and aggregate for COLLECTION, FORM, TABLE, etc.
            child_confidences = []
            for child in node.children:
                c = self._validate_node(child, context, llm_queue, result)
                if c > 0:
                    child_confidences.append(c)

            if child_confidences:
                agg = sum(child_confidences) / len(child_confidences)
                node.confidence = agg
                return agg
            return node.confidence

    def _validate_field(self, node: DocumentNode, context: PipelineContext) -> float:
        """Validate a single FIELD node and update its confidence."""
        raw_conf = node.metadata.get("confidence", 70.0)
        # Normalize: some stages store 0–100, others store 0.0–1.0
        if raw_conf > 1.0:
            raw_conf = raw_conf / 100.0
        node.confidence = raw_conf
        node.metadata["confidence"] = raw_conf
        return raw_conf

    def _validate_section(
        self,
        node: DocumentNode,
        context: PipelineContext,
        llm_queue: List[Dict[str, Any]],
        result: StageResult,
    ) -> float:
        """
        Validate a SECTION node.
        - Aggregates field confidences
        - Applies low-field-ratio penalty
        - Generates review flags
        - Queues for LLM escalation if below threshold
        """
        field_nodes = [c for c in node.children if c.node_type == "FIELD"]
        non_field_nodes = [c for c in node.children if c.node_type != "FIELD"]

        # Validate all children first
        for child in non_field_nodes:
            self._validate_node(child, context, llm_queue, result)

        if not field_nodes:
            node.confidence = 0.5
            return 0.5

        # Aggregate field confidences
        field_confs = [self._validate_field(f, context) for f in field_nodes]
        avg_conf = sum(field_confs) / len(field_confs)

        # Penalty for high ratio of low-confidence fields
        low_conf_fields = sum(1 for c in field_confs if c < FIELD_MEDIUM_THRESHOLD)
        low_ratio = low_conf_fields / len(field_confs)
        penalty = low_ratio * 0.15  # max 15% penalty

        # Bonus for having a well-detected header (from TABLE parent metadata)
        header_bonus = 0.0
        parent_table = self._find_ancestor(node, "TABLE")
        if parent_table:
            raw_score = parent_table.metadata.get("headerScore", 0)
            normalized_header_conf = min(1.0, max(0.0, raw_score) / HEADER_SCORE_MAX)
            header_bonus = (normalized_header_conf - 0.5) * 0.10  # ±5% max

        section_conf = max(0.0, min(1.0, avg_conf - penalty + header_bonus))
        node.confidence = section_conf
        node.metadata["confidence"] = section_conf

        # ── Generate review flags ──
        section_name = node.text or "Unnamed Section"
        source_ref = node.source_ref or {}

        if section_conf < FIELD_MEDIUM_THRESHOLD:
            # LOW confidence — LLM escalation
            reasons = self._explain_low_confidence(field_confs, field_nodes, parent_table)
            suggestions = self._generate_suggestions(field_nodes, parent_table)

            flag = {
                "level": "section",
                "name": section_name,
                "confidence": round(section_conf, 3),
                "severity": "high",
                "reason": "; ".join(reasons) if reasons else "Low overall confidence.",
                "suggestions": suggestions,
                "sourceRef": source_ref,
            }
            context.review_flags.append(flag)

            # Queue for LLM
            llm_queue.append({
                "section": section_name,
                "confidence": section_conf,
                "reason": flag["reason"],
                "headerCells": parent_table.metadata.get("headerCells", []) if parent_table else [],
                "sampleRows": self._extract_sample_rows(parent_table),
                "sourceRef": source_ref,
            })

        elif section_conf < SECTION_HIGH_THRESHOLD:
            # MEDIUM confidence — informational flag only
            context.review_flags.append({
                "level": "section",
                "name": section_name,
                "confidence": round(section_conf, 3),
                "severity": "medium",
                "reason": f"Section confidence is moderate ({section_conf:.0%}). Review recommended.",
                "suggestions": [],
                "sourceRef": source_ref,
            })

        return section_conf

    def _validate_module(
        self,
        node: DocumentNode,
        context: PipelineContext,
        llm_queue: List[Dict[str, Any]],
        result: StageResult,
    ) -> float:
        """Validate a MODULE node and flag if below minimum threshold."""
        child_confs = []
        for child in node.children:
            c = self._validate_node(child, context, llm_queue, result)
            if c > 0:
                child_confs.append(c)

        if not child_confs:
            node.confidence = 0.5
            return 0.5

        module_conf = sum(child_confs) / len(child_confs)
        node.confidence = module_conf
        node.metadata["confidence"] = module_conf

        if module_conf < MODULE_MINIMUM_THRESHOLD:
            context.review_flags.append({
                "level": "module",
                "name": node.text or "Unnamed Module",
                "confidence": round(module_conf, 3),
                "severity": "high",
                "reason": (
                    f"Module '{node.text}' has low overall confidence ({module_conf:.0%}). "
                    f"This module may require human review before activation."
                ),
                "suggestions": [
                    "Verify that the column headers were correctly identified.",
                    "Check if this section contains non-tabular data.",
                ],
                "sourceRef": node.source_ref or {},
            })

        return module_conf

    # ─────────────────────────────────────────────────────────────────────────
    # Helper utilities
    # ─────────────────────────────────────────────────────────────────────────
    def _find_ancestor(self, node: DocumentNode, node_type: str) -> Optional[DocumentNode]:
        """Walk up the parent chain to find a node of a given type."""
        current = node.parent
        while current is not None:
            if current.node_type == node_type:
                return current
            current = current.parent
        return None

    def _explain_low_confidence(
        self,
        field_confs: List[float],
        field_nodes: List[DocumentNode],
        parent_table: Optional[DocumentNode],
    ) -> List[str]:
        """Generate human-readable reasons for low section confidence."""
        reasons = []

        low_count = sum(1 for c in field_confs if c < FIELD_MEDIUM_THRESHOLD)
        if low_count > 0:
            reasons.append(
                f"{low_count} of {len(field_confs)} field(s) have low detection confidence."
            )

        if parent_table:
            header_score = parent_table.metadata.get("headerScore", 0)
            if header_score < 40:
                reasons.append(
                    f"Header row score is low ({header_score}/120). "
                    f"The column header row may not have been correctly identified."
                )
            serial_cols = parent_table.metadata.get("serialColumns", [])
            if serial_cols:
                reasons.append(
                    f"Column(s) at index {serial_cols} were identified as serial numbers and excluded."
                )

        return reasons if reasons else ["Field confidence below threshold."]

    def _generate_suggestions(
        self,
        field_nodes: List[DocumentNode],
        parent_table: Optional[DocumentNode],
    ) -> List[str]:
        """Generate actionable suggestions for a low-confidence section."""
        suggestions = []

        if parent_table:
            header_row = parent_table.metadata.get("headerRowIdx")
            if header_row is not None:
                suggestions.append(
                    f"Verify that row {header_row + 1} is the actual header row for this section."
                )

            header_cells = parent_table.metadata.get("headerCells", [])
            if header_cells:
                short_cells = [c for c in header_cells if len(c) > 50]
                if short_cells:
                    suggestions.append(
                        f"Some header cells are unusually long: {short_cells[:2]}. "
                        f"These may be data values, not column headers."
                    )

        if len(field_nodes) > 20:
            suggestions.append(
                f"This section has {len(field_nodes)} fields. "
                f"Consider if multiple independent tables were merged."
            )

        if not suggestions:
            suggestions.append("Review the source document at the indicated location.")

        return suggestions

    def _extract_sample_rows(self, table_node: Optional[DocumentNode]) -> List[List[str]]:
        """Extract up to 3 data rows from a TABLE node for LLM context."""
        if not table_node:
            return []

        data_rows = []
        for row in table_node.children:
            if row.node_type == "TABLE_ROW" and not row.metadata.get("isHeader"):
                row_texts = [c.text for c in row.children if c.node_type == "CELL"]
                if row_texts:
                    data_rows.append(row_texts)
                    if len(data_rows) >= 3:
                        break

        return data_rows
