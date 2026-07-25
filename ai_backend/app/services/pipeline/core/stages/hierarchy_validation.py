from typing import Dict, Any
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.validation")

class HierarchyValidationStage(PipelineStage):
    """
    Stage 11 subset: Verifies the integrity of the logical hierarchy tree.
    Ensures structural requirements are met (no lost tables, hierarchy correctness).
    """

    @property
    def stage_name(self) -> str:
        return "HierarchyValidation"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node or context.root_node.node_type != "COLLECTION":
            result.success = False
            result.errors.append("Invalid root node. Expected COLLECTION.")
            return context

        stats = {"collections": 0, "modules": 0, "forms": 0, "sections": 0, "tables": 0}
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
        
        # 1. Validation Rule: No missing hierarchies
        if stats["forms"] == 0:
            result.success = False
            result.errors.append("Validation Failed: No Forms detected in document.")
            
        if stats["sections"] == 0:
            result.warnings.append("Validation Warning: No Sections detected. Form is entirely flat.")
            
        # 2. Confidence Rules
        if avg_confidence < 80.0:
            result.warnings.append(f"Low overall hierarchy confidence: {avg_confidence:.1f}%")
            
        logger.info(
            f"Hierarchy Validated: {stats['forms']} Forms, {stats['sections']} Sections, "
            f"{stats['tables']} Tables. Avg Confidence: {avg_confidence:.1f}%"
        )

        return context
