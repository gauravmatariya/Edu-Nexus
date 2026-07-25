import pdfplumber
import fitz
from typing import BinaryIO, List, Dict
from app.core.logger import logging
from app.services.pipeline.core.parser import CoreParser
from app.services.pipeline.core.models import (
    PipelineContext,
    DocumentNode,
    StageResult,
    LayoutMetadata,
)

logger = logging.getLogger("ai_backend.pipeline.parsers.pdf")


class AdvancedPDFParser(CoreParser):
    """
    Python-first PDF Parser leveraging pdfplumber and PyMuPDF.
    Extracts text, words with exact bounding boxes, and detects tables geometrically.
    Preserves document structure via DocumentNode tree.
    """

    def parse(
        self, file_stream: BinaryIO, context: PipelineContext, result: StageResult
    ) -> PipelineContext:
        try:
            file_stream.seek(0)

            if context.root_node is None:
                context.root_node = DocumentNode(
                    node_type="DOCUMENT", text=context.file_name
                )

            # 1. Use pdfplumber for detailed layout-aware extraction
            with pdfplumber.open(file_stream) as pdf:
                for page_idx, page in enumerate(pdf.pages):
                    page_node = DocumentNode(
                        node_type="PAGE",
                        metadata={
                            "pageNumber": page_idx + 1,
                            "width": float(page.width),
                            "height": float(page.height),
                        },
                    )

                    # A. Extract Tables deterministically via grid intersections
                    tables = page.find_tables()
                    extracted_table_bboxes = []
                    if tables:
                        for tbl in tables:
                            extracted_table_bboxes.append(tbl.bbox)
                            table_node = DocumentNode(
                                node_type="TABLE",
                                layout=LayoutMetadata(
                                    page_number=page_idx + 1,
                                    x=float(tbl.bbox[0]),
                                    y=float(tbl.bbox[1]),
                                    width=float(tbl.bbox[2] - tbl.bbox[0]),
                                    height=float(tbl.bbox[3] - tbl.bbox[1]),
                                ),
                            )
                            # Extract rows/cells
                            for row_idx, row in enumerate(tbl.extract()):
                                row_node = DocumentNode(
                                    node_type="TABLE_ROW",
                                    metadata={"rowIndex": row_idx},
                                )
                                for col_idx, cell_val in enumerate(row):
                                    # Basic mapping, accurate cell bounding boxes require deeper pdfplumber querying
                                    if cell_val:
                                        cell_node = DocumentNode(
                                            node_type="CELL", text=str(cell_val).strip()
                                        )
                                        row_node.add_child(cell_node)
                                if row_node.children:
                                    table_node.add_child(row_node)
                            page_node.add_child(table_node)

                    # B. Extract Words and cluster them into Paragraphs
                    # We skip words that are inside extracted tables
                    words = page.extract_words(extra_attrs=["size", "fontname"])

                    # Filter out words inside tables
                    free_words = []
                    for w in words:
                        in_table = False
                        for bbox in extracted_table_bboxes:
                            # Check overlap (x0, top, x1, bottom)
                            if (
                                w["x0"] >= bbox[0]
                                and w["top"] >= bbox[1]
                                and w["x1"] <= bbox[2]
                                and w["bottom"] <= bbox[3]
                            ):
                                in_table = True
                                break
                        if not in_table:
                            free_words.append(w)

                    # C. Spatial Clustering Algorithm (Basic Y-tolerance based line grouping)
                    paragraphs = self._cluster_words_into_paragraphs(
                        free_words, page_idx + 1
                    )
                    for p in paragraphs:
                        page_node.add_child(p)

                    context.root_node.add_child(page_node)

        except Exception as e:
            logger.error(f"AdvancedPDFParser failed: {e}", exc_info=True)
            result.errors.append(f"PDF parsing error: {str(e)}")
            result.success = False

        return context

    def _cluster_words_into_paragraphs(
        self, words: List[Dict], page_num: int
    ) -> List[DocumentNode]:
        """
        Group words into lines based on Y-axis alignment, then lines into paragraphs.
        """
        if not words:
            return []

        # Sort top-to-bottom, then left-to-right
        words.sort(key=lambda w: (round(w["top"], 1), w["x0"]))

        paragraphs = []
        current_para = []
        last_word = None

        # Line grouping threshold
        Y_TOLERANCE = 3.0

        for w in words:
            if not last_word:
                current_para.append(w)
            else:
                y_diff = abs(w["top"] - last_word["top"])
                # If it's on a new line but close enough vertically, it's the same paragraph
                # Very simple heuristic for demonstration; production uses DBSCAN or layout models
                if y_diff > Y_TOLERANCE * 4:
                    # End of paragraph
                    paragraphs.append(self._build_para_node(current_para, page_num))
                    current_para = [w]
                else:
                    current_para.append(w)
            last_word = w

        if current_para:
            paragraphs.append(self._build_para_node(current_para, page_num))

        return paragraphs

    def _build_para_node(self, words: List[Dict], page_num: int) -> DocumentNode:
        text = " ".join([w["text"] for w in words])

        # Calculate bounding box for paragraph
        x0 = min([w["x0"] for w in words])
        top = min([w["top"] for w in words])
        x1 = max([w["x1"] for w in words])
        bottom = max([w["bottom"] for w in words])

        # Average font size
        sizes = [w.get("size", 12.0) for w in words]
        avg_size = sum(sizes) / len(sizes) if sizes else 12.0

        layout = LayoutMetadata(
            page_number=page_num,
            x=float(x0),
            y=float(top),
            width=float(x1 - x0),
            height=float(bottom - top),
            font_size=float(avg_size),
        )

        node_type = "PARAGRAPH"
        # Determine if it's a heading based on average size
        if avg_size > 14.0:
            node_type = "HEADING"

        return DocumentNode(node_type=node_type, text=text, layout=layout)
