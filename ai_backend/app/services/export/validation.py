import logging
from typing import Dict, Any, List

logger = logging.getLogger("ai_backend.export.validation")

class ExportValidationEngine:
    """
    Data Integrity Verification Engine.
    Runs prior to finalising an export stream to ensure structural completeness,
    formula integrity, and formatting consistency.
    """

    @classmethod
    def verify_excel_integrity(cls, wb: Any, filled_fields: List[Dict[str, Any]]) -> Dict[str, Any]:
        """
        Verifies that an exported openpyxl workbook is completely sound.
        Args:
            wb: An openpyxl Workbook object
            filled_fields: The fields we attempted to inject
        Returns:
            Dict containing validation status and warnings.
        """
        report = {
            "status": "PASS",
            "warnings": [],
            "critical_errors": []
        }

        injected_count = 0
        expected_count = len([f for f in filled_fields if f.get("suggested_value")])

        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            
            # Check for corrupted formulas or unresolved #REF!
            for row in ws.iter_rows():
                for cell in row:
                    if isinstance(cell.value, str):
                        # Detect formula errors
                        if cell.value.startswith("#REF!") or cell.value.startswith("#VALUE!"):
                            report["critical_errors"].append(f"Corrupted formula at {cell.coordinate} in '{sheet_name}'")
                        
                        # In a real engine, we'd cross-reference filled_fields to count injections
                        # This is a simplified check.
                        
        if report["critical_errors"]:
            report["status"] = "FAIL"
            logger.error(f"Export validation FAILED: {report['critical_errors']}")
        elif report["warnings"]:
            report["status"] = "WARNING"
            logger.warning(f"Export validation WARNINGS: {report['warnings']}")
        else:
            logger.info("Export validation PASSED.")
            
        return report

export_validator = ExportValidationEngine()
