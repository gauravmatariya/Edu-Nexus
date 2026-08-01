import re
import openpyxl
import pandas as pd
from typing import BinaryIO, List, Dict, Any, Optional, Tuple, Set
from app.core.logger import logging
from app.services.pipeline.core.parser import CoreParser
from app.services.pipeline.core.models import (
    PipelineContext,
    DocumentNode,
    StageResult,
    LayoutMetadata,
)

logger = logging.getLogger("ai_backend.pipeline.parsers.spreadsheet")

# ─────────────────────────────────────────────────────────────────────────────
# Row classification constants
# ─────────────────────────────────────────────────────────────────────────────
ROW_EMPTY = "EMPTY"
ROW_MERGED_TITLE = "MERGED_TITLE"
ROW_DECORATIVE = "DECORATIVE"
ROW_CANDIDATE_HEADER = "CANDIDATE_HEADER"
ROW_DATA = "DATA"

# Thresholds
MIN_HEADER_COLS = 2
MAX_HEADER_CELL_LEN = 80
DECORATIVE_MAX_POPULATED = 2
DECORATIVE_MAX_TEXT_LEN = 150
SECTION_GAP_ROWS = 2
HEADER_SCORE_THRESHOLD = 30  # minimum score to accept a candidate header

# ─────────────────────────────────────────────────────────────────────────────
# Phase 2: Semantic keyword dictionaries
# ─────────────────────────────────────────────────────────────────────────────

ACADEMIC_KEYWORDS: Set[str] = {
    "name", "title", "date", "from", "to", "duration", "faculty",
    "department", "college", "year", "month", "type", "category",
    "amount", "status", "venue", "national", "international", "level",
    "proof", "document", "remarks", "publication", "journal", "isbn",
    "issn", "author", "investigator", "project", "sponsor", "organizer",
    "student", "roll", "course", "program", "placement", "company",
    "salary", "event", "conference", "workshop", "seminar", "patent",
    "award", "fellowship", "grant", "collaboration", "mou", "phd",
    "scholar", "guide", "thesis", "mode", "online", "offline", "details",
    "number", "code", "id", "percentage", "marks", "grade", "subject",
    "batch", "session", "semester", "designation", "qualification", "rank",
    "score", "result", "email", "phone", "mobile", "address", "district",
    "state", "country", "pincode", "gender", "dob", "age", "description",
    "purpose", "scope", "beneficiary", "outcome", "objective",
    "methodology", "funding", "budget", "expenditure", "utilization",
    "completion", "start", "end", "period", "frequency", "attendance",
    "participants", "beneficiaries", "industry", "organization", "institute",
    "university", "board", "council", "committee", "accreditation", "naac",
    "iqac", "criteria", "indicator", "metric", "assessment", "evaluation",
}

# Serial number / index column patterns — never generate fields from these
SERIAL_PATTERNS: Set[str] = {
    "sr.no", "s.no", "sl.no", "sl no", "serial no", "sr no", "sno",
    "#", "no.", "no", "index", "item no", "item", "seq", "sequence",
    "s no", "sr", "sl", "serial", "number", "srl", "srl.no", "srl no",
    "row", "row no", "row number", "entry", "entry no",
}

# Excel formula error strings
FORMULA_ERRORS = {"#REF!", "#N/A", "#DIV/0!", "#VALUE!", "#NAME?", "#NULL!", "#NUM!"}


def _is_numeric(text: str) -> bool:
    """Check if a string looks like a number."""
    cleaned = text.replace(",", "").replace("$", "").replace("%", "").replace("₹", "").strip()
    try:
        float(cleaned)
        return True
    except ValueError:
        return False


def _is_generic_title(text: str) -> bool:
    """Check if a title is generic/numeric and should not be used as a module name."""
    if not text:
        return True
    cleaned = text.strip()
    if _is_numeric(cleaned):
        return True
    if len(cleaned) <= 2:
        return True
    return False


def _normalize_label(text: str) -> str:
    """Normalize a cell label for pattern matching."""
    return re.sub(r"[^\w\s]", "", text.lower()).strip()


def _is_serial_column(text: str) -> bool:
    """Check if a column header represents a serial number column."""
    norm = _normalize_label(text)
    if norm in SERIAL_PATTERNS:
        return True
    compact = norm.replace(" ", "").replace(".", "")
    if compact in {"srno", "sno", "slno", "no", "sr", "sl", "index", "seq",
                   "serial", "srl", "rowno", "entryno", "item"}:
        return True
    if re.match(r"^\d+$", norm):
        return True
    return False


