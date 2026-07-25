import time
import logging
from abc import ABC, abstractmethod
from typing import Optional
from app.services.pipeline.core.models import PipelineContext, StageResult

logger = logging.getLogger("ai_backend.pipeline")

class PipelineStage(ABC):
    """
    Base class for all 15 stages in the AI Document Processing Pipeline.
    Enforces a strict input/output contract, timing, and structured logging.
    """
    
    @property
    @abstractmethod
    def stage_name(self) -> str:
        """Return the unique name of this stage."""
        pass
        
    def execute(self, context: PipelineContext) -> PipelineContext:
        """
        Executes the stage, measuring duration and collecting results.
        Should not be overridden; override `process` instead.
        """
        logger.info(f"[Stage: {self.stage_name}] Starting processing...")
        start_ms = time.time() * 1000
        
        result = StageResult(stage_name=self.stage_name)
        
        try:
            # Delegate to the specific implementation
            context = self.process(context, result)
        except Exception as e:
            logger.error(f"[Stage: {self.stage_name}] Failed: {e}", exc_info=True)
            result.success = False
            result.errors.append(str(e))
            
        end_ms = time.time() * 1000
        result.duration_ms = end_ms - start_ms
        
        context.add_result(result)
        
        logger.info(
            f"[Stage: {self.stage_name}] Finished in {result.duration_ms:.0f}ms. "
            f"Success: {result.success}"
        )
        
        return context

    @abstractmethod
    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        """
        Implementation of the specific pipeline stage.
        Must mutate the `context` in place or return a new one.
        Should append warnings/errors to `result` if they occur without failing.
        """
        pass
