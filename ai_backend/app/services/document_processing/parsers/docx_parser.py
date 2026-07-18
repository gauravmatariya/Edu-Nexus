import docx
from typing import BinaryIO, Dict, Any
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser

logger = logging.getLogger("ai_backend.parsers.docx")

class DOCXParser(BaseParser):
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        text_parts = []
        headings = []
        lists = []
        tables_data = []
        images_count = 0
        errors = []
        
        try:
            file_stream.seek(0)
            doc = docx.Document(file_stream)
            
            # Extract paragraphs, headings, and lists
            for para in doc.paragraphs:
                style = para.style.name.lower() if para.style else ""
                content = para.text.strip()
                
                if not content:
                    continue
                    
                text_parts.append(content)
                
                if "heading" in style:
                    headings.append(content)
                elif "list" in style:
                    lists.append(content)
                    
            # Extract tables
            for table in doc.tables:
                table_content = []
                for row in table.rows:
                    row_data = [cell.text.strip() for cell in row.cells]
                    table_content.append(" | ".join(row_data))
                if table_content:
                    tables_data.append(table_content)
                    text_parts.append("\n[TABLE]\n" + "\n".join(table_content) + "\n[/TABLE]\n")
                    
            # Check for images inside document rels
            for rel in doc.part.rels.values():
                if "image" in rel.target_ref:
                    images_count += 1
                    
        except Exception as e:
            logger.warning(f"Failed to parse '{file_name}': {e}")
            errors.append(f"DOCX parsing error: {str(e)}")
            
        full_text = "\n".join(text_parts)
        stats = self._compute_text_stats(full_text)
        
        detected_structure = {
            "headings_count": len(headings),
            "lists_count": len(lists),
            "tables_count": len(tables_data),
            "images_count": images_count
        }
        
        return {
            "text": full_text,
            "metadata": {
                "wordCount": stats["wordCount"],
                "characterCount": stats["characterCount"],
            },
            "detected_structure": detected_structure,
            "warnings": [],
            "errors": errors
        }