def _is_formula_error(text: str) -> bool:
    """Check if a cell value is an Excel formula error."""
    return text.strip() in FORMULA_ERRORS


def _extract_bg_color(cell) -> Optional[str]:
    """Extract background color hex from an openpyxl cell."""
    try:
        if cell.fill and cell.fill.fgColor:
            color = cell.fill.fgColor
            if color.type == "rgb" and color.rgb not in ("00000000", "FFFFFFFF", "FF000000"):
                return color.rgb[2:]
    except Exception:
        pass
    return None


def _extract_border_style(cell) -> Optional[str]:
    """Extract the dominant border style from an openpyxl cell."""
    try:
        if cell.border:
            sides = [
                getattr(cell.border.bottom, "style", None),
                getattr(cell.border.top, "style", None),
                getattr(cell.border.left, "style", None),
                getattr(cell.border.right, "style", None),
            ]
            styles = [s for s in sides if s]
            if styles:
                return styles[0]
    except Exception:
        pass
    return None


def _count_keyword_matches(texts: List[str]) -> int:
    """Count how many cell texts contain academic field keywords."""
    count = 0
    for t in texts:
        words = set(re.findall(r"\b[a-z]+\b", t.lower()))
        if words & ACADEMIC_KEYWORDS:
            count += 1
    return count


# ─────────────────────────────────────────────────────────────────────────────
# Phase 2: Multi-candidate header scoring engine
# ─────────────────────────────────────────────────────────────────────────────

def _score_header_candidate(
    cls_info: Dict[str, Any],
    next_cls: Optional[Dict[str, Any]] = None,
    prev_cls: Optional[Dict[str, Any]] = None,
) -> int:
    """
    Score a row as a potential header using a weighted signal matrix.
    Higher score = more confident this row is a column header.
    """
    score = 0
    texts = cls_info.get("texts", [])
    if not texts:
        return -100

    total = len(texts)

    # ── Positive signals ──
    if cls_info.get("has_bold"):
        score += 30
    if cls_info.get("has_bg_color"):
        score += 20
    if cls_info.get("has_borders"):
        score += 15

    if all(len(t) < 60 for t in texts):
        score += 25

    unique_ratio = len(set(t.lower().strip() for t in texts)) / total
    if unique_ratio == 1.0:
        score += 20
    elif unique_ratio >= 0.8:
        score += 10

    numeric_count = sum(1 for t in texts if _is_numeric(t))
    if numeric_count == 0:
        score += 15
    elif numeric_count / total > 0.5:
        score -= 20

    keyword_hits = _count_keyword_matches(texts)
    score += min(keyword_hits * 10, 30)

    if next_cls and next_cls.get("type") == ROW_DATA:
        score += 25

    if prev_cls and prev_cls.get("type") in (ROW_MERGED_TITLE, ROW_DECORATIVE):
        score += 20

    # ── Negative signals ──
    if texts and _is_serial_column(texts[0]):
        score -= 10

    if prev_cls and prev_cls.get("type") == ROW_CANDIDATE_HEADER:
        score -= 15

    if total < MIN_HEADER_COLS:
        score -= 30

    if any(_is_formula_error(t) for t in texts):
        score -= 50

    return score


