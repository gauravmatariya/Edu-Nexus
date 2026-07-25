import logging
import openpyxl
from io import BytesIO
from typing import Dict, Any, List

logger = logging.getLogger("ai_backend.export.excel")


class ExcelPreservationEngine:
    """
    Injects autofilled data into an existing Excel workbook while
    strictly preserving all styling, merged cells, and formats.
    """

    @classmethod
    def export(
        cls, file_stream: BytesIO, filled_fields: List[Dict[str, Any]]
    ) -> BytesIO:
        """
        Args:
            file_stream: BytesIO containing the original .xlsx
            filled_fields: List of fields with 'name' and 'suggested_value'
        Returns:
            BytesIO containing the updated .xlsx
        """
        try:
            # data_only=False ensures formulas and styles are preserved
            wb = openpyxl.load_workbook(file_stream, data_only=False)

            # Create a lookup for fast access: field_name -> suggested_value
            # We also lowercase to make matching robust
            field_map = {
                f.get("name", "").lower(): f.get("suggested_value")
                for f in filled_fields
                if f.get("suggested_value")
            }

            # Simple Key-Value injection strategy:
            # We scan the sheet for cells matching the field 'name'.
            # If found, we assume the cell to its immediate right (or below if merged) is the target.
            # In a full robust implementation, the exact target coordinate would be passed down from Phase 4.

            for sheet_name in wb.sheetnames:
                ws = wb[sheet_name]

                # Iterate rows
                for row_idx, row in enumerate(ws.iter_rows()):
                    for col_idx, cell in enumerate(row):
                        if not cell.value or not isinstance(cell.value, str):
                            continue

                        cell_str = str(cell.value).strip().lower()

                        # Check if this cell is a label for one of our fields
                        for field_name, value in field_map.items():
                            if cell_str == field_name or cell_str == f"{field_name}:":
                                # Found the label. Update the adjacent cell (Right)
                                # OpenPyXL is 1-indexed for rows/cols, but row tuple is 0-indexed in iter_rows
                                # col_idx is 0-indexed. Right adjacent is col_idx + 1
                                if col_idx + 1 < len(row):
                                    target_cell = row[col_idx + 1]

                                    # If target cell is part of a merged range, we should write to the top-left of the merge
                                    # For simplicity, openpyxl handles writing to the top-left of a merge naturally if we just assign it.
                                    # But let's check if it's read-only.
                                    try:
                                        target_cell.value = value
                                        logger.debug(
                                            f"Excel: Updated {target_cell.coordinate} with '{value}' for field '{field_name}'"
                                        )
                                    except Exception as e:
                                        logger.warning(
                                            f"Excel: Could not update cell {target_cell.coordinate}: {e}"
                                        )

                                # Break out of field map loop since we found a match for this cell
                                break

            # Save to new stream
            out_stream = BytesIO()
            wb.save(out_stream)
            out_stream.seek(0)
            return out_stream

        except Exception as e:
            logger.error(f"ExcelPreservationEngine error: {str(e)}")
            raise e
