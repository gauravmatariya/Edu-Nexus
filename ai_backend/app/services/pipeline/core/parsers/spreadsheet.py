import openpyxl
import pandas as pd
from typing import BinaryIO, List, Dict, Any, Optional, Tuple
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
MIN_HEADER_COLS = 3
MAX_HEADER_CELL_LEN = 50
DECORATIVE_MAX_POPULATED = 2
DECORATIVE_MAX_TEXT_LEN = 80
SECTION_GAP_ROWS = 2  # consecutive empty rows = section boundary
MAX_SCAN_ROWS = 500   # cap per sheet for classification phase


class AdvancedSpreadsheetParser(CoreParser):
    """
    Multi-section spreadsheet parser.

    Instead of treating each worksheet as a single continuous table, this parser:
    1. Classifies every row (EMPTY / MERGED_TITLE / DECORATIVE / CANDIDATE_HEADER / DATA)
    2. Detects independent section boundaries (blank gaps, title rows)
    3. Identifies the header row for each section by column pattern analysis
    4. Emits TABLE nodes per section (not flat TABLE_ROW nodes)
    5. Attaches diagnostic metadata when detection fails
    """

    # ─────────────────────────────────────────────────────────────────────────
    # Public entry point
    # ─────────────────────────────────────────────────────────────────────────
    def parse(
        self, file_stream: BinaryIO, context: PipelineContext, result: StageResult
    ) -> PipelineContext:
        try:
            file_stream.seek(0)
            try:
                wb = openpyxl.load_workbook(file_stream, data_only=True)
                self._parse_openpyxl(wb, context, result)
            except Exception as e:
                logger.warning(
                    f"openpyxl failed, attempting pandas fallback: {e}"
                )
                file_stream.seek(0)
                self._parse_pandas_fallback(file_stream, context, result)
        except Exception as e:
            logger.error(f"AdvancedSpreadsheetParser failed: {e}", exc_info=True)
            result.errors.append(f"Spreadsheet parsing error: {str(e)}")
            result.success = False
        return context

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 1-4: Intelligent openpyxl parsing
    # ─────────────────────────────────────────────────────────────────────────
    def _parse_openpyxl(self, wb, context: PipelineContext, result: StageResult):
        if context.root_node is None:
            context.root_node = DocumentNode(
                node_type="DOCUMENT", text=context.file_name
            )

        for sheet_index, sheet_name in enumerate(wb.sheetnames):
            ws = wb[sheet_name]

            # ── Build merged-cell lookup ──
            merged_map = self._build_merged_cell_map(ws)

            # ── Load all rows into memory for multi-pass analysis ──
            raw_rows = list(ws.iter_rows())
            total_rows = len(raw_rows)

            # ── Phase 1: Classify every row ──
            classifications = self._classify_rows(raw_rows, merged_map, total_rows)

            # ── Phase 2: Detect section boundaries ──
            sections = self._detect_sections(classifications, raw_rows, total_rows)

            # ── Phase 3: Build DocumentNode tree ──
            sheet_node = self._build_sheet_node(
                ws, sheet_name, sheet_index, raw_rows, sections, merged_map, classifications
            )

            # ── Phase 4: Attach diagnostics ──
            diagnostics = self._build_diagnostics(
                sheet_name, total_rows, classifications, sections
            )
            sheet_node.metadata["diagnostics"] = diagnostics

            if not sections:
                result.warnings.append(
                    f"Sheet '{sheet_name}': {diagnostics['failureReason']}"
                )

            context.root_node.add_child(sheet_node)

    # ─────────────────────────────────────────────────────────────────────────
    # Merged cell helpers
    # ─────────────────────────────────────────────────────────────────────────
    def _build_merged_cell_map(self, ws) -> Dict[str, Dict[str, Any]]:
        """
        Returns a dict keyed by cell coordinate (e.g. 'B3') mapping to
        { 'value': <top-left value>, 'span_cols': int, 'span_rows': int }.
        """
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
        """Get the effective value of a cell, resolving merged cells."""
        coord = cell.coordinate
        if coord in merged_map:
            val = merged_map[coord]["value"]
            return str(val).strip() if val is not None else None
        if cell.value is not None:
            return str(cell.value).strip()
        return None

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 1: Row classification
    # ─────────────────────────────────────────────────────────────────────────
    def _classify_rows(
        self,
        raw_rows: list,
        merged_map: Dict,
        total_rows: int,
    ) -> List[Dict[str, Any]]:
        """Classify each row into EMPTY / MERGED_TITLE / DECORATIVE / CANDIDATE_HEADER / DATA."""
        classifications = []
        scan_limit = min(total_rows, MAX_SCAN_ROWS)

        for row_idx in range(scan_limit):
            row = raw_rows[row_idx]
            cls_info = self._classify_single_row(row, row_idx, merged_map)
            classifications.append(cls_info)

        # If the sheet has more rows beyond scan_limit, classify them all as DATA
        for row_idx in range(scan_limit, total_rows):
            classifications.append({
                "row_idx": row_idx,
                "type": ROW_DATA,
                "populated_count": 0,
                "texts": [],
            })

        return classifications

    def _classify_single_row(
        self, row, row_idx: int, merged_map: Dict
    ) -> Dict[str, Any]:
        """Classify a single row."""
        populated = []
        texts = []
        has_bold = False
        has_large_font = False
        in_merged_wide = False

        for cell in row:
            coord = cell.coordinate
            val = self._get_cell_value(cell, merged_map)

            if val:
                populated.append(cell)
                texts.append(val)

                # Check if this cell is part of a wide merge (3+ cols)
                if coord in merged_map and merged_map[coord]["span_cols"] >= 3:
                    in_merged_wide = True

                # Font analysis
                if cell.font:
                    if cell.font.bold:
                        has_bold = True
                    if cell.font.size and cell.font.size > 14:
                        has_large_font = True

        pop_count = len(populated)
        info = {
            "row_idx": row_idx,
            "populated_count": pop_count,
            "texts": texts,
            "has_bold": has_bold,
            "has_large_font": has_large_font,
        }

        # ── Classification logic ──

        # 1. Empty
        if pop_count == 0:
            info["type"] = ROW_EMPTY
            return info

        # 2. Merged title (wide merge spanning most columns)
        if in_merged_wide and pop_count <= 2:
            combined_text = " ".join(texts)
            if len(combined_text) < DECORATIVE_MAX_TEXT_LEN:
                info["type"] = ROW_MERGED_TITLE
                return info

        # 3. Decorative row (few cells, bold/large, short text — likely a section title)
        if pop_count <= DECORATIVE_MAX_POPULATED and (has_bold or has_large_font):
            combined_text = " ".join(texts)
            if len(combined_text) < DECORATIVE_MAX_TEXT_LEN:
                info["type"] = ROW_DECORATIVE
                return info

        # 4. Candidate header (3+ cells, all short text, no dominant numerics)
        if pop_count >= MIN_HEADER_COLS:
            all_short = all(len(t) < MAX_HEADER_CELL_LEN for t in texts)
            numeric_count = sum(1 for t in texts if self._is_numeric(t))
            numeric_ratio = numeric_count / pop_count if pop_count > 0 else 0

            if all_short and numeric_ratio < 0.4:
                info["type"] = ROW_CANDIDATE_HEADER
                return info

        # 5. Data row
        if pop_count >= 2:
            info["type"] = ROW_DATA
            return info

        # Fallback: single-cell rows that aren't bold/large → decorative
        info["type"] = ROW_DECORATIVE
        return info

    @staticmethod
    def _is_numeric(text: str) -> bool:
        """Check if a string looks like a number."""
        cleaned = text.replace(",", "").replace("$", "").replace("%", "").replace("₹", "").strip()
        try:
            float(cleaned)
            return True
        except ValueError:
            return False

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 2: Section boundary detection
    # ─────────────────────────────────────────────────────────────────────────
    def _detect_sections(
        self,
        classifications: List[Dict],
        raw_rows: list,
        total_rows: int,
    ) -> List[Dict[str, Any]]:
        """
        Walk classified rows and identify independent data sections.

        A section is: an optional title/decorative row, followed by a header row,
        followed by 1+ data rows, terminated by 2+ empty rows or EOF.
        """
        sections = []
        i = 0
        n = len(classifications)

        while i < n:
            cls = classifications[i]

            # Skip empty rows
            if cls["type"] == ROW_EMPTY:
                i += 1
                continue

            # Skip decorative/merged titles — but remember them as potential section titles
            if cls["type"] in (ROW_DECORATIVE, ROW_MERGED_TITLE):
                # Look ahead: is there a header or data section following?
                title_text = " ".join(cls["texts"]).strip()
                title_row_idx = i
                i += 1
                # Skip any additional consecutive decorative/empty rows
                while i < n and classifications[i]["type"] in (ROW_EMPTY, ROW_DECORATIVE, ROW_MERGED_TITLE):
                    if classifications[i]["type"] in (ROW_DECORATIVE, ROW_MERGED_TITLE):
                        title_text = " ".join(classifications[i]["texts"]).strip()
                    i += 1
                # Now check if next is a header or data
                if i < n and classifications[i]["type"] in (ROW_CANDIDATE_HEADER, ROW_DATA):
                    section = self._extract_section(classifications, i, n, title_text)
                    if section:
                        sections.append(section)
                        i = section["data_end_idx"] + 1
                        continue
                continue

            # Found a candidate header — start a new section
            if cls["type"] == ROW_CANDIDATE_HEADER:
                section = self._extract_section(classifications, i, n, title=None)
                if section:
                    sections.append(section)
                    i = section["data_end_idx"] + 1
                    continue
                i += 1
                continue

            # Found a data row without a preceding header — treat first data row as header
            if cls["type"] == ROW_DATA:
                section = self._extract_section(classifications, i, n, title=None)
                if section:
                    sections.append(section)
                    i = section["data_end_idx"] + 1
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
        """
        Extract a single section starting at start_idx.
        Returns section metadata or None if no valid data rows found.
        """
        i = start_idx
        header_row_idx = None
        data_start_idx = None
        data_end_idx = None

        # Determine header
        if classifications[i]["type"] == ROW_CANDIDATE_HEADER:
            header_row_idx = classifications[i]["row_idx"]
            header_cells = classifications[i]["texts"]
            i += 1
        elif classifications[i]["type"] == ROW_DATA:
            # Use first data row as header (best guess)
            header_row_idx = classifications[i]["row_idx"]
            header_cells = classifications[i]["texts"]
            i += 1
        else:
            return None

        # Collect data rows until gap or end
        consecutive_empty = 0
        data_start_idx = classifications[i]["row_idx"] if i < n else None

        while i < n:
            cls = classifications[i]
            if cls["type"] == ROW_EMPTY:
                consecutive_empty += 1
                if consecutive_empty >= SECTION_GAP_ROWS:
                    break
                i += 1
                continue

            if cls["type"] in (ROW_DECORATIVE, ROW_MERGED_TITLE):
                # A new decorative row after data means new section
                break

            # DATA or another CANDIDATE_HEADER within the same section
            consecutive_empty = 0
            data_end_idx = cls["row_idx"]
            i += 1

        if data_start_idx is None:
            # No data rows after header — still valid if header has content
            data_start_idx = header_row_idx
            data_end_idx = header_row_idx

        if data_end_idx is None:
            data_end_idx = data_start_idx if data_start_idx else header_row_idx

        return {
            "title": title,
            "header_row_idx": header_row_idx,
            "header_cells": header_cells,
            "data_start_idx": data_start_idx,
            "data_end_idx": data_end_idx,
            "column_count": len(header_cells),
        }

    # ─────────────────────────────────────────────────────────────────────────
    # Phase 3: Build DocumentNode tree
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
            # Fallback: emit all non-empty rows as flat TABLE_ROW nodes (legacy behavior)
            self._emit_flat_rows(ws, sheet_node, sheet_index, raw_rows, merged_map)
            return sheet_node

        for sec_idx, section in enumerate(sections):
            section_title = section["title"] or f"Table {sec_idx + 1}"

            table_node = DocumentNode(
                node_type="TABLE",
                text=section_title,
                metadata={
                    "sectionTitle": section_title,
                    "sectionIndex": sec_idx,
                    "headerRowIdx": section["header_row_idx"],
                    "dataStartIdx": section["data_start_idx"],
                    "dataEndIdx": section["data_end_idx"],
                    "columnCount": section["column_count"],
                },
            )

            # Emit header row
            header_row = raw_rows[section["header_row_idx"]]
            header_node = self._build_row_node(
                header_row, section["header_row_idx"], sheet_index, merged_map
            )
            header_node.metadata["isHeader"] = True
            table_node.add_child(header_node)

            # Emit data rows
            for row_idx in range(section["data_start_idx"], section["data_end_idx"] + 1):
                if row_idx == section["header_row_idx"]:
                    continue  # skip header, already emitted
                if row_idx >= len(raw_rows):
                    break

                # Skip empty rows within the section
                if row_idx < len(classifications) and classifications[row_idx]["type"] == ROW_EMPTY:
                    continue

                row = raw_rows[row_idx]
                row_node = self._build_row_node(
                    row, row_idx, sheet_index, merged_map
                )
                if row_node.children:
                    table_node.add_child(row_node)

            sheet_node.add_child(table_node)

        return sheet_node

    def _build_row_node(
        self, row, row_idx: int, sheet_index: int, merged_map: Dict
    ) -> DocumentNode:
        """Build a TABLE_ROW node with CELL children."""
        row_node = DocumentNode(
            node_type="TABLE_ROW", metadata={"rowIndex": row_idx}
        )

        for col_idx, cell in enumerate(row):
            val = self._get_cell_value(cell, merged_map)
            if val is None:
                continue

            layout = LayoutMetadata(
                page_number=sheet_index + 1, x=float(col_idx), y=float(row_idx)
            )
            if cell.font:
                layout.is_bold = bool(cell.font.bold)
                layout.is_italic = bool(cell.font.italic)
                layout.font_size = float(cell.font.size) if cell.font.size else 11.0

            cell_meta = {
                "colIndex": col_idx,
                "coordinate": cell.coordinate,
                "numberFormat": cell.number_format,
            }
            # Annotate merged cells
            if cell.coordinate in merged_map:
                merge_info = merged_map[cell.coordinate]
                cell_meta["isMerged"] = True
                cell_meta["mergedSpanCols"] = merge_info["span_cols"]
                cell_meta["mergedSpanRows"] = merge_info["span_rows"]
                cell_meta["isMergeOrigin"] = merge_info["is_origin"]

            cell_node = DocumentNode(
                node_type="CELL",
                text=val,
                layout=layout,
                metadata=cell_meta,
            )
            row_node.add_child(cell_node)

        return row_node

    def _emit_flat_rows(
        self, ws, sheet_node: DocumentNode, sheet_index: int,
        raw_rows: list, merged_map: Dict
    ):
        """Legacy fallback: emit all non-empty rows as flat TABLE_ROW nodes."""
        for row_idx, row in enumerate(raw_rows):
            if all(cell.value is None for cell in row):
                continue
            row_node = self._build_row_node(row, row_idx, sheet_index, merged_map)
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
                "dataRows": data_rows,
                "columnCount": sec["column_count"],
            })

        diag = {
            "sheetName": sheet_name,
            "totalRowsScanned": min(total_rows, MAX_SCAN_ROWS),
            "totalRowsInSheet": total_rows,
            "rowClassification": type_counts,
            "detectedSections": len(sections),
            "sectionDetails": section_details,
        }

        if not sections:
            empty_count = type_counts.get(ROW_EMPTY, 0)
            decorative_count = type_counts.get(ROW_DECORATIVE, 0) + type_counts.get(ROW_MERGED_TITLE, 0)
            data_count = type_counts.get(ROW_DATA, 0)
            header_count = type_counts.get(ROW_CANDIDATE_HEADER, 0)

            reasons = []
            if total_rows == 0:
                reasons.append("Sheet is completely empty (0 rows).")
            elif empty_count == len(classifications):
                reasons.append(
                    f"All {empty_count} scanned rows are empty — no data found."
                )
            elif data_count == 0 and header_count == 0:
                reasons.append(
                    f"No data or header rows detected. Found {empty_count} empty rows "
                    f"and {decorative_count} decorative/title rows. The sheet may contain "
                    f"only formatting or labels without tabular data."
                )
            elif data_count > 0 and header_count == 0:
                reasons.append(
                    f"Found {data_count} potential data rows but no clear header row. "
                    f"Data rows had fewer than {MIN_HEADER_COLS} populated columns or "
                    f"contained mostly numeric values."
                )
            else:
                reasons.append(
                    f"Section detection failed despite finding {header_count} candidate "
                    f"header(s) and {data_count} data row(s). The layout may be too "
                    f"irregular for automatic detection."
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

            # Wrap as a single TABLE section
            table_node = DocumentNode(
                node_type="TABLE",
                text="CSV Data",
                metadata={
                    "sectionTitle": "CSV Data",
                    "sectionIndex": 0,
                    "columnCount": len(df.columns),
                },
            )

            # Headers
            header_row = DocumentNode(
                node_type="TABLE_ROW", metadata={"isHeader": True}
            )
            for col_idx, col_name in enumerate(df.columns):
                cell_node = DocumentNode(
                    node_type="CELL",
                    text=str(col_name),
                    layout=LayoutMetadata(x=float(col_idx), y=0.0),
                )
                header_row.add_child(cell_node)
            table_node.add_child(header_row)

            # Data Rows
            for row_idx, row in df.iterrows():
                data_row = DocumentNode(
                    node_type="TABLE_ROW", metadata={"rowIndex": row_idx + 1}
                )
                for col_idx, val in enumerate(row):
                    if pd.isna(val):
                        continue
                    cell_node = DocumentNode(
                        node_type="CELL",
                        text=str(val),
                        layout=LayoutMetadata(x=float(col_idx), y=float(row_idx + 1)),
                    )
                    data_row.add_child(cell_node)
                if data_row.children:
                    table_node.add_child(data_row)

            sheet_node.add_child(table_node)
            context.root_node.add_child(sheet_node)
            result.warnings.append(
                "Used pandas fallback; styling and merged cells lost."
            )

        except Exception as e:
            result.errors.append(f"Pandas fallback failed: {e}")
            result.success = False
