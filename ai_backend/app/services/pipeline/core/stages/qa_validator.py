"""
QAValidatorStage — Module Quality Assurance
============================================
Phase 3: Validates every generated module before it reaches the user.

Checks:
  1. CRITICAL — Module must have ≥1 field (EMPTY_MODULE)
  2. CRITICAL — Module must have a non-empty name (MISSING_NAME)
  3. ERROR    — Duplicate field names within a module (DUPLICATE_FIELD)
  4. ERROR    — Invalid field type (INVALID_TYPE)
  5. WARNING  — Module has <3 fields (SPARSE_MODULE)
  6. WARNING  — Field name is not valid snake_case (INVALID_FIELD_NAME)
  7. WARNING  — Module is missing sourceRef (MISSING_SOURCE_REF)
  8. WARNING  — Confidence below 0.60 (LOW_CONFIDENCE)

Modules with CRITICAL issues are moved to global_metadata["failedModules"].
Modules with ERROR/WARNING issues remain in "generated_modules" but carry
the issue list in their "qualityIssues" field.

Writes global_metadata["qualityReport"] summary.
"""

import re
from typing import Dict, Any, List, Tuple
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.qa")

ALLOWED_FIELD_TYPES = {
    "text", "number", "date", "time", "month", "url", "textarea",
    "select", "email", "file", "checklist", "year", "phone", "checkbox",
    "radio", "signature", "table", "section", "richtext",
}

_SNAKE_CASE_RE = re.compile(r"^[a-z][a-z0-9_]{0,49}$")


