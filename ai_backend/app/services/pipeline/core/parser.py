import logging
from abc import ABC, abstractmethod
from typing import BinaryIO
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.parsers")

class CoreParser(ABC):
    """
    Base class for the new generation of format parsers.
    Instead of returning a flat string, they must return a rich DocumentNode tree
    that preserves structure, layout, and metadata.
    """
    
    @abstractmethod
    def parse(self, file_stream: BinaryIO, context: PipelineContext, result: StageResult) -> PipelineContext:
        """
        Reads the raw file stream and builds a DocumentNode tree inside `context`.
        
        Args:
            file_stream: Raw file bytes stream.
            context: The pipeline context to populate.
            result: StageResult to record warnings or structural notes.
            
        Returns:
            The modified PipelineContext containing the populated `root_node`.
        """
        pass