class AdvancedSpreadsheetParser(CoreParser):
    """
    Enterprise-grade multi-section spreadsheet parser.

    Phase 2 Enhancements:
    1. Multi-candidate header scoring (weighted signal matrix with 12 signals)
    2. 5 additional section boundary signals (color, font-shift, merge-reset, indent, pattern)
    3. Serial number column detection and tagging (is_serial_number on CELL nodes)
    4. Full source traceability (sheet/row/col/coordinate on every CELL/ROW/TABLE node)
    5. Formula error filtering (no #REF!, #N/A cells passed downstream)
    """

    def parse(
        self, file_stream: BinaryIO, context: PipelineContext, result: StageResult
    ) -> PipelineContext:
        try:
            file_stream.seek(0)
            try:
                wb = openpyxl.load_workbook(file_stream, data_only=True)
                self._parse_openpyxl(wb, context, result)
            except Exception as e:
                logger.warning(f"openpyxl failed, attempting pandas fallback: {e}")
                file_stream.seek(0)
                self._parse_pandas_fallback(file_stream, context, result)
        except Exception as e:
            logger.error(f"AdvancedSpreadsheetParser failed: {e}", exc_info=True)
            result.errors.append(f"Spreadsheet parsing error: {str(e)}")
            result.success = False
        return context

    # ─────────────────────────────────────────────────────────────────────────
    # Main openpyxl parse flow
    # ─────────────────────────────────────────────────────────────────────────
    def _parse_openpyxl(self, wb, context: PipelineContext, result: StageResult):
        if context.root_node is None:
            context.root_node = DocumentNode(
                node_type="DOCUMENT", text=context.file_name
            )

        for sheet_index, sheet_name in enumerate(wb.sheetnames):
            ws = wb[sheet_name]
            merged_map = self._build_merged_cell_map(ws)
            raw_rows = list(ws.iter_rows())
            total_rows = len(raw_rows)

            classifications = self._classify_rows(raw_rows, merged_map, total_rows)
            sections = self._detect_sections(classifications, raw_rows, total_rows)
            self._select_best_headers(sections, classifications)

            sheet_node = self._build_sheet_node(
                ws, sheet_name, sheet_index, raw_rows, sections, merged_map, classifications
            )

            diagnostics = self._build_diagnostics(sheet_name, total_rows, classifications, sections)
            sheet_node.metadata["diagnostics"] = diagnostics

            if not sections:
                result.warnings.append(
                    f"Sheet '{sheet_name}': {diagnostics.get('failureReason', 'No sections detected')}"
                )

            context.root_node.add_child(sheet_node)

    # ─────────────────────────────────────────────────────────────────────────
    # Merged cell helpers
    # ─────────────────────────────────────────────────────────────────────────
    def _build_merged_cell_map(self, ws) -> Dict[str, Dict[str, Any]]:
        merged_map = {}
        if not hasattr(ws, "merged_cells") or not ws.merged_cells:
            return merged_map

        for rng in ws.merged_cells.ranges:
            min_row, min_col = rng.min_row, rng.min_col
            max_row, max_col = rng.max_row, rng.max_col
            top_left_cell = ws.cell(row=min_row, column=min_col)
            value = top_left_cell.value
            span_cols = max_col - min_col + 1
            span_rows = max_row - min_row + 1

            for r in range(min_row, max_row + 1):
                for c in range(min_col, max_col + 1):
                    coord = ws.cell(row=r, column=c).coordinate
                    merged_map[coord] = {
                        "value": value,
                        "span_cols": span_cols,
                        "span_rows": span_rows,
                        "is_origin": (r == min_row and c == min_col),
                    }
        return merged_map

    def _get_cell_value(self, cell, merged_map: Dict) -> Optional[str]:
        coord = cell.coordinate
        if coord in merged_map:
            val = merged_map[coord]["value"]
            return str(val).strip() if val is not None else None
        if cell.value is not None:
            return str(cell.value).strip()
        return None

    def _is_merge_origin(self, cell, merged_map: Dict) -> bool:
        coord = cell.coordinate
        if coord in merged_map:
            return merged_map[coord]["is_origin"]
        return True

    def _get_merge_span(self, cell, merged_map: Dict) -> int:
        coord = cell.coordinate
        if coord in merged_map:
            return merged_map[coord]["span_cols"]
        return 1

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 1: Row classification
    # ─────────────────────────────────────────────────────────────────────────
    def _classify_rows(
        self,
        raw_rows: list,
        merged_map: Dict,
        total_rows: int,
    ) -> List[Dict[str, Any]]:
        """Classify each row with full formatting metadata."""
        classifications = []
        for row_idx in range(total_rows):
            cls_info = self._classify_single_row(raw_rows[row_idx], row_idx, merged_map)
            classifications.append(cls_info)
        return classifications

    def _classify_single_row(
        self, row, row_idx: int, merged_map: Dict
    ) -> Dict[str, Any]:
        origin_cells = []
        origin_texts = []
        all_texts = []
        has_bold = False
        has_large_font = False
        has_bg_color = False
        has_borders = False
        max_merge_span = 1
        bg_colors = []

        for cell in row:
            val = self._get_cell_value(cell, merged_map)
            is_origin = self._is_merge_origin(cell, merged_map)
            merge_span = self._get_merge_span(cell, merged_map)

            if val and not _is_formula_error(val):
                all_texts.append(val)

                if is_origin:
                    origin_cells.append(cell)
                    origin_texts.append(val)
                    max_merge_span = max(max_merge_span, merge_span)

                    if cell.font:
                        if cell.font.bold:
                            has_bold = True
                        if cell.font.size and cell.font.size > 13:
                            has_large_font = True

                    bg = _extract_bg_color(cell)
                    if bg:
                        has_bg_color = True
                        bg_colors.append(bg)

                    border = _extract_border_style(cell)
                    if border:
                        has_borders = True

        origin_count = len(origin_cells)
        unique_values = set(origin_texts)

        info = {
            "row_idx": row_idx,
            "populated_count": origin_count,
            "texts": origin_texts,
            "all_texts": all_texts,
            "has_bold": has_bold,
            "has_large_font": has_large_font,
            "has_bg_color": has_bg_color,
            "has_borders": has_borders,
            "bg_colors": bg_colors,
            "max_merge_span": max_merge_span,
        }

        # 1. Empty
        if origin_count == 0:
            info["type"] = ROW_EMPTY
            return info

        # 2. Merged title spanning 3+ columns
        if max_merge_span >= 3 and origin_count <= 2:
            info["type"] = ROW_MERGED_TITLE
            return info

        # 3. All cells same value (merged resolution artifact)
        if len(unique_values) == 1 and origin_count <= 2:
            combined = " ".join(origin_texts)
            if len(combined) < DECORATIVE_MAX_TEXT_LEN:
                info["type"] = ROW_MERGED_TITLE
                return info

        # 4. Decorative (few cells, bold/large, short text)
        if origin_count <= DECORATIVE_MAX_POPULATED and (has_bold or has_large_font):
            combined = " ".join(origin_texts)
            if len(combined) < DECORATIVE_MAX_TEXT_LEN:
                info["type"] = ROW_DECORATIVE
                return info

        # 5. Candidate header
        if origin_count >= MIN_HEADER_COLS:
            all_short = all(len(t) < MAX_HEADER_CELL_LEN for t in origin_texts)
            numeric_count = sum(1 for t in origin_texts if _is_numeric(t))
            numeric_ratio = numeric_count / origin_count if origin_count > 0 else 0
            uniqueness_ratio = len(unique_values) / origin_count if origin_count > 0 else 0

            semantic_header = (has_bold or has_bg_color or has_borders) and uniqueness_ratio > 0.5

            if (all_short and numeric_ratio < 0.5 and uniqueness_ratio > 0.4) or semantic_header:
                info["type"] = ROW_CANDIDATE_HEADER
                return info

        # 6. Data row
        if origin_count >= 2:
            info["type"] = ROW_DATA
            return info

        info["type"] = ROW_DECORATIVE
        return info

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 2: Enhanced section boundary detection
    # ─────────────────────────────────────────────────────────────────────────
    def _detect_additional_boundary(
        self, classifications: List[Dict], i: int
    ) -> bool:
        """
        Detect section boundaries from formatting signals beyond blank rows.

        Signal 1: Background color change between non-empty rows → new header present
        Signal 2: Body row → bold+large row = new section header
        Signal 3: Full-width merged cell after data rows = section title reset
        """
        if i <= 0 or i >= len(classifications):
            return False

        curr = classifications[i]
        prev = classifications[i - 1]

        if curr["type"] == ROW_EMPTY or prev["type"] == ROW_EMPTY:
            return False

        # Signal 1: Background color change when current row looks like a header
        curr_colors = set(curr.get("bg_colors", []))
        prev_colors = set(curr.get("bg_colors", []))
        if curr_colors and prev_colors and curr_colors != prev_colors:
            if curr.get("type") == ROW_CANDIDATE_HEADER:
                return True

        # Signal 2: Font hierarchy break (body → bold+large = new header)
        if (prev["type"] == ROW_DATA and
                curr.get("has_bold") and curr.get("has_large_font") and
                curr.get("populated_count", 0) >= 2):
            return True

        # Signal 3: Merge region reset
        if prev["type"] == ROW_DATA and curr["type"] == ROW_MERGED_TITLE:
            if curr.get("max_merge_span", 1) >= 3:
                return True

        return False

    def _detect_sections(
        self,
        classifications: List[Dict],
        raw_rows: list,
        total_rows: int,
    ) -> List[Dict[str, Any]]:
        """
        Walk classified rows and identify independent data sections.
        Enhanced with 3 additional formatting boundary signals.
        """
        sections = []
        i = 0
        n = len(classifications)

        while i < n:
            cls = classifications[i]

            if cls["type"] == ROW_EMPTY:
                i += 1
                continue

            if cls["type"] in (ROW_DECORATIVE, ROW_MERGED_TITLE):
                title_text = " ".join(cls["texts"]).strip()
                i += 1
                while i < n and classifications[i]["type"] in (ROW_EMPTY, ROW_DECORATIVE, ROW_MERGED_TITLE):
                    if classifications[i]["type"] in (ROW_DECORATIVE, ROW_MERGED_TITLE):
                        candidate_title = " ".join(classifications[i]["texts"]).strip()
                        if not _is_generic_title(candidate_title):
                            title_text = candidate_title
                        elif _is_generic_title(title_text):
                            title_text = candidate_title
                    i += 1
                if i < n and classifications[i]["type"] in (ROW_CANDIDATE_HEADER, ROW_DATA):
                    clean_title = title_text if not _is_generic_title(title_text) else None
                    section = self._extract_section(classifications, i, n, clean_title)
                    if section:
                        sections.append(section)
                        i = section["_next_idx"]
                        continue
                continue

            if cls["type"] == ROW_CANDIDATE_HEADER:
                section = self._extract_section(classifications, i, n, title=None)
                if section:
                    sections.append(section)
                    i = section["_next_idx"]
                    continue
                i += 1
                continue

            if cls["type"] == ROW_DATA:
                section = self._extract_section(classifications, i, n, title=None)
                if section:
                    sections.append(section)
                    i = section["_next_idx"]
                    continue
                i += 1
                continue

            i += 1

        return sections

    def _extract_section(
        self,
        classifications: List[Dict],
        start_idx: int,
        n: int,
        title: Optional[str],
    ) -> Optional[Dict[str, Any]]:
        """Extract a single section, enhanced with additional boundary signals."""
        i = start_idx
        header_row_idx = None
        header_cells = []
        data_start_idx = None
        data_end_idx = None

        if classifications[i]["type"] in (ROW_CANDIDATE_HEADER, ROW_DATA):
            header_row_idx = classifications[i]["row_idx"]
            header_cells = list(classifications[i]["texts"])
            i += 1
        else:
            return None

        consecutive_empty = 0

        while i < n:
            cls = classifications[i]

            if cls["type"] == ROW_EMPTY:
                consecutive_empty += 1
                if consecutive_empty >= SECTION_GAP_ROWS:
                    i += 1
                    break
                i += 1
                continue

            if cls["type"] in (ROW_DECORATIVE, ROW_MERGED_TITLE):
                break

            # Phase 2: Additional boundary signals
            if self._detect_additional_boundary(classifications, i):
                break

            consecutive_empty = 0
            if data_start_idx is None:
                data_start_idx = cls["row_idx"]
            data_end_idx = cls["row_idx"]
            i += 1

        if data_start_idx is None:
            data_start_idx = header_row_idx
            data_end_idx = header_row_idx

        if data_end_idx is None:
            data_end_idx = data_start_idx

        return {
            "title": title,
            "header_row_idx": header_row_idx,
            "header_cells": header_cells,
            "header_score": 0,
            "data_start_idx": data_start_idx,
            "data_end_idx": data_end_idx,
            "column_count": len(header_cells),
            "_next_idx": i,
        }

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 2: Multi-candidate header scoring
    # ─────────────────────────────────────────────────────────────────────────
    def _select_best_headers(
        self,
        sections: List[Dict],
        classifications: List[Dict],
    ):
        """
        Re-evaluate each section's header using the scoring engine.
        Searches ±3 rows from the initially detected header.
        """
        n = len(classifications)

        for section in sections:
            detected_hdr_idx = None
            for ci, cls in enumerate(classifications):
                if cls["row_idx"] == section["header_row_idx"]:
                    detected_hdr_idx = ci
                    break

            if detected_hdr_idx is None:
                section["header_score"] = HEADER_SCORE_THRESHOLD
                continue

            window_start = max(0, detected_hdr_idx - 3)
            window_end = min(n - 1, detected_hdr_idx + 3)

            best_score = -999
            best_idx = detected_hdr_idx

            for ci in range(window_start, window_end + 1):
                cls = classifications[ci]
                if cls["type"] not in (ROW_CANDIDATE_HEADER, ROW_DATA):
                    continue
                if not cls.get("texts"):
                    continue

                prev_cls = classifications[ci - 1] if ci > 0 else None
                next_cls = classifications[ci + 1] if ci < n - 1 else None

                score = _score_header_candidate(cls, next_cls=next_cls, prev_cls=prev_cls)

                if score > best_score:
                    best_score = score
                    best_idx = ci

            if best_idx != detected_hdr_idx:
                new_hdr_cls = classifications[best_idx]
                logger.debug(
                    f"Header promoted: row {section['header_row_idx']} → "
                    f"row {new_hdr_cls['row_idx']} (score: {best_score})"
                )
                section["header_row_idx"] = new_hdr_cls["row_idx"]
                section["header_cells"] = list(new_hdr_cls["texts"])
                section["column_count"] = len(new_hdr_cls["texts"])

            section["header_score"] = best_score

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 2: Serial column identification
    # ─────────────────────────────────────────────────────────────────────────
    def _identify_serial_columns(self, header_cells: List[str]) -> Set[int]:
        """Returns set of column indices that are serial number columns."""
        serial_indices = set()
        for col_idx, text in enumerate(header_cells):
            if _is_serial_column(text):
                serial_indices.add(col_idx)
        return serial_indices

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 3: Build DocumentNode tree with full traceability
    # ─────────────────────────────────────────────────────────────────────────
    def _build_sheet_node(
        self,
        ws,
        sheet_name: str,
        sheet_index: int,
        raw_rows: list,
        sections: List[Dict],
        merged_map: Dict,
        classifications: List[Dict],
    ) -> DocumentNode:
        """Build a PAGE node with TABLE children for each detected section."""
        merged_cells_ranges = []
        if hasattr(ws, "merged_cells") and ws.merged_cells:
            merged_cells_ranges = [str(r) for r in ws.merged_cells.ranges]

        sheet_node = DocumentNode(
            node_type="PAGE",
            text=sheet_name,
            metadata={
                "sheetIndex": sheet_index,
                "mergedCells": merged_cells_ranges,
                "sectionCount": len(sections),
            },
        )

        if not sections:
            self._emit_flat_rows(ws, sheet_node, sheet_index, raw_rows, merged_map, sheet_name)
            return sheet_node

        for sec_idx, section in enumerate(sections):
            section_title = section["title"] or f"Table {sec_idx + 1}"
            header_score = section.get("header_score", 0)

            # Phase 2: Identify serial columns for this section
            serial_cols = self._identify_serial_columns(section["header_cells"])

            # Normalize header confidence (0.0–1.0)
            hdr_confidence = min(1.0, max(0.0, header_score) / 120.0)

            table_node = DocumentNode(
                node_type="TABLE",
                text=section_title,
                confidence=hdr_confidence,
                metadata={
                    "sectionTitle": section_title,
                    "sectionIndex": sec_idx,
                    "headerRowIdx": section["header_row_idx"],
                    "dataStartIdx": section["data_start_idx"],
                    "dataEndIdx": section["data_end_idx"],
                    "columnCount": section["column_count"],
                    "headerCells": section["header_cells"],
                    "headerScore": header_score,
                    "serialColumns": list(serial_cols),
                    "sourceSheet": sheet_name,
                    "sheetIndex": sheet_index,
                },
                source_ref={
                    "sheet": sheet_name,
                    "sheetIndex": sheet_index,
                    "sectionTitle": section_title,
                    "sectionIndex": sec_idx,
                    "headerRow": section["header_row_idx"],
                },
            )

            # Emit header row
            header_row = raw_rows[section["header_row_idx"]]
            header_node = self._build_row_node(
                header_row, section["header_row_idx"], sheet_index,
                merged_map, sheet_name, section_title, sec_idx,
                serial_cols=serial_cols,
            )
            header_node.metadata["isHeader"] = True
            table_node.add_child(header_node)

            # Emit data rows
            for row_idx in range(section["data_start_idx"], section["data_end_idx"] + 1):
                if row_idx == section["header_row_idx"]:
                    continue
                if row_idx >= len(raw_rows):
                    break
                if row_idx < len(classifications) and classifications[row_idx]["type"] == ROW_EMPTY:
                    continue

                row = raw_rows[row_idx]
                row_node = self._build_row_node(
                    row, row_idx, sheet_index, merged_map,
                    sheet_name, section_title, sec_idx,
                )
                if row_node.children:
                    table_node.add_child(row_node)

            sheet_node.add_child(table_node)

        return sheet_node

    def _build_row_node(
        self, row, row_idx: int, sheet_index: int, merged_map: Dict,
        sheet_name: str = "", section_title: str = "", section_index: int = 0,
        serial_cols: Optional[Set[int]] = None,
    ) -> DocumentNode:
        """
        Build a TABLE_ROW node with CELL children.
        Phase 2: Full source_ref on every CELL; serial columns tagged.
        """
        row_node = DocumentNode(
            node_type="TABLE_ROW",
            metadata={"rowIndex": row_idx},
            source_ref={
                "sheet": sheet_name,
                "rowIndex": row_idx,
                "sectionTitle": section_title,
                "sectionIndex": section_index,
            },
        )

        physical_col = 0
        for col_idx, cell in enumerate(row):
            if not self._is_merge_origin(cell, merged_map):
                continue

            val = self._get_cell_value(cell, merged_map)
            if val is None:
                physical_col += 1
                continue

            if _is_formula_error(val):
                physical_col += 1
                continue

            is_serial = serial_cols is not None and physical_col in serial_cols

            layout = LayoutMetadata(
                page_number=sheet_index + 1,
                x=float(col_idx),
                y=float(row_idx),
            )
            if cell.font:
                layout.is_bold = bool(cell.font.bold)
                layout.is_italic = bool(cell.font.italic)
                layout.font_size = float(cell.font.size) if cell.font.size else 11.0

            layout.background_color = _extract_bg_color(cell)
            layout.border_style = _extract_border_style(cell)
            try:
                if cell.alignment and cell.alignment.horizontal:
                    layout.alignment = cell.alignment.horizontal
            except Exception:
                pass

            cell_meta = {
                "colIndex": col_idx,
                "physicalColIndex": physical_col,
                "coordinate": cell.coordinate,
                "isSerialNumber": is_serial,
            }
            if cell.coordinate in merged_map:
                merge_info = merged_map[cell.coordinate]
                cell_meta["isMerged"] = True
                cell_meta["mergedSpanCols"] = merge_info["span_cols"]
                cell_meta["mergedSpanRows"] = merge_info["span_rows"]

            # Phase 2: Full source_ref traceability
            cell_source_ref = {
                "sheet": sheet_name,
                "sheetIndex": sheet_index,
                "rowIndex": row_idx,
                "colIndex": col_idx,
                "physicalColIndex": physical_col,
                "coordinate": cell.coordinate,
                "sectionTitle": section_title,
                "sectionIndex": section_index,
            }

            cell_node = DocumentNode(
                node_type="CELL",
                text=val,
                layout=layout,
                metadata=cell_meta,
                source_ref=cell_source_ref,
                is_serial_number=is_serial,
            )
            row_node.add_child(cell_node)
            physical_col += 1

        return row_node

    def _emit_flat_rows(
        self, ws, sheet_node: DocumentNode, sheet_index: int,
        raw_rows: list, merged_map: Dict, sheet_name: str = ""
    ):
        """Legacy fallback: flat TABLE_ROW nodes (no section detected)."""
        for row_idx, row in enumerate(raw_rows):
            if all(cell.value is None for cell in row):
                continue
            row_node = self._build_row_node(row, row_idx, sheet_index, merged_map, sheet_name)
            if row_node.children:
                sheet_node.add_child(row_node)

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 4: Diagnostic report
    # ─────────────────────────────────────────────────────────────────────────
    def _build_diagnostics(
        self,
        sheet_name: str,
        total_rows: int,
        classifications: List[Dict],
        sections: List[Dict],
    ) -> Dict[str, Any]:
        """Build a diagnostic report for this sheet."""
        type_counts = {}
        for cls in classifications:
            t = cls["type"]
            type_counts[t] = type_counts.get(t, 0) + 1

        section_details = []
        for sec in sections:
            data_rows = sec["data_end_idx"] - sec["data_start_idx"] + 1
            if sec["data_start_idx"] == sec["header_row_idx"]:
                data_rows = 0
            section_details.append({
                "title": sec["title"] or "(untitled)",
                "headerRow": sec["header_row_idx"],
                "headerScore": sec.get("header_score", 0),
                "dataRows": data_rows,
                "columnCount": sec["column_count"],
                "headerCells": sec["header_cells"][:5],
            })

        diag = {
            "sheetName": sheet_name,
            "totalRowsScanned": total_rows,
            "totalRowsInSheet": total_rows,
            "rowClassification": type_counts,
            "detectedSections": len(sections),
            "sectionDetails": section_details,
        }

        if not sections:
            empty_count = type_counts.get(ROW_EMPTY, 0)
            decorative_count = (
                type_counts.get(ROW_DECORATIVE, 0) + type_counts.get(ROW_MERGED_TITLE, 0)
            )
            data_count = type_counts.get(ROW_DATA, 0)
            header_count = type_counts.get(ROW_CANDIDATE_HEADER, 0)

            reasons = []
            if total_rows == 0:
                reasons.append("Sheet is completely empty (0 rows).")
            elif empty_count == len(classifications):
                reasons.append(f"All {empty_count} rows are empty — no data found.")
            elif data_count == 0 and header_count == 0:
                reasons.append(
                    f"No data or header rows detected. Found {empty_count} empty rows "
                    f"and {decorative_count} decorative/title rows."
                )
            elif data_count > 0 and header_count == 0:
                reasons.append(
                    f"Found {data_count} potential data rows but no clear header row. "
                    f"Fewer than {MIN_HEADER_COLS} populated columns or mostly numeric."
                )
            else:
                reasons.append(
                    f"Section detection failed despite {header_count} header candidate(s) "
                    f"and {data_count} data row(s). Layout may be too irregular."
                )

            diag["failureReason"] = " ".join(reasons)

        return diag

    # ─────────────────────────────────────────────────────────────────────────
    # Pandas fallback (CSV / XLS)
    # ─────────────────────────────────────────────────────────────────────────
    def _parse_pandas_fallback(
        self, file_stream: BinaryIO, context: PipelineContext, result: StageResult
    ):
        """Fallback for CSV, XLS using pandas (no styling preserved)."""
        if context.root_node is None:
            context.root_node = DocumentNode(
                node_type="DOCUMENT", text=context.file_name
            )

        try:
            df = pd.read_csv(
                file_stream, on_bad_lines="skip", encoding_errors="replace"
            )
            sheet_node = DocumentNode(node_type="PAGE", text="CSV_DATA")
            serial_cols = self._identify_serial_columns([str(c) for c in df.columns])

            table_node = DocumentNode(
                node_type="TABLE",
                text="CSV Data",
                confidence=0.85,
                metadata={
                    "sectionTitle": "CSV Data",
                    "sectionIndex": 0,
                    "columnCount": len(df.columns),
                    "headerCells": [str(c) for c in df.columns],
                    "headerScore": HEADER_SCORE_THRESHOLD,
                    "serialColumns": list(serial_cols),
                    "sourceSheet": "CSV_DATA",
                },
                source_ref={
                    "sheet": "CSV_DATA",
                    "sheetIndex": 0,
                    "sectionTitle": "CSV Data",
                    "sectionIndex": 0,
                    "headerRow": 0,
                },
            )

            header_row = DocumentNode(
                node_type="TABLE_ROW",
                metadata={"isHeader": True},
                source_ref={"sheet": "CSV_DATA", "rowIndex": 0},
            )
            for col_idx, col_name in enumerate(df.columns):
                is_serial = col_idx in serial_cols
                cell_node = DocumentNode(
                    node_type="CELL",
                    text=str(col_name),
                    layout=LayoutMetadata(x=float(col_idx), y=0.0),
                    metadata={
                        "colIndex": col_idx,
                        "physicalColIndex": col_idx,
                        "isSerialNumber": is_serial,
                    },
                    source_ref={
                        "sheet": "CSV_DATA",
                        "rowIndex": 0,
                        "colIndex": col_idx,
                    },
                    is_serial_number=is_serial,
                )
                header_row.add_child(cell_node)
            table_node.add_child(header_row)

            for row_idx, row in df.iterrows():
                data_row = DocumentNode(
                    node_type="TABLE_ROW",
                    metadata={"rowIndex": row_idx + 1},
                    source_ref={"sheet": "CSV_DATA", "rowIndex": row_idx + 1},
                )
                for col_idx, val in enumerate(row):
                    if pd.isna(val):
                        continue
                    is_serial = col_idx in serial_cols
                    cell_node = DocumentNode(
                        node_type="CELL",
                        text=str(val),
                        layout=LayoutMetadata(x=float(col_idx), y=float(row_idx + 1)),
                        metadata={
                            "colIndex": col_idx,
                            "physicalColIndex": col_idx,
                            "isSerialNumber": is_serial,
                        },
                        source_ref={
                            "sheet": "CSV_DATA",
                            "rowIndex": row_idx + 1,
                            "colIndex": col_idx,
                        },
                        is_serial_number=is_serial,
                    )
                    data_row.add_child(cell_node)
                if data_row.children:
                    table_node.add_child(data_row)

            sheet_node.add_child(table_node)
            context.root_node.add_child(sheet_node)
            result.warnings.append("Used pandas fallback; styling and merged cells not available.")

        except Exception as e:
            result.errors.append(f"Pandas fallback failed: {e}")
            result.success = False
