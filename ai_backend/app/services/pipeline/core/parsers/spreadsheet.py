import pandas as pd
import openpyxl
from typing import BinaryIO
from app.core.logger import logging
from app.services.pipeline.core.parser import CoreParser
from app.services.pipeline.core.models import (
    PipelineContext,
    DocumentNode,
    StageResult,
    LayoutMetadata,
)

logger = logging.getLogger("ai_backend.pipeline.parsers.spreadsheet")


class AdvancedSpreadsheetParser(CoreParser):
    """
    Python-first spreadsheet parser supporting detailed structural extraction.
    Preserves workbook structure, sheet names, merged cells, coordinates, and basic styling.
    Outputs a DocumentNode tree instead of flattened strings.
    """

    def parse(
        self, file_stream: BinaryIO, context: PipelineContext, result: StageResult
    ) -> PipelineContext:
        try:
            file_stream.seek(0)

            # Use openpyxl for detailed extraction of .xlsx
            # (Fallback to pandas for CSV/XLS could be added here)
            try:
                wb = openpyxl.load_workbook(file_stream, data_only=True)
                self._parse_openpyxl(wb, context, result)
            except Exception as e:
                logger.warning(
                    f"openpyxl failed to load workbook, attempting pandas fallback: {e}"
                )
                file_stream.seek(0)
                self._parse_pandas_fallback(file_stream, context, result)

        except Exception as e:
            logger.error(f"AdvancedSpreadsheetParser failed: {e}", exc_info=True)
            result.errors.append(f"Spreadsheet parsing error: {str(e)}")
            result.success = False

        return context

    def _parse_openpyxl(self, wb, context: PipelineContext, result: StageResult):
        """Extracts sheets, rows, and cells into DocumentNodes with LayoutMetadata."""
        if context.root_node is None:
            context.root_node = DocumentNode(
                node_type="DOCUMENT", text=context.file_name
            )

        for sheet_index, sheet_name in enumerate(wb.sheetnames):
            ws = wb[sheet_name]

            # Detect merged cells
            merged_cells_ranges = []
            if hasattr(ws, "merged_cells") and ws.merged_cells:
                merged_cells_ranges = [str(r) for r in ws.merged_cells.ranges]

            sheet_node = DocumentNode(
                node_type="PAGE",
                text=sheet_name,
                metadata={
                    "sheetIndex": sheet_index,
                    "mergedCells": merged_cells_ranges,
                },
            )

            # Process rows and cells
            for row_idx, row in enumerate(ws.iter_rows()):
                # Skip completely empty rows
                if all(cell.value is None for cell in row):
                    continue

                row_node = DocumentNode(
                    node_type="TABLE_ROW", metadata={"rowIndex": row_idx}
                )

                for col_idx, cell in enumerate(row):
                    if cell.value is None:
                        continue

                    # Extract styling
                    layout = LayoutMetadata(
                        page_number=sheet_index + 1, x=float(col_idx), y=float(row_idx)
                    )

                    if cell.font:
                        layout.is_bold = bool(cell.font.bold)
                        layout.is_italic = bool(cell.font.italic)
                        layout.font_size = (
                            float(cell.font.size) if cell.font.size else 11.0
                        )

                    # Handle cell value formatting
                    cell_text = str(cell.value).strip()

                    cell_node = DocumentNode(
                        node_type="CELL",
                        text=cell_text,
                        layout=layout,
                        metadata={
                            "colIndex": col_idx,
                            "coordinate": cell.coordinate,
                            "numberFormat": cell.number_format,
                        },
                    )
                    row_node.add_child(cell_node)

                # Only add row if it has populated cells
                if row_node.children:
                    sheet_node.add_child(row_node)

            context.root_node.add_child(sheet_node)

    def _parse_pandas_fallback(
        self, file_stream: BinaryIO, context: PipelineContext, result: StageResult
    ):
        """Fallback for CSV, XLS using pandas (no styling preserved)."""
        if context.root_node is None:
            context.root_node = DocumentNode(
                node_type="DOCUMENT", text=context.file_name
            )

        try:
            # Assuming CSV for fallback simplicity here.
            # In full prod, would detect if it's XLS vs CSV.
            df = pd.read_csv(
                file_stream, on_bad_lines="skip", encoding_errors="replace"
            )
            sheet_node = DocumentNode(node_type="PAGE", text="CSV_DATA")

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
            sheet_node.add_child(header_row)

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
                    sheet_node.add_child(data_row)

            context.root_node.add_child(sheet_node)
            result.warnings.append(
                "Used pandas fallback; styling and merged cells lost."
            )

        except Exception as e:
            result.errors.append(f"Pandas fallback failed: {e}")
            result.success = False
