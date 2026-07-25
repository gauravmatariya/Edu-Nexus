import time
import logging
from io import BytesIO
from typing import Dict, Any, List

from app.schemas.export_schemas import ExportRequest, ExportResponse
from app.services.export.excel_preservation import ExcelPreservationEngine
from app.services.export.word_preservation import WordPreservationEngine
from app.services.export.pdf_preservation import PDFPreservationEngine
from app.services.export.validation import ExportValidationEngine

logger = logging.getLogger("ai_backend.export.engine")


class IntelligentExportEngine:
    """
    Orchestrates the export process by determining the document type,
    dispatching to the correct preservation engine, and validating the result.
    """

    @classmethod
    async def process(
        cls, request: ExportRequest, original_file_stream: BytesIO, filename: str
    ) -> ExportResponse:
        start_time = time.time()

        # Flatten all fields from the module
        fields_to_inject = []
        for form in request.module_data.forms:
            for section in form.sections:
                for field in section.fields:
                    if field.suggested_value is not None:
                        # Convert to dict for easier processing
                        fields_to_inject.append(
                            {
                                "name": field.name,
                                "suggested_value": field.suggested_value,
                            }
                        )

        original_file_stream.seek(0)

        # Determine format
        ext = filename.split(".")[-1].lower() if "." in filename else ""
        export_ext = request.export_format.lower() if request.export_format else ext

        exported_stream = None

        try:
            if export_ext in ["xlsx", "xls", "csv"]:
                # If they asked to export CSV to XLSX, we'd need conversion,
                # but currently we assume direct native modification.
                exported_stream = ExcelPreservationEngine.export(
                    original_file_stream, fields_to_inject
                )

            elif export_ext in ["docx", "doc"]:
                exported_stream = WordPreservationEngine.export(
                    original_file_stream, fields_to_inject
                )

            elif export_ext == "pdf":
                exported_stream = PDFPreservationEngine.export(
                    original_file_stream, fields_to_inject
                )

            else:
                raise ValueError(f"Unsupported export format: {export_ext}")

        except Exception as e:
            logger.error(f"Export failed for {filename}: {str(e)}")
            raise e

        # Validate
        validation_result = ExportValidationEngine.validate(
            original_stream=original_file_stream,
            exported_stream=exported_stream,
            expected_fields=fields_to_inject,
            format_type=export_ext,
        )

        if not validation_result.is_valid:
            logger.error(
                f"Export validation failed for {filename}: {validation_result.formatting_warnings}"
            )
            raise ValueError(
                "Export failed validation checks. Document might be corrupted."
            )

        # In production, we'd upload exported_stream to S3/GridFS here and get a URL/ID.
        # For now, we simulate returning a download reference.
        simulated_export_id = f"exp_{int(time.time())}"

        processing_time = int((time.time() - start_time) * 1000)

        return ExportResponse(
            success=True,
            export_id=simulated_export_id,
            download_url=f"/api/v1/export/download/{simulated_export_id}",
            validation=validation_result,
            processing_time_ms=processing_time,
            message="Document exported successfully with formatting preserved.",
        )