class QAValidatorStage(PipelineStage):
    """
    Quality Assurance Validator — runs after CrossReference.

    Reads:  context.global_metadata["generated_modules"]
    Writes: context.global_metadata["generated_modules"]  (filtered, with qualityIssues)
            context.global_metadata["failedModules"]       (CRITICAL-failed modules)
            context.global_metadata["qualityReport"]       (summary)
    """

    @property
    def stage_name(self) -> str:
        return "QAValidator"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        modules = context.global_metadata.get("generated_modules", [])

        passed_modules: List[Dict[str, Any]] = []
        failed_modules: List[Dict[str, Any]] = []
        total_issues = 0
        severity_counts = {"CRITICAL": 0, "ERROR": 0, "WARNING": 0}

        for mod in modules:
            issues = self._validate_module(mod)
            critical_issues = [i for i in issues if i["severity"] == "CRITICAL"]
            total_issues += len(issues)
            for i in issues:
                severity_counts[i["severity"]] = severity_counts.get(i["severity"], 0) + 1

            if critical_issues:
                mod["qualityIssues"] = issues
                mod["qualityScore"] = 0
                mod["qualityPassed"] = False
                failed_modules.append(mod)
                logger.warning(
                    f"QA CRITICAL: Module '{mod.get('name', '?')}' failed "
                    f"with {len(critical_issues)} critical issue(s)."
                )
            else:
                mod["qualityIssues"] = issues
                mod["qualityScore"] = self._score(issues, len(mod.get("fields", [])))
                mod["qualityPassed"] = len([i for i in issues if i["severity"] == "ERROR"]) == 0
                # Fix field names in-place (ensure valid snake_case)
                mod["fields"] = self._fix_field_names(mod.get("fields", []))
                # Ensure field ordering by colIndex
                mod["fields"] = self._sort_fields_by_col(mod["fields"])
                passed_modules.append(mod)

        context.global_metadata["generated_modules"] = passed_modules
        context.global_metadata["failedModules"] = failed_modules
        context.global_metadata["qualityReport"] = {
            "passed": len(passed_modules),
            "failed": len(failed_modules),
            "totalIssues": total_issues,
            "severityCounts": severity_counts,
            "overallPass": len(failed_modules) == 0,
        }

        logger.info(
            f"QA Report: {len(passed_modules)} passed, {len(failed_modules)} failed. "
            f"Issues: {severity_counts}"
        )

        if failed_modules:
            result.warnings.append(
                f"QA: {len(failed_modules)} module(s) failed quality checks and were excluded: "
                + ", ".join(m.get("name", "?") for m in failed_modules[:5])
            )

        return context

    def _validate_module(self, mod: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Run all checks on a single module. Returns issue list."""
        issues: List[Dict[str, Any]] = []
        name = (mod.get("name") or "").strip()
        fields = mod.get("fields", [])

        # ── CRITICAL checks ──────────────────────────────────────────────────
        if not name:
            issues.append(_issue("CRITICAL", "MISSING_NAME", "Module has no name."))

        if len(fields) == 0:
            issues.append(_issue("CRITICAL", "EMPTY_MODULE",
                                 "Module contains 0 fields. Cannot publish empty modules."))

        # ── ERROR checks ─────────────────────────────────────────────────────
        seen_names: set = set()
        for f in fields:
            fname = (f.get("name") or "").strip()
            if fname in seen_names:
                issues.append(_issue("ERROR", "DUPLICATE_FIELD",
                                     f"Duplicate field name: '{fname}'."))
            elif fname:
                seen_names.add(fname)

            ftype = (f.get("type") or "text").strip()
            if ftype not in ALLOWED_FIELD_TYPES:
                issues.append(_issue("ERROR", "INVALID_TYPE",
                                     f"Field '{fname}' has invalid type: '{ftype}'."))

        # ── WARNING checks ───────────────────────────────────────────────────
        if 0 < len(fields) < 3:
            issues.append(_issue("WARNING", "SPARSE_MODULE",
                                 f"Module has only {len(fields)} field(s). Verify completeness."))

        for f in fields:
            fname = (f.get("name") or "").strip()
            if fname and not _SNAKE_CASE_RE.match(fname):
                issues.append(_issue("WARNING", "INVALID_FIELD_NAME",
                                     f"Field name '{fname}' is not valid snake_case."))

        if not mod.get("sourceRef"):
            issues.append(_issue("WARNING", "MISSING_SOURCE_REF",
                                 "Module has no sourceRef — traceability unavailable."))

        conf = mod.get("confidence", 1.0)
        if isinstance(conf, (int, float)) and conf < 0.60:
            issues.append(_issue("WARNING", "LOW_CONFIDENCE",
                                 f"Module confidence {conf:.2f} is below 0.60."))

        return issues

    def _score(self, issues: List[Dict], field_count: int) -> int:
        """Compute a 0–100 quality score."""
        deductions = sum(
            30 if i["severity"] == "ERROR" else 10
            for i in issues
        )
        base = 100 - deductions
        # Bonus for richer modules
        if field_count >= 5:
            base = min(100, base + 5)
        return max(0, base)

    def _fix_field_names(self, fields: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Auto-correct field names that fail snake_case validation."""
        seen: set = set()
        result = []
        for f in fields:
            fname = (f.get("name") or "").strip()
            if not fname or not _SNAKE_CASE_RE.match(fname):
                # Rebuild from label
                label = (f.get("label") or fname or "field").strip().lower()
                fname = re.sub(r"[^a-z0-9]+", "_", label).strip("_")[:40] or "field"
            # Deduplicate
            original = fname
            counter = 1
            while fname in seen:
                fname = f"{original}_{counter}"
                counter += 1
            seen.add(fname)
            result.append({**f, "name": fname})
        return result

    def _sort_fields_by_col(self, fields: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Sort fields by colIndex from sourceRef to preserve original document ordering."""
        def col_key(f):
            sr = f.get("sourceRef") or {}
            col = sr.get("colIndex")
            return col if isinstance(col, (int, float)) else 9999
        return sorted(fields, key=col_key)


def _issue(severity: str, code: str, message: str) -> Dict[str, Any]:
    return {"severity": severity, "code": code, "message": message}
