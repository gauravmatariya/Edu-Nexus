import logging
import os
import time
from typing import Dict, Any, List, Optional, Tuple
from io import BytesIO

from app.schemas.autofill_schemas import AutoFillField
from app.services.export.excel_preservation import ExcelPreservationEngine
from app.services.export.word_preservation import WordPreservationEngine
from app.services.export.pdf_preservation import PDFPreservationEngine
from app.core.config import settings

logger = logging.getLogger("ai_backend.autofill.artifact_generator")

class ArtifactGenerator:
    """
    Generates the final artifact using the configured preservation engines.
    Responsible for file creation, naming, and output metadata tracking.
    """

    @classmethod
    def generate(
        cls, 
        template_stream: BytesIO, 
        template_filename: str, 
        fields_to_inject: List[Dict[str, Any]],
        module_name: str,
        user_id: str
    ) -> Tuple[Optional[BytesIO], str, str]:
        """
        Returns: (generated_stream, generated_filename, file_ext)
        """
        ext = template_filename.split(".")[-1].lower() if "." in template_filename else ""
        
        # Generate safe filename
        timestamp = int(time.time())
        safe_module = "".join(c if c.isalnum() else "_" for c in module_name)
        generated_filename = f"EduNexus_{safe_module}_{user_id}_{timestamp}.{ext}"
        
        template_stream.seek(0)
        generated_stream = None

        try:
            if ext in ["xlsx", "xls"]:
                generated_stream = ExcelPreservationEngine.export(template_stream, fields_to_inject)
            elif ext in ["docx", "doc"]:
                generated_stream = WordPreservationEngine.export(template_stream, fields_to_inject)
            elif ext == "pdf":
                generated_stream = PDFPreservationEngine.export(template_stream, fields_to_inject)
            else:
                logger.error(f"Unsupported export format for artifact generation: {ext}")
                return None, generated_filename, ext

            if generated_stream:
                generated_stream.seek(0)
                
            return generated_stream, generated_filename, ext

        except Exception as e:
            logger.error(f"Artifact generation failed for {template_filename}: {str(e)}")
            return None, generated_filename, ext
            
    @classmethod
    def save_to_disk(cls, stream: BytesIO, filename: str) -> str:
        """Saves the stream to the configured output directory."""
        output_dir = getattr(settings, "AUTOFILL_OUTPUT_DIR", "./autofill_output")
        os.makedirs(output_dir, exist_ok=True)
        
        filepath = os.path.join(output_dir, filename)
        with open(filepath, "wb") as f:
            f.write(stream.read())
            
        stream.seek(0)
        return filepath
