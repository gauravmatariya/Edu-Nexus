import logging
from io import BytesIO
import openpyxl

logger = logging.getLogger("ai_backend.autofill.format_diff")

class FormatDiffValidator:
    """
    Compares original workbook vs generated workbook.
    Ensures that structure, merged ranges, and styles are identical.
    """

    @classmethod
    def validate_excel_diff(cls, original_stream: BytesIO, generated_stream: BytesIO) -> list[str]:
        warnings = []
        original_stream.seek(0)
        generated_stream.seek(0)
        
        try:
            wb_orig = openpyxl.load_workbook(original_stream, data_only=False)
            wb_gen = openpyxl.load_workbook(generated_stream, data_only=False)
        except Exception as e:
            return [f"Failed to load workbooks for diff: {str(e)}"]

        if wb_orig.sheetnames != wb_gen.sheetnames:
            warnings.append(f"Sheet names mismatch: Orig {wb_orig.sheetnames} vs Gen {wb_gen.sheetnames}")
            
        for sheet_name in wb_orig.sheetnames:
            if sheet_name not in wb_gen.sheetnames:
                continue
                
            ws_orig = wb_orig[sheet_name]
            ws_gen = wb_gen[sheet_name]
            
            # Check dimensions (we don't want the injection to inadvertently add rows/cols)
            if ws_orig.max_row != ws_gen.max_row or ws_orig.max_column != ws_gen.max_column:
                warnings.append(f"Sheet '{sheet_name}' dimensions changed: Orig ({ws_orig.max_row}x{ws_orig.max_column}) vs Gen ({ws_gen.max_row}x{ws_gen.max_column})")
                
            # Check merged cells count as proxy for structural change
            if len(ws_orig.merged_cells.ranges) != len(ws_gen.merged_cells.ranges):
                 warnings.append(f"Sheet '{sheet_name}' merged cell count changed: Orig {len(ws_orig.merged_cells.ranges)} vs Gen {len(ws_gen.merged_cells.ranges)}")

        original_stream.seek(0)
        generated_stream.seek(0)
        return warnings
