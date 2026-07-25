import fitz  # PyMuPDF
from typing import BinaryIO, Dict, Any, List
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser
from app.core.exceptions import AIException

logger = logging.getLogger("ai_backend.parsers.pdf")


class PDFParser(BaseParser):
    """
    Enhanced PDF parser with table extraction, heading detection,
    and form-boundary markers for the chunked analyzer.
    """

    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        text_parts: List[str] = []
        pages = 0
        warnings = []
        errors = []
        tables_found = 0
        headings: List[Dict[str, Any]] = []
        form_widgets = 0

        try:
            file_stream.seek(0)
            raw = file_stream.read()
            doc = fitz.open(stream=raw, filetype="pdf")

            if doc.needs_pass:
                raise AIException(f"PDF '{file_name}' is encrypted and cannot be parsed.", status_code=422)

            pages = len(doc)

            for page_num, page in enumerate(doc):
                page_label = f"[PAGE {page_num + 1}]"

                # ── 1. Extract text with layout preservation ──
                extracted = page.get_text("text")
                if extracted and extracted.strip():
                    # Detect headings by font analysis
                    page_headings = self._detect_headings(page)
                    headings.extend(page_headings)

                    # Insert form boundary markers for detected headings
                    lines = extracted.split("\n")
                    marked_lines = []
                    for line in lines:
                        stripped = line.strip()
                        if stripped and self._is_section_heading(stripped, page_headings):
                            marked_lines.append(f"\n=== FORM: {stripped} ===")
                        marked_lines.append(line)
                    text_parts.append("\n".join(marked_lines))

                # ── 2. Extract tables ──
                try:
                    page_tables = page.find_tables()
                    if page_tables and page_tables.tables:
                        for table in page_tables.tables:
                            tables_found += 1
                            table_data = table.extract()
                            if table_data:
                                text_parts.append(f"\n[TABLE {tables_found}]")
                                for row in table_data:
                                    clean_row = [str(cell).strip() if cell else "" for cell in row]
                                    text_parts.append(" | ".join(clean_row))
                                text_parts.append(f"[/TABLE {tables_found}]")
                except Exception as te:
                    # find_tables() may not be available in older PyMuPDF
                    logger.debug(f"Table extraction not available for page {page_num + 1}: {te}")

                # ── 3. Detect interactive form widgets ──
                try:
                    widgets = page.widgets()
                    if widgets:
                        for w in widgets:
                            form_widgets += 1
                            field_name = w.field_name or f"widget_{form_widgets}"
                            field_type = self._widget_type_str(w.field_type)
                            text_parts.append(f"[FORM_FIELD] {field_name}: {field_type}")
                except Exception:
                    pass

        except AIException as e:
            raise e
        except Exception as e:
            logger.warning(f"Failed to extract text natively from '{file_name}': {e}")
            errors.append(f"PDF parsing error: {str(e)}")

        full_text = "\n".join(text_parts)

        # Validation for scanned PDFs
        is_scanned = not full_text.strip() or len(full_text.replace(" ", "")) < 50
        if is_scanned:
            msg = "PDF appears to be scanned. Multimodal analysis will be attempted."
            logger.info(f"{msg} File: '{file_name}'")
            warnings.append(msg)

        stats = self._compute_text_stats(full_text)

        return {
            "text": full_text,
            "metadata": {
                "pages": pages,
                "wordCount": stats["wordCount"],
                "characterCount": stats["characterCount"],
                "isScanned": is_scanned,
                "tablesDetected": tables_found,
                "formWidgets": form_widgets,
                "headingsDetected": len(headings),
                "needsMultimodal": is_scanned,
            },
            "detected_structure": {
                "headings": headings,
                "tables_count": tables_found,
                "form_widgets_count": form_widgets,
            },
            "warnings": warnings,
            "errors": errors
        }

    def _detect_headings(self, page) -> List[Dict[str, Any]]:
        """Detect headings by analyzing font sizes and bold text on a page."""
        headings = []
        try:
            blocks = page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)["blocks"]
            for block in blocks:
                if block.get("type") != 0:  # text blocks only
                    continue
                for line_data in block.get("lines", []):
                    for span in line_data.get("spans", []):
                        text = span.get("text", "").strip()
                        size = span.get("size", 12)
                        flags = span.get("flags", 0)
                        is_bold = bool(flags & 2 ** 4)  # bit 4 = bold

                        if not text or len(text) < 3 or len(text) > 120:
                            continue

                        # Heading heuristics: large font, bold, ALL CAPS, short text
                        level = 0
                        if size >= 16:
                            level = 1
                        elif size >= 13 and is_bold:
                            level = 2
                        elif is_bold and len(text) < 60:
                            level = 3
                        elif text.isupper() and len(text) < 60 and len(text) > 3:
                            level = 2

                        if level > 0:
                            headings.append({"text": text, "level": level, "fontSize": size})
        except Exception:
            pass
        return headings

    def _is_section_heading(self, line: str, headings: List[Dict]) -> bool:
        """Check if a text line matches any detected heading."""
        for h in headings:
            if h["level"] <= 2 and h["text"].strip() == line.strip():
                return True
        return False

    @staticmethod
    def _widget_type_str(widget_type: int) -> str:
        """Convert PyMuPDF widget type int to a readable string."""
        mapping = {0: "text", 1: "button", 2: "checkbox", 3: "radio",
                   4: "listbox", 5: "combobox", 6: "signature"}
        return mapping.get(widget_type, "unknown")


# ── Legacy functional interface for main_parser.py ──
def parse_pdf(file_stream: BinaryIO, file_name: str) -> dict:
    parser = PDFParser()
    return parser.parse(file_stream, file_name, "application/pdf")
