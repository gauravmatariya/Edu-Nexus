import pandas as pd
from typing import BinaryIO, Dict, Any
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser

logger = logging.getLogger("ai_backend.parsers.spreadsheet")

class SpreadsheetParser(BaseParser):
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        parts = []
        total_rows = 0
        detected_structure = {"sheets": []}
        errors = []
        warnings = []
        
        try:
            file_stream.seek(0)
            
            if "csv" in mime_type.lower() or file_name.lower().endswith((".csv", ".tsv")):
                sep = "\t" if file_name.lower().endswith(".tsv") else ","
                # Using on_bad_lines='skip' to avoid breaking on malformed csv
                df = pd.read_csv(file_stream, sep=sep, on_bad_lines='skip', encoding_errors='replace')
                self._process_dataframe(df, "CSV_DATA", parts, detected_structure, warnings)
                total_rows = len(df)
            else:
                xls = pd.ExcelFile(file_stream)
                for sheet_name in xls.sheet_names:
                    df = pd.read_excel(xls, sheet_name=sheet_name)
                    self._process_dataframe(df, sheet_name, parts, detected_structure, warnings)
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

    def _process_dataframe(self, df: pd.DataFrame, sheet_name: str, parts: list, detected_structure: dict, warnings: list):
        # 1. Identify Empty Columns
        empty_cols = df.columns[df.isnull().all()].tolist()
        if empty_cols:
            df.dropna(axis=1, how="all", inplace=True)
            warnings.append(f"Sheet '{sheet_name}' contained empty columns: {empty_cols}")

        # 2. Identify Duplicate Columns
        duplicated_cols = df.columns[df.columns.duplicated()].tolist()
        if duplicated_cols:
            df = df.loc[:, ~df.columns.duplicated()]
            warnings.append(f"Sheet '{sheet_name}' contained duplicate columns: {duplicated_cols}")

        if df.empty:
            return

        # 3. Detect Headers & Data Types
        headers = list(df.columns)
        dtypes = {str(k): str(v) for k, v in df.dtypes.items()}
        
        sheet_info = {
            "sheet_name": sheet_name,
            "columns": headers,
            "data_types": dtypes,
            "row_count": len(df)
        }
        detected_structure["sheets"].append(sheet_info)

        parts.append(f"\n=== SHEET: {sheet_name} ===")
        parts.append(f"Columns: {' | '.join([str(c) for c in headers])}")
        parts.append(f"Total rows: {len(df)}")
        
        # Sample extraction (max 50 rows to avoid exploding context)
        sample_df = df.head(50)
        for _, row in sample_df.iterrows():
            parts.append(" | ".join([str(c)[:160] for c in row]))
