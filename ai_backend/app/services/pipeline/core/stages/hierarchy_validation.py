from typing import Dict, Any
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.validation")


class HierarchyValidationStage(PipelineStage):
    """
    Stage 11 subset: Verifies the integrity of the logical hierarchy tree.
    Ensures structural requirements are met (no lost tables, hierarchy correctness).
    Provides detailed diagnostic information when detection fails.
    """

    @property
    def stage_name(self) -> str:
        return "HierarchyValidation"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node or context.root_node.node_type != "COLLECTION":
            result.success = False
            result.errors.append("Invalid root node. Expected COLLECTION.")
            return context

        stats = {"collections": 0, "modules": 0, "forms": 0, "sections": 0, "tables": 0, "fields": 0, "missing_source_ref": 0}
        confidences = []

        def traverse(node: DocumentNode):
            node_type = node.node_type

            if node_type == "COLLECTION":
                stats["collections"] += 1
            elif node_type == "MODULE":
                stats["modules"] += 1
            elif node_type == "FORM":
                stats["forms"] += 1
            elif node_type == "SECTION":
                stats["sections"] += 1
            elif node_type == "TABLE":
                stats["tables"] += 1
            elif node_type == "FIELD":
                stats["fields"] += 1
                # Phase 2: Traceability verification
                if not node.source_ref:
                    stats["missing_source_ref"] += 1

            conf = node.metadata.get("confidence")
            if conf is not None:
                confidences.append(float(conf))

            for child in node.children:
                traverse(child)

        traverse(context.root_node)

        # Calculate tree confidence
        avg_confidence = sum(confidences) / len(confidences) if confidences else 0.0
        result.metadata["average_hierarchy_confidence"] = avg_confidence
        result.metadata["hierarchy_stats"] = stats

        # ── Phase 2: Validation Rule 0: Traceability ──
        if stats["fields"] > 0 and stats["missing_source_ref"] > 0:
            result.warnings.append(
                f"Traceability Warning: {stats['missing_source_ref']}/{stats['fields']} "
                f"fields are missing source_ref mapping."
            )

        # ── Validation Rule 1: No missing hierarchies ──
        if stats["forms"] == 0:
            result.success = False

            # Build a detailed diagnostic message
            diag_details = self._collect_diagnostics(context)
            error_msg = (
                f"Validation Failed: No Forms detected in document. "
                f"Stats: {stats['modules']} module(s), {stats['sections']} section(s), "
                f"{stats['tables']} table(s)."
            )

            if diag_details:
                error_msg += f" Diagnostics: {diag_details}"

            result.errors.append(error_msg)

        if stats["sections"] == 0:
            diag_details = self._collect_diagnostics(context)
            warning_msg = (
                "Validation Warning: No Sections detected. Form is entirely flat."
            )
            if diag_details:
                warning_msg += f" Diagnostics: {diag_details}"
            result.warnings.append(warning_msg)

        # ── Validation Rule 2: Confidence ──
        if avg_confidence < 80.0:
            result.warnings.append(
                f"Low overall hierarchy confidence: {avg_confidence:.1f}%"
            )

        logger.info(
            f"Hierarchy Validated: {stats['modules']} Modules, {stats['forms']} Forms, "
            f"{stats['sections']} Sections, {stats['tables']} Tables, "
            f"{stats['fields']} Fields. Avg Confidence: {avg_confidence:.1f}%"
        )

        return context

    def _collect_diagnostics(self, context: PipelineContext) -> str:
        """
        Collect diagnostic information from the parser's metadata to provide
        detailed failure reports instead of generic errors.
        """
        parts = []

        # Walk the original tree looking for PAGE nodes with diagnostics
        def find_diagnostics(node: DocumentNode):
            if node.node_type == "PAGE" and "diagnostics" in node.metadata:
                diag = node.metadata["diagnostics"]
                sheet_info = (
                    f"Sheet '{diag.get('sheetName', '?')}': "
                    f"scanned {diag.get('totalRowsScanned', '?')}/{diag.get('totalRowsInSheet', '?')} rows, "
                    f"detected {diag.get('detectedSections', 0)} section(s)"
                )
                classification = diag.get("rowClassification", {})
                if classification:
                    cls_str = ", ".join(f"{k}={v}" for k, v in classification.items())
                    sheet_info += f" [rows: {cls_str}]"

                failure = diag.get("failureReason")
                if failure:
                    sheet_info += f". Reason: {failure}"

                parts.append(sheet_info)

            for child in node.children:
                find_diagnostics(child)

        # The diagnostics are on the original parsed tree, which has been replaced
        # by the logical hierarchy. Check if context has stage results with metadata.
        # As a fallback, look for diagnostics in any node that might still carry them.
        if context.root_node:
            find_diagnostics(context.root_node)

        # Also check stage results for parser diagnostics
        for stage_result in context.stage_results:
            if stage_result.stage_name == "Extraction" and stage_result.warnings:
                for w in stage_result.warnings:
                    if w not in parts:
                        parts.append(w)

        return " | ".join(parts) if parts else ""
