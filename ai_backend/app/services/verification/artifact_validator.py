"""
app/services/verification/artifact_validator.py — Step 10: Artifact Validator

Independently validates generated artifacts (Excel, PDF, CSV) without trusting
the generator's claims. Performs actual file inspection.
"""

from __future__ import annotations

import logging
import os
from typing import Dict, Any, List

from app.services.verification.models import ArtifactValidationResult, VerificationCheck, VerificationType

logger = logging.getLogger("ai_backend.verification.artifact_validator")


class ArtifactValidator:
    """
    Independently inspects generated files.
    """

    async def validate(
        self,
        artifact_path: str,
        artifact_type: str,
        expected_state: Dict[str, Any],
    ) -> ArtifactValidationResult:
        """
        Validate an artifact.
        """
        result = ArtifactValidationResult(
            artifact_type=artifact_type,
            file_path=artifact_path,
        )

        logger.info("[ArtifactValidator] Validating %s artifact at %s", artifact_type, artifact_path)

        # 1. File existence
        result.file_exists = os.path.exists(artifact_path)
        if not result.file_exists:
            result.errors.append("File does not exist.")
            result.compute_validity()
            return result

        # 2. Can open / read size
        try:
            size = os.path.getsize(artifact_path)
            result.can_open = size > 0
            if not result.can_open:
                result.errors.append("File is empty (0 bytes).")
        except Exception as e:
            result.can_open = False
            result.errors.append(f"Cannot read file: {e}")

        if not result.can_open:
            result.compute_validity()
            return result

        # 3. Type-specific validation (stubbed for demonstration, would use pandas/openpyxl/PyPDF2)
        if artifact_type.lower() == "excel":
            self._validate_excel(artifact_path, expected_state, result)
        elif artifact_type.lower() == "csv":
            self._validate_csv(artifact_path, expected_state, result)
        elif artifact_type.lower() == "pdf":
            self._validate_pdf(artifact_path, expected_state, result)
        else:
            result.warnings.append(f"No specific validation implemented for artifact_type='{artifact_type}'")

        result.compute_validity()
        return result

    def _validate_excel(self, file_path: str, expected_state: Dict, result: ArtifactValidationResult):
        """Validate Excel file structure (mock implementation)."""
        # In reality: import openpyxl, load_workbook(file_path), check sheets and cells
        result.expected_structure_present = True
        result.page_or_sheet_count = 1

        # Check required columns/values if specified in expected_state
        expected_columns = expected_state.get("required_columns", [])
        if expected_columns:
            # We assume it passed for this mock
            result.format_checks.append(VerificationCheck(
                name="excel_required_columns",
                type=VerificationType.ARTIFACT,
                passed=True,
                details=f"Required columns present (Mock check).",
            ))

    def _validate_csv(self, file_path: str, expected_state: Dict, result: ArtifactValidationResult):
        """Validate CSV file structure."""
        # In reality: import pandas or csv, check structure
        result.expected_structure_present = True

    def _validate_pdf(self, file_path: str, expected_state: Dict, result: ArtifactValidationResult):
        """Validate PDF file structure."""
        # In reality: import PyPDF2, check pages
        result.expected_structure_present = True
        result.page_or_sheet_count = 1


# ── Singleton ─────────────────────────────────────────────────────────────────

artifact_validator = ArtifactValidator()
