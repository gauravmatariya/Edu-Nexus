import pandas as pd
from typing import BinaryIO, Dict, Any, List
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser

logger = logging.getLogger("ai_backend.parsers.spreadsheet")


class SpreadsheetParser(BaseParser):
    """
    Enhanced spreadsheet parser. Each sheet is treated as a separate form
    with explicit boundary markers for the chunked analyzer.
    """

    MAX_SAMPLE_ROWS = 200  # Increased from 50 for better field detection

    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        parts: List[str] = []
        total_rows = 0
        detected_structure = {"sheets": []}
        errors = []
        warnings = []

        try:
            file_stream.seek(0)

            if "csv" in mime_type.lower() or file_name.lower().endswith((".csv", ".tsv")):
                sep = "\t" if file_name.lower().endswith(".tsv") else ","
                df = pd.read_csv(file_stream, sep=sep, on_bad_lines='skip', encoding_errors='replace')
                self._process_dataframe(df, "CSV_DATA", parts, detected_structure, warnings)
                total_rows = len(df)
            else:
                # Try openpyxl first for merged cell detection, fall back to pandas
                file_stream.seek(0)
                merged_cells_info = self._detect_merged_cells(file_stream, file_name)

                file_stream.seek(0)
                xls = pd.ExcelFile(file_stream)
                for sheet_name in xls.sheet_names:
                    df = pd.read_excel(xls, sheet_name=sheet_name)
                    sheet_merged = merged_cells_info.get(sheet_name, [])
                    self._process_dataframe(
                        df, sheet_name, parts, detected_structure, warnings,
                        merged_cells=sheet_merged
                    )
                    total_rows += len(df)

        except Exception as e:
            logger.warning(f"Error parsing spreadsheet '{file_name}': {e}")
            errors.append(f"Spreadsheet parsing error: {str(e)}")

        full_text = "\n".join(parts)
        stats = self._compute_text_stats(full_text)

        return {
            "text": full_text,
            "metadata": {
                "totalRows": total_rows,
                "sheetsCount": len(detected_structure["sheets"]),
                "wordCount": stats["wordCount"],
                "characterCount": stats["characterCount"]
            },
            "detected_structure": detected_structure,
            "warnings": warnings,
            "errors": errors
        }

    def _process_dataframe(
        self, df: pd.DataFrame, sheet_name: str, parts: list,
        detected_structure: dict, warnings: list,
        merged_cells: list = None
    ):
        """Process a single DataFrame (sheet) into text with form markers."""
        # 1. Clean empty/duplicate columns
        empty_cols = df.columns[df.isnull().all()].tolist()
        if empty_cols:
            df = df.dropna(axis=1, how="all")
            warnings.append(f"Sheet '{sheet_name}' contained empty columns: {empty_cols}")

        duplicated_cols = df.columns[df.columns.duplicated()].tolist()
        if duplicated_cols:
            df = df.loc[:, ~df.columns.duplicated()]
            warnings.append(f"Sheet '{sheet_name}' contained duplicate columns: {duplicated_cols}")

        if df.empty:
            return

        # 2. Extract header info and data types
        headers = list(df.columns)
        dtypes = {str(k): str(v) for k, v in df.dtypes.items()}

        sheet_info = {
            "sheet_name": sheet_name,
            "columns": headers,
            "data_types": dtypes,
            "row_count": len(df),
        }
        if merged_cells:
            sheet_info["merged_cells_count"] = len(merged_cells)
        detected_structure["sheets"].append(sheet_info)

        # 3. Use FORM markers — each sheet = one form for the chunked analyzer
        parts.append(f"\n=== FORM: {sheet_name} ===")
        parts.append(f"Columns: {' | '.join([str(c) for c in headers])}")
        parts.append(f"Total rows: {len(df)}")

        if merged_cells:
            parts.append(f"Merged cells detected: {len(merged_cells)}")
            for mc in merged_cells[:10]:
                parts.append(f"  Merged: {mc}")

        # 4. Sample extraction (increased to 200 rows)
        sample_df = df.head(self.MAX_SAMPLE_ROWS)
        for _, row in sample_df.iterrows():
            parts.append(" | ".join([str(c)[:160] for c in row]))

        parts.append(f"=== END FORM: {sheet_name} ===\n")

    def _detect_merged_cells(self, file_stream: BinaryIO, file_name: str) -> Dict[str, list]:
        """Detect merged cells in Excel files using openpyxl for complex govt templates."""
        merged_info: Dict[str, list] = {}
        try:
            import openpyxl
            file_stream.seek(0)
            wb = openpyxl.load_workbook(file_stream, read_only=True, data_only=True)
            for sheet_name in wb.sheetnames:
                ws = wb[sheet_name]
                if hasattr(ws, 'merged_cells') and ws.merged_cells:
                    ranges = [str(r) for r in ws.merged_cells.ranges]
                    if ranges:
                        merged_info[sheet_name] = ranges
            wb.close()
        except ImportError:
            logger.debug("openpyxl not available for merged cell detection")
        except Exception as e:
            logger.debug(f"Merged cell detection failed: {e}")
        return merged_info


# ── Legacy functional interface for main_parser.py ──
def parse_spreadsheet(file_stream: BinaryIO, file_name: str, mime_type: str) -> dict:
    parser = SpreadsheetParser()
    return parser.parse(file_stream, file_name, mime_type)
