import docx
from typing import BinaryIO, Dict, Any, List
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser

logger = logging.getLogger("ai_backend.parsers.docx")


class DOCXParser(BaseParser):
    """
    Enhanced DOCX parser with section break detection, heading hierarchy,
    content control (form field) extraction, and FORM boundary markers
    for the chunked analyzer.
    """

    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        text_parts: List[str] = []
        headings: List[Dict[str, Any]] = []
        lists_found: List[str] = []
        tables_data: List[List[str]] = []
        images_count = 0
        content_controls = 0
        errors = []

        try:
            file_stream.seek(0)
            doc = docx.Document(file_stream)

            current_heading_level = 0
            heading_counter = 0

            # ── 1. Extract paragraphs with heading hierarchy ──
            for para in doc.paragraphs:
                style = para.style.name.lower() if para.style else ""
                content = para.text.strip()

                if not content:
                    continue

                # Detect heading level from style
                heading_level = self._get_heading_level(style, content)

                if heading_level > 0:
                    heading_counter += 1
                    headings.append({
                        "text": content,
                        "level": heading_level,
                        "index": heading_counter,
                    })
                    # Insert form boundary marker for top-level headings
                    if heading_level <= 2:
                        text_parts.append(f"\n=== FORM: {content} ===")
                    else:
                        text_parts.append(f"\n--- Section: {content} ---")
                    current_heading_level = heading_level
                elif "list" in style:
                    lists_found.append(content)
                    text_parts.append(f"  • {content}")
                else:
                    text_parts.append(content)

            # ── 2. Extract tables with structure markers ──
            for table_idx, table in enumerate(doc.tables):
                table_content = []
                for row in table.rows:
                    row_data = [cell.text.strip() for cell in row.cells]
                    table_content.append(" | ".join(row_data))
                if table_content:
                    tables_data.append(table_content)
                    text_parts.append(f"\n[TABLE {table_idx + 1}]")
                    text_parts.append("\n".join(table_content))
                    text_parts.append(f"[/TABLE {table_idx + 1}]")

            # ── 3. Check for images ──
            for rel in doc.part.rels.values():
                if "image" in rel.target_ref:
                    images_count += 1

            # ── 4. Detect content controls (structured document tags) ──
            content_controls = self._count_content_controls(doc)

        except Exception as e:
            logger.warning(f"Failed to parse '{file_name}': {e}")
            errors.append(f"DOCX parsing error: {str(e)}")

        full_text = "\n".join(text_parts)
        stats = self._compute_text_stats(full_text)

        detected_structure = {
            "headings": headings,
            "headings_count": len(headings),
            "lists_count": len(lists_found),
            "tables_count": len(tables_data),
            "images_count": images_count,
            "content_controls_count": content_controls,
        }

        return {
            "text": full_text,
            "metadata": {
                "wordCount": stats["wordCount"],
                "characterCount": stats["characterCount"],
                "headingsDetected": len(headings),
                "tablesDetected": len(tables_data),
            },
            "detected_structure": detected_structure,
            "warnings": [],
            "errors": errors
        }

    def _get_heading_level(self, style: str, content: str) -> int:
        """Determine heading level from DOCX style name and content heuristics."""
        import re

        # DOCX built-in heading styles
        if "heading 1" in style or "heading1" in style:
            return 1
        if "heading 2" in style or "heading2" in style:
            return 2
        if "heading 3" in style or "heading3" in style:
            return 3
        if "heading 4" in style or "heading4" in style:
            return 3  # Collapse 4+ to level 3
        if "heading" in style:
            return 2  # Generic heading

        # Title style
        if "title" in style:
            return 1

        # Heuristic: numbered sections like "1.", "1.1", "I."
        if re.match(r"^\d+\.\s+[A-Z]", content) and len(content) < 80:
            return 1
        if re.match(r"^\d+\.\d+\.?\s+", content) and len(content) < 80:
            return 2

        # ALL CAPS short lines
        if content.isupper() and 3 < len(content) < 60:
            return 2

        return 0

    def _count_content_controls(self, doc) -> int:
        """Count structured document tags (content controls) in the document body."""
        count = 0
        try:
            from docx.oxml.ns import qn
            body = doc.element.body
            # Look for w:sdt elements (structured document tags)
            sdts = body.findall(f".//{qn('w:sdt')}")
            count = len(sdts) if sdts else 0
        except Exception:
            pass
        return count


# ── Legacy functional interface for main_parser.py ──
def parse_docx(file_stream: BinaryIO, file_name: str) -> dict:
    parser = DOCXParser()
    return parser.parse(file_stream, file_name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
