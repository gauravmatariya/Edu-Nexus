import logging
from io import BytesIO
from typing import Dict, Any, List

logger = logging.getLogger("ai_backend.export.pdf")


class PDFPreservationEngine:
    """
    Injects autofilled data into an existing PDF document while preserving layout.
    Primarily targets PDF AcroForms by matching form field names to our detected fields.
    Falls back to text overlays if coordinate data is available.
    """

    @classmethod
    def export(
        cls, file_stream: BytesIO, filled_fields: List[Dict[str, Any]]
    ) -> BytesIO:
        """
        Args:
            file_stream: BytesIO containing original .pdf
            filled_fields: List of populated fields
        Returns:
            BytesIO containing updated .pdf
        """
        try:
            import fitz  # PyMuPDF
        except ImportError:
            logger.error("PyMuPDF (fitz) is not installed. PDF export requires it.")
            raise ImportError("PyMuPDF is required for PDF export.")

        try:
            # Load PDF from memory
            doc = fitz.open(stream=file_stream.read(), filetype="pdf")

            field_map = {
                f.get("name", "").lower(): f.get("suggested_value")
                for f in filled_fields
                if f.get("suggested_value")
            }

            updated_count = 0

            # Iterate through pages to find AcroForm widgets
            for page in doc:
                for widget in page.widgets():
                    if not widget.field_name:
                        continue

                    widget_name = widget.field_name.lower()

                    # Direct match or partial match
                    matched_val = None
                    if widget_name in field_map:
                        matched_val = field_map[widget_name]
                    else:
                        for key, val in field_map.items():
                            if key in widget_name or widget_name in key:
                                matched_val = val
                                break

                    if matched_val is not None:
                        widget.field_value = str(matched_val)
                        widget.update()
                        updated_count += 1
                        logger.debug(
                            f"PDF: Updated widget '{widget.field_name}' with '{matched_val}'"
                        )

            if updated_count == 0:
                logger.warning(
                    "PDF: No AcroForm fields were matched/updated. Flat PDF overlays not yet implemented."
                )

            # Save to new stream
            out_stream = BytesIO()
            doc.save(out_stream)
            out_stream.seek(0)
            return out_stream

        except Exception as e:
            logger.error(f"PDFPreservationEngine error: {str(e)}")
            raise e
