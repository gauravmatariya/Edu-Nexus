from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult
from app.services.knowledge.alias_engine import AliasEngine

logger = logging.getLogger("ai_backend.pipeline.stages.module_gen")

# Confidence threshold above which detected values auto-feed the Knowledge Brain
AUTO_LEARN_CONFIDENCE_THRESHOLD = 90.0


class ModuleGenerationStage(PipelineStage):
    """
    Stage 13: Flattens the hierarchical DocumentNode tree into the final
    EduNexus Collection JSON schema (relational arrays).
    """

    @property
    def stage_name(self) -> str:
        return "ModuleGeneration"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.success = False
            return context

        # Clear existing entities in context
        context.collections = []
        context.modules = []
        context.forms = []
        context.sections = []
        context.fields = []

        self._flatten_hierarchy(context.root_node, context)

        # Dynamic Naming Fallback (if the document had no distinct title)
        if context.collections and context.collections[0]["name"] == "Main Collection":
            context.collections[0]["name"] = (
                context.file_name.split(".")[0].replace("_", " ").title()
            )

        # Validation checks
        if not context.forms:
            result.errors.append("Validation Failed: No Forms generated.")
            result.success = False

        if not context.fields:
            result.warnings.append(
                "Validation Warning: Module generated but contains 0 fields."
            )

        # Logging
        logger.info(
            f"Module Generated: {len(context.collections)} Collections, "
            f"{len(context.modules)} Modules, {len(context.forms)} Forms, "
            f"{len(context.sections)} Sections, {len(context.fields)} Fields."
        )

        result.metadata["generated_counts"] = {
            "collections": len(context.collections),
            "modules": len(context.modules),
            "forms": len(context.forms),
            "sections": len(context.sections),
            "fields": len(context.fields),
        }

        # Auto-learning: queue high-confidence fields to Knowledge Brain as pending
        auto_learn_candidates = [
            f
            for f in context.fields
            if f.get("metadata", {}).get("confidence", 0)
            >= AUTO_LEARN_CONFIDENCE_THRESHOLD
            and f.get("name")
        ]
        if auto_learn_candidates:
            for candidate in auto_learn_candidates:
                raw_name = candidate.get("name", "")
                candidate["standardKey"] = AliasEngine.resolve(raw_name)
            context.global_metadata["auto_learn_candidates"] = auto_learn_candidates
            logger.info(
                f"Auto-learn: {len(auto_learn_candidates)} high-confidence fields queued "
                f"for Knowledge Brain (pending admin approval)."
            )

        return context

    def _flatten_hierarchy(
        self, node: DocumentNode, context: PipelineContext, order: int = 1
    ):
        """Recursively maps nodes into the relational arrays."""

        entity = {
            "id": node.node_id,
            "name": node.text.strip(),
            "order": order,
            "metadata": node.metadata,
            # Phase 2: Carry confidence and source_ref through to flat output
            "confidence": round(node.confidence, 3),
        }

        if node.source_ref:
            entity["sourceRef"] = node.source_ref

        parent_id = node.metadata.get("parent_id")
        if parent_id:
            entity["parent_id"] = parent_id

        if node.node_type == "COLLECTION":
            context.collections.append(entity)
        elif node.node_type == "MODULE":
            context.modules.append(entity)
        elif node.node_type == "FORM":
            context.forms.append(entity)
        elif node.node_type == "SECTION":
            context.sections.append(entity)
        elif node.node_type == "FIELD":
            entity["type"] = node.metadata.get("fieldType", "text")
            entity["required"] = node.metadata.get("required", False)
            context.fields.append(entity)

        for i, child in enumerate(node.children):
            self._flatten_hierarchy(child, context, order=i + 1)