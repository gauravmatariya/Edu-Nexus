import logging
import docx
from io import BytesIO
from typing import Dict, Any, List

logger = logging.getLogger("ai_backend.export.word")

class WordPreservationEngine:
    """
    Injects autofilled data into an existing Word document (.docx) while
    strictly preserving text runs, fonts, tables, and alignment.
    """

    @classmethod
    def _replace_text_in_paragraphs(cls, paragraphs: List[Any], field_map: Dict[str, Any]):
        """
        Iterates over runs in paragraphs to find key-value label pairs.
        Replaces text inline.
        """
        for para in paragraphs:
            para_text = para.text.lower()
            
            # Fast check if any field might be in this paragraph
            match_found = False
            matched_field = None
            for field_name in field_map.keys():
                if field_name in para_text:
                    match_found = True
                    matched_field = field_name
                    break
                    
            if not match_found:
                continue
                
            # If the paragraph has something like "Department Name: "
            # we want to append the value to it without losing the bold on "Department Name:"
            # A robust way is to append a new run or modify the last run if it's a simple KV structure.
            
            value = field_map[matched_field]
            
            # Simple injection: append to the paragraph if it ends with a colon
            # In a highly complex engine, we'd do precise regex run replacements.
            if para.text.strip().endswith(":"):
                new_run = para.add_run(f" {value}")
                # Inherit formatting from the previous run if possible
                if len(para.runs) > 1:
                    prev_run = para.runs[-2]
                    new_run.bold = False  # Usually values aren't bolded even if keys are
                    new_run.font.name = prev_run.font.name
                    new_run.font.size = prev_run.font.size
                    
                logger.debug(f"Word: Appended '{value}' to paragraph '{para.text}'")

    @classmethod
    def _replace_text_in_tables(cls, tables: List[Any], field_map: Dict[str, Any]):
        """
        Iterates over table cells. If a cell contains a field name, injects
        into the adjacent cell (right).
        """
        for table in tables:
            for row in table.rows:
                cells = row.cells
                for col_idx, cell in enumerate(cells):
                    cell_text = cell.text.strip().lower()
                    
                    for field_name, value in field_map.items():
                        if cell_text == field_name or cell_text == f"{field_name}:":
                            # Target the adjacent cell
                            if col_idx + 1 < len(cells):
                                target_cell = cells[col_idx + 1]
                                
                                # Clear existing text carefully to preserve the first paragraph/run style
                                if target_cell.paragraphs:
                                    p = target_cell.paragraphs[0]
                                    if p.runs:
                                        # Keep the first run's formatting, change text, clear rest
                                        p.runs[0].text = str(value)
                                        for r in p.runs[1:]:
                                            r.text = ""
                                    else:
                                        p.add_run(str(value))
                                else:
                                    target_cell.text = str(value)
                                    
                                logger.debug(f"Word: Updated table cell adjacent to '{field_name}' with '{value}'")
                            break


    @classmethod
    def export(cls, file_stream: BytesIO, filled_fields: List[Dict[str, Any]]) -> BytesIO:
        """
        Args:
            file_stream: BytesIO containing original .docx
            filled_fields: List of populated fields
        Returns:
            BytesIO containing updated .docx
        """
        try:
            doc = docx.Document(file_stream)
            
            field_map = {f.get("name", "").lower(): f.get("suggested_value") for f in filled_fields if f.get("suggested_value")}
            
            # 1. Process regular paragraphs
            cls._replace_text_in_paragraphs(doc.paragraphs, field_map)
            
            # 2. Process tables
            cls._replace_text_in_tables(doc.tables, field_map)
            
            # Save to new stream
            out_stream = BytesIO()
            doc.save(out_stream)
            out_stream.seek(0)
            return out_stream
            
        except Exception as e:
            logger.error(f"WordPreservationEngine error: {str(e)}")
            raise e
