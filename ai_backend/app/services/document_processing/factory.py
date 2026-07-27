import asyncio
import time
from typing import BinaryIO, Dict, Any, Optional
from app.core.logger import logging
from app.services.document_processing.validation import FileIntegrityValidator

logger = logging.getLogger("ai_backend.document_processing")


class DocumentTypeDetector:
    SPREADSHEET_MIMES = {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
        "text/csv",
        "application/csv",
        "application/vnd.oasis.opendocument.spreadsheet",
        "text/tab-separated-values",
    }
    PDF_MIMES = {"application/pdf"}
    DOCX_MIMES = {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    }
    IMAGE_MIMES = {
        "image/jpeg",
        "image/png",
        "image/jpg",
        "image/webp",
        "image/gif",
        "image/bmp",
        "image/tiff",
    }

    @classmethod
    def detect(cls, mime_type: str, file_name: str) -> str:
        ext = (
            (file_name or "").split(".")[-1].lower() if "." in (file_name or "") else ""
        )
        if mime_type in cls.SPREADSHEET_MIMES or ext in [
            "xlsx",
            "xls",
            "csv",
            "ods",
            "tsv",
        ]:
            return "spreadsheet"
        if mime_type in cls.PDF_MIMES or ext == "pdf":
            return "pdf"
        if mime_type in cls.DOCX_MIMES or ext in ["docx", "doc"]:
            return "docx"
        if mime_type in cls.IMAGE_MIMES or ext in [
            "png",
            "jpg",
            "jpeg",
            "webp",
            "gif",
            "bmp",
            "tif",
            "tiff",
        ]:
            return "image"
        return "text"


def _extract_text_from_node(node: Optional[Any]) -> str:
    if not node:
        return ""
    texts = []
    if getattr(node, "text", None):
        texts.append(node.text)
    for child in getattr(node, "children", []):
        child_text = _extract_text_from_node(child)
        if child_text:
            texts.append(child_text)
    return "\n".join(texts)


class PDFParserAdapter:
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        file_stream.seek(0)
        from app.services.pipeline.core.parsers.pdf import AdvancedPDFParser
        from app.services.pipeline.core.models import PipelineContext, StageResult

        ctx = PipelineContext(file_name=file_name, mime_type=mime_type, file_size_bytes=0)
        res = StageResult(stage_name="Extraction")
        parser = AdvancedPDFParser()
        ctx = parser.parse(file_stream, ctx, res)

        extracted_text = _extract_text_from_node(ctx.root_node)
        return {
            "text": extracted_text,
            "metadata": {"pages": len(ctx.root_node.children) if ctx.root_node else 0},
            "detected_structure": ctx.root_node.to_dict() if ctx.root_node else {},
            "warnings": res.warnings,
            "errors": res.errors,
        }


class SpreadsheetParserAdapter:
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        file_stream.seek(0)
        from app.services.pipeline.core.parsers.spreadsheet import AdvancedSpreadsheetParser
        from app.services.pipeline.core.models import PipelineContext, StageResult

        ctx = PipelineContext(file_name=file_name, mime_type=mime_type, file_size_bytes=0)
        res = StageResult(stage_name="Extraction")
        parser = AdvancedSpreadsheetParser()
        ctx = parser.parse(file_stream, ctx, res)

        extracted_text = _extract_text_from_node(ctx.root_node)
        return {
            "text": extracted_text,
            "metadata": {},
            "detected_structure": ctx.root_node.to_dict() if ctx.root_node else {},
            "warnings": res.warnings,
            "errors": res.errors,
        }


class ImageParserAdapter:
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        file_stream.seek(0)
        from app.services.pipeline.core.parsers.ocr import OCRParser
        from app.services.pipeline.core.models import PipelineContext, StageResult

        ctx = PipelineContext(file_name=file_name, mime_type=mime_type, file_size_bytes=0)
        res = StageResult(stage_name="Extraction")
        parser = OCRParser()
        ctx = parser.parse(file_stream, ctx, res)

        extracted_text = _extract_text_from_node(ctx.root_node)
        return {
            "text": extracted_text,
            "metadata": {},
            "detected_structure": ctx.root_node.to_dict() if ctx.root_node else {},
            "warnings": res.warnings,
            "errors": res.errors,
        }


class DOCXParserAdapter:
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        file_stream.seek(0)
        try:
            import docx

            doc = docx.Document(file_stream)
            full_text = [p.text for p in doc.paragraphs if p.text.strip()]
            return {
                "text": "\n".join(full_text),
                "metadata": {"paragraphs": len(full_text)},
                "detected_structure": {},
                "warnings": [],
                "errors": [],
            }
        except Exception as e:
            file_stream.seek(0)
            content = file_stream.read().decode("utf-8", errors="ignore")
            return {
                "text": content,
                "metadata": {},
                "detected_structure": {},
                "warnings": [f"DOCX parse fallback: {str(e)}"],
                "errors": [],
            }


class TextParserAdapter:
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        file_stream.seek(0)
        try:
            content = file_stream.read().decode("utf-8")
        except UnicodeDecodeError:
            file_stream.seek(0)
            content = file_stream.read().decode("latin-1", errors="ignore")
        return {
            "text": content,
            "metadata": {"encoding": "utf-8"},
            "detected_structure": {},
            "warnings": [],
            "errors": [],
        }


class ParserFactory:
    @staticmethod
    def get_parser(format_type: str) -> Any:
        if format_type == "pdf":
            return PDFParserAdapter()
        elif format_type == "docx":
            return DOCXParserAdapter()
        elif format_type == "spreadsheet":
            return SpreadsheetParserAdapter()
        elif format_type == "image":
            return ImageParserAdapter()
        else:
            return TextParserAdapter()


