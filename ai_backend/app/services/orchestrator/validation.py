import logging
from typing import Dict, Any, List
from io import BytesIO

from app.services.pipeline.core.models import PipelineContext
from app.schemas.autofill_schemas import AutoFillResponse
from app.schemas.export_schemas import ExportResponse

logger = logging.getLogger("ai_backend.orchestrator.validation")


class OrchestratorValidationException(Exception):
    def __init__(self, stage: str, message: str):
        self.stage = stage
        self.message = message
        super().__init__(f"Validation Failed at '{stage}': {message}")


class MultiStageValidator:
    """
    Independent validation gates preventing bad data from moving
    to the next pipeline stage.
    """

    @staticmethod
    def validate_document_upload(
        file_stream: BytesIO, filename: str, mime_type: str, size: int
    ):
        if size == 0:
            raise OrchestratorValidationException("Upload", "File is empty.")
        if size > 50 * 1024 * 1024:
            raise OrchestratorValidationException("Upload", "File exceeds 50MB limit.")
        if not filename:
            raise OrchestratorValidationException("Upload", "File has no name.")

    @staticmethod
    def validate_pipeline_context(context: PipelineContext):
        """Validates the output of the 15-stage CoreParserFactory pipeline."""
        if not context.root_node:
            raise OrchestratorValidationException(
                "Pipeline", "Document hierarchy root is missing."
            )

        if not context.modules and not context.collections:
            raise OrchestratorValidationException(
                "Pipeline", "No modules or collections were generated."
            )

        # Ensure at least one field exists across forms
        total_fields = len(context.fields)
        if total_fields == 0:
            logger.warning(
                f"Validation Warning: '{context.file_name}' yielded 0 fields."
            )

    @staticmethod
    def validate_autofill_response(response: AutoFillResponse):
        """Validates the output of SmartAutoFillEngine."""
        if not response.success:
            raise OrchestratorValidationException(
                "AutoFill", "Engine reported failure."
            )

        if not response.module:
            raise OrchestratorValidationException(
                "AutoFill", "Module data is missing from AutoFill response."
            )

    @staticmethod
    def validate_export_response(response: ExportResponse):
        """Validates the output of IntelligentExportEngine."""
        if not response.success:
            raise OrchestratorValidationException(
                "Export", "Export engine reported failure."
            )

        if not response.validation.is_valid:
            raise OrchestratorValidationException(
                "Export", f"Format QA Failed: {response.validation.formatting_warnings}"
            )
