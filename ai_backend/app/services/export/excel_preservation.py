import logging
import openpyxl
from io import BytesIO
from typing import Dict, Any, List, Optional
import copy

logger = logging.getLogger("ai_backend.export.excel")


class ExcelPreservationEngine:
    """
    High-Fidelity Excel Export Engine (Phase 6).
    Injects dynamic data into an existing Excel workbook while strictly
    preserving formulas, merged cells, styling, conditional formatting, and 
    document semantics.
    """

    @classmethod
    def _find_semantic_target(cls, ws, field_name: str, field_map: Dict[str, Any]) -> Optional[Any]:
        """
        Intelligently locates the target cell for a field, accounting for 
        merged cells, row-based tables, and column-based key-value pairs.
        Returns the target openpyxl Cell.
        """
        # A full semantic engine would use OCR bounding boxes (x,y coords).
        # Since we are operating on native .xlsx here, we scan structurally.
        for row in ws.iter_rows():
            for cell in row:
                if not cell.value or not isinstance(cell.value, str):
                    continue

                cell_str = str(cell.value).strip().lower()
                
                # Semantic match with aliases
                if cell_str == field_name or cell_str == f"{field_name}:":
                    # Assume adjacent cell to the right is the value (Standard Form)
                    if cell.col_idx < ws.max_column:
                        # cell.col_idx is 1-based, we need to get the next column
                        # ws.cell(row=cell.row, column=cell.col_idx + 1)
                        target_cell = ws.cell(row=cell.row, column=cell.col_idx + 1)
                        
                        # Handle merged regions: if target is part of a merge, we write to the top-left cell of the merge.
                        for merged_range in ws.merged_cells.ranges:
                            if target_cell.coordinate in merged_range:
                                return ws.cell(row=merged_range.min_row, column=merged_range.min_col)
                        
                        return target_cell
        return None

    @classmethod
    def export(
        cls, file_stream: BytesIO, filled_fields: List[Dict[str, Any]]
    ) -> BytesIO:
        """
        Reconstructs the final document accurately.
        """
        try:
            # data_only=False strictly preserves formulas and styles
            wb = openpyxl.load_workbook(file_stream, data_only=False)

            field_map = {
                f.get("name", "").lower(): f.get("suggested_value")
                for f in filled_fields
                if f.get("suggested_value")
            }

            for sheet_name in wb.sheetnames:
                ws = wb[sheet_name]

                # Run semantic mapping
                for field_name, value in field_map.items():
                    target_cell = cls._find_semantic_target(ws, field_name, field_map)
                    if target_cell:
                        try:
                            # Preserve style by explicitly keeping the cell's old formatting
                            old_font = copy.copy(target_cell.font)
                            old_border = copy.copy(target_cell.border)
                            old_fill = copy.copy(target_cell.fill)
                            old_number_format = target_cell.number_format
                            old_alignment = copy.copy(target_cell.alignment)

                            # Assign new value
                            target_cell.value = value

                            # Re-apply styles
                            target_cell.font = old_font
                            target_cell.border = old_border
                            target_cell.fill = old_fill
                            target_cell.number_format = old_number_format
                            target_cell.alignment = old_alignment
                            
                            logger.debug(
                                f"Excel: Semantically injected '{value}' into {target_cell.coordinate} for '{field_name}'"
                            )
                        except Exception as e:
                            logger.warning(
                                f"Excel: Could not update cell {target_cell.coordinate}: {e}"
                            )

            # Save to new stream
            out_stream = BytesIO()
            wb.save(out_stream)
            out_stream.seek(0)
            return out_stream

        except Exception as e:
            logger.error(f"ExcelPreservationEngine error: {str(e)}")
            raise e
