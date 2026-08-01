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
    """
    Phase 2: Structure-aware DOCX parser.
    Uses python-docx to walk paragraphs and tables in document order,
    producing a DocumentNode tree with HEADING_1, HEADING_2, LABEL, PARAGRAPH,
    TABLE, TABLE_ROW, and CELL nodes — identical in shape to the spreadsheet parser.
    """

    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        file_stream.seek(0)
        try:
            import docx as python_docx
            from app.services.pipeline.core.models import PipelineContext, StageResult

            doc = python_docx.Document(file_stream)
            ctx = PipelineContext(file_name=file_name, mime_type=mime_type, file_size_bytes=0)
            ctx.root_node = DocumentNode(node_type="DOCUMENT", text=file_name)

            page_node = DocumentNode(node_type="PAGE", text="Page 1", metadata={"pageIndex": 0})
            ctx.root_node.add_child(page_node)

            doc_body_items = list(doc.paragraphs) + list(doc.tables)
            # Iterate in document XML order via the body element
            from lxml import etree

            para_map = {p._element: p for p in doc.paragraphs}
            table_map = {t._element: t for t in doc.tables}

            para_counter = 0
            table_counter = 0

            for element in doc.element.body:
                if element in para_map:
                    para = para_map[element]
                    text = para.text.strip()
                    if not text:
                        continue

                    style_name = para.style.name if para.style else "Normal"
                    is_bold = any(run.bold for run in para.runs if run.bold is not None)
                    font_size = None
                    for run in para.runs:
                        try:
                            if run.font.size:
                                font_size = run.font.size.pt
                                break
                        except Exception:
                            pass

                    # Determine node type from style
                    if "Heading 1" in style_name or (is_bold and font_size and font_size >= 16):
                        node_type = "HEADING_1"
                    elif "Heading 2" in style_name or (is_bold and font_size and font_size >= 14):
                        node_type = "HEADING_2"
                    elif text.endswith(":") and len(text) < 60:
                        node_type = "LABEL"
                    elif "___" in text or "..." in text:
                        node_type = "INPUT_AREA"
                    else:
                        node_type = "PARAGRAPH"

                    layout = LayoutMetadata(
                        page_number=1,
                        is_bold=is_bold,
                        font_size=font_size or 11.0,
                    )

                    para_node = DocumentNode(
                        node_type=node_type,
                        text=text,
                        layout=layout,
                        metadata={"styleClass": style_name, "paraIndex": para_counter},
                        source_ref={"page": 1, "paraIndex": para_counter, "sheet": file_name},
                    )
                    page_node.add_child(para_node)
                    para_counter += 1

                elif element in table_map:
                    table = table_map[element]
                    rows = list(table.rows)
                    if not rows:
                        continue

                    # Score first row as header candidate
                    first_row_texts = [cell.text.strip() for cell in rows[0].cells if cell.text.strip()]
                    header_cells = first_row_texts

                    table_node = DocumentNode(
                        node_type="TABLE",
                        text=f"Table {table_counter + 1}",
                        metadata={
                            "sectionTitle": f"Table {table_counter + 1}",
                            "sectionIndex": table_counter,
                            "columnCount": len(header_cells),
                            "headerCells": header_cells,
                            "headerScore": 60,  # DOCX tables assumed reasonable quality
                            "serialColumns": [],
                            "sourceSheet": file_name,
                        },
                        source_ref={
                            "sheet": file_name,
                            "sectionTitle": f"Table {table_counter + 1}",
                            "sectionIndex": table_counter,
                            "headerRow": 0,
                        },
                        confidence=0.80,
                    )

                    for row_idx, row in enumerate(rows):
                        row_node = DocumentNode(
                            node_type="TABLE_ROW",
                            metadata={"rowIndex": row_idx, "isHeader": row_idx == 0},
                            source_ref={"sheet": file_name, "rowIndex": row_idx},
                        )
                        for col_idx, cell in enumerate(row.cells):
                            cell_text = cell.text.strip()
                            if not cell_text:
                                continue
                            cell_node = DocumentNode(
                                node_type="CELL",
                                text=cell_text,
                                layout=LayoutMetadata(x=float(col_idx), y=float(row_idx)),
                                metadata={"colIndex": col_idx, "physicalColIndex": col_idx},
                                source_ref={
                                    "sheet": file_name,
                                    "rowIndex": row_idx,
                                    "colIndex": col_idx,
                                    "sectionTitle": f"Table {table_counter + 1}",
                                    "sectionIndex": table_counter,
                                },
                            )
                            row_node.add_child(cell_node)
                        if row_node.children:
                            table_node.add_child(row_node)

                    page_node.add_child(table_node)
                    table_counter += 1

            extracted_text = _extract_text_from_node(ctx.root_node)
            return {
                "text": extracted_text,
                "metadata": {"paragraphs": para_counter, "tables": table_counter},
                "detected_structure": ctx.root_node.to_dict() if ctx.root_node else {},
                "warnings": [],
                "errors": [],
            }

        except ImportError:
            # python-docx not available, minimal fallback
            file_stream.seek(0)
            try:
                content = file_stream.read().decode("utf-8", errors="ignore")
            except Exception:
                content = ""
            return {
                "text": content,
                "metadata": {},
                "detected_structure": {},
                "warnings": ["python-docx not available; used raw text fallback."],
                "errors": [],
            }
        except Exception as e:
            file_stream.seek(0)
            try:
                content = file_stream.read().decode("utf-8", errors="ignore")
            except Exception:
                content = ""
            return {
                "text": content,
                "metadata": {},
                "detected_structure": {},
                "warnings": [f"DOCX parse error: {str(e)}"],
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

        # 5b. Field Filter (Phase 2 — semantic noise removal)
        from app.services.pipeline.core.stages.field_filter import FieldFilterStage

        filter_stage = FieldFilterStage()
        context = await asyncio.to_thread(filter_stage.execute, context)

        # 5c. Confidence Validator (Phase 2 — per-level scoring + review flags)
        from app.services.pipeline.core.stages.confidence_validator import ConfidenceValidatorStage

        conf_stage = ConfidenceValidatorStage()
        context = await asyncio.to_thread(conf_stage.execute, context)

        # 6. Relationship Mapping (Phase 4)
        from app.services.pipeline.core.stages.relationship_mapping import (
            RelationshipMappingStage,
        )

        relationship_stage = RelationshipMappingStage()
        context = await asyncio.to_thread(relationship_stage.execute, context)

        # 7. Module Generation (Phase 3 — authoritative 1:1 mapper)
        from app.services.pipeline.core.stages.module_generation import (
            ModuleGenerationStage,
        )

        module_stage = ModuleGenerationStage()
        context = await asyncio.to_thread(module_stage.execute, context)

        # 8. Cross-Reference Detection (Phase 3 — shared field relationships)
        from app.services.pipeline.core.stages.cross_reference import CrossReferenceStage

        cross_ref_stage = CrossReferenceStage()
        context = await asyncio.to_thread(cross_ref_stage.execute, context)

        # 9. Quality Assurance Validation (Phase 3 — per-module QA)
        from app.services.pipeline.core.stages.qa_validator import QAValidatorStage

        qa_stage = QAValidatorStage()
        context = await asyncio.to_thread(qa_stage.execute, context)

        total_time = time.time() - start_time
        logger.info(
            f"[V2] Pipeline completed for '{file_name}' in {total_time:.2f}s. "
            f"Modules: {len(context.global_metadata.get('generated_modules', []))}, "
            f"Failed: {len(context.global_metadata.get('failedModules', []))}."
        )
        return context
