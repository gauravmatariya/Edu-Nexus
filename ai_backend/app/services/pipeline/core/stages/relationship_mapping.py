from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.relationships")

class RelationshipMappingStage(PipelineStage):
    """
    Stage 10: Ensures every node in the hierarchy has a strict parent_id linkage 
    for relational database exporting.
    """

    @property
    def stage_name(self) -> str:
        return "RelationshipMapping"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.success = False
            return context

        self._map_relationships(context.root_node)
        return context

    def _map_relationships(self, node: DocumentNode, parent_id: str = None):
        if parent_id:
            node.metadata["parent_id"] = parent_id
            
        for child in node.children:
            self._map_relationships(child, node.node_id)
