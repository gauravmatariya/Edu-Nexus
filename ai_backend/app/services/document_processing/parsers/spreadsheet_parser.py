import pandas as pd
from typing import BinaryIO
from app.core.logging import get_logger

logger = get_logger("ai_backend.parsers.spreadsheet")

def parse_spreadsheet(file_stream: BinaryIO, file_name: str, mime_type: str) -> dict:
    """
    Parse a spreadsheet (CSV, Excel, ODS) into a readable text format.
    
    Args:
        file_stream (BinaryIO): The file-like object containing the spreadsheet data.
        file_name (str): The name of the file.
        mime_type (str): The MIME type of the file.
        
    Returns:
        dict: A dictionary containing the textual representation of the spreadsheet and metadata.
    """
    try:
        parts = []
        total_rows = 0
        file_stream.seek(0)
        
        if "csv" in mime_type.lower() or file_name.lower().endswith(".csv"):
            df = pd.read_csv(file_stream)
            df.dropna(how="all", inplace=True)
            df.dropna(axis=1, how="all", inplace=True)
            
            if not df.empty:
                parts.append(f"\n=== CSV DATA ===")
                parts.append(f"Columns: {' | '.join([str(c) for c in df.columns])}")
                parts.append(f"Total rows: {len(df)}")
                
                sample_df = df.head(50)
                for _, row in sample_df.iterrows():
                    parts.append(" | ".join([str(c)[:160] for c in row]))
                    
                total_rows = len(df)
            
            return {
                "text": "\n".join(parts),
                "metadata": {"format": "spreadsheet", "sheets": 1, "totalRows": total_rows, "fileName": file_name}
            }
        else:
            xls = pd.ExcelFile(file_stream)
            for sheet_name in xls.sheet_names:
                df = pd.read_excel(xls, sheet_name=sheet_name)
                df.dropna(how="all", inplace=True)
                df.dropna(axis=1, how="all", inplace=True)
                
                if df.empty:
                    continue
                    
                parts.append(f"\n=== SHEET: {sheet_name} ===")
                parts.append(f"Columns: {' | '.join([str(c) for c in df.columns])}")
                parts.append(f"Total rows: {len(df)}")
                
                sample_df = df.head(50)
                for _, row in sample_df.iterrows():
                    parts.append(" | ".join([str(c)[:160] for c in row]))
                    
                total_rows += len(df)
            
            return {
                "text": "\n".join(parts),
                "metadata": {"format": "spreadsheet", "sheets": len(xls.sheet_names), "totalRows": total_rows, "fileName": file_name}
            }
            
    except Exception as e:
        logger.warning(f"Error parsing spreadsheet '{file_name}': {e}")
        return {
            "text": f"Error parsing spreadsheet: {str(e)}",
            "metadata": {"format": "spreadsheet", "error": True, "fileName": file_name}
        }