class DocumentProcessingOrchestrator:
    @staticmethod
    async def process(
        file_stream: BinaryIO, file_name: str, mime_type: str, size: int = 0
    ) -> Dict[str, Any]:
        start_time = time.time()

        # 1. Validation
        FileIntegrityValidator.validate(file_stream, file_name, size)

        # 2. Type Detection
        format_type = DocumentTypeDetector.detect(mime_type, file_name)

        # 3. Factory Dispatch
        parser = ParserFactory.get_parser(format_type)
        logger.info(
            f"Dispatching to {parser.__class__.__name__} for file '{file_name}' ({format_type})"
        )

        # 4. Parsing (offload to thread to prevent blocking event loop)
        result = await asyncio.to_thread(
            parser.parse, file_stream, file_name, mime_type
        )

        # 5. Build standard payload
        process_time = time.time() - start_time

        metadata = {
            "fileName": file_name,
            "mimeType": mime_type,
            "fileSize": size,
            "documentType": format_type,
            "extractionStatus": "success",
            **result.get("metadata", {}),
        }

        MAX_TEXT_LENGTH = 200000
        extracted_text = result.get("text", "")
        if len(extracted_text) > MAX_TEXT_LENGTH:
            extracted_text = (
                extracted_text[:MAX_TEXT_LENGTH]
                + "\n\n...[TEXT TRUNCATED DUE TO LENGTH]..."
            )
            metadata["truncated"] = True
            logger.warning(
                f"File '{file_name}' exceeded max length; truncated to {MAX_TEXT_LENGTH} chars."
            )

        logger.info(
            f"Processed '{file_name}' in {process_time:.2f}s | "
            f"Parser Used: {parser.__class__.__name__} | File Size: {size} bytes"
        )

        return {
            "metadata": metadata,
            "text": extracted_text,
            "detectedStructure": result.get("detected_structure", {}),
            "warnings": result.get("warnings", []),
            "errors": result.get("errors", []),
            "processingTimeMs": int(process_time * 1000),
        }


class CoreParserFactory:
    """Factory for the new Phase 2 DocumentNode-based parsers."""

    @staticmethod
    def get_parser(document_type: str):
        if document_type == "spreadsheet":
            from app.services.pipeline.core.parsers.spreadsheet import (
                AdvancedSpreadsheetParser,
            )
            return AdvancedSpreadsheetParser()
        elif document_type == "pdf":
            from app.services.pipeline.core.parsers.pdf import AdvancedPDFParser
            return AdvancedPDFParser()
        elif document_type == "image":
            from app.services.pipeline.core.parsers.ocr import OCRParser
            return OCRParser()
        # Fallback to OCR for unknown/scanned
        from app.services.pipeline.core.parsers.ocr import OCRParser
        return OCRParser()

    @staticmethod
    async def process_v2(
        file_stream: BinaryIO, file_name: str, mime_type: str, size: int = 0
    ):
        """Executes the new Phase 2 parsers, returning a populated PipelineContext."""
        from app.services.pipeline.core.models import PipelineContext, StageResult
        from app.services.pipeline.core.stages.layout_classification import (
            LayoutClassificationStage,
        )
        from app.services.pipeline.core.stages.hierarchy_construction import (
            HierarchyConstructionStage,
        )
        from app.services.pipeline.core.stages.hierarchy_validation import (
            HierarchyValidationStage,
        )

        start_time = time.time()
        FileIntegrityValidator.validate(file_stream, file_name, size)
        format_type = DocumentTypeDetector.detect(mime_type, file_name)

        parser = CoreParserFactory.get_parser(format_type)
        logger.info(
            f"[V2] Dispatching to {parser.__class__.__name__} for file '{file_name}'"
        )

        context = PipelineContext(
            file_name=file_name,
            mime_type=mime_type,
            file_size_bytes=size,
            document_type=format_type,
        )

        # 1. Extraction (Phase 2)
        result = StageResult(stage_name="Extraction")
        context = await asyncio.to_thread(parser.parse, file_stream, context, result)

        process_time = time.time() - start_time
        result.duration_ms = process_time * 1000
        context.add_result(result)

        if not result.success:
            logger.error(f"[V2] Extraction failed for {file_name}")
            return context

        # 2. Layout Classification (Phase 3)
        layout_stage = LayoutClassificationStage()
        context = await asyncio.to_thread(layout_stage.execute, context)

        # 3. Hierarchy Construction (Phase 3)
        hierarchy_stage = HierarchyConstructionStage()
        context = await asyncio.to_thread(hierarchy_stage.execute, context)

        # 4. Hierarchy Validation (Phase 3)
        validation_stage = HierarchyValidationStage()
        context = await asyncio.to_thread(validation_stage.execute, context)

        # 5. Field Detection (Phase 4)
        from app.services.pipeline.core.stages.field_detection import (
            FieldDetectionStage,
        )

        field_stage = FieldDetectionStage()
        context = await asyncio.to_thread(field_stage.execute, context)

        # 6. Relationship Mapping (Phase 4)
        from app.services.pipeline.core.stages.relationship_mapping import (
            RelationshipMappingStage,
        )

        relationship_stage = RelationshipMappingStage()
        context = await asyncio.to_thread(relationship_stage.execute, context)

        # 7. Module Generation (Phase 4)
        from app.services.pipeline.core.stages.module_generation import (
            ModuleGenerationStage,
        )

        module_stage = ModuleGenerationStage()
        context = await asyncio.to_thread(module_stage.execute, context)

        total_time = time.time() - start_time
        logger.info(f"[V2] Pipeline completed for '{file_name}' in {total_time:.2f}s")
        return context
