"""
app/services/verification/engine.py — Step 10: Verification Engine

Core deterministic verification engine.

SEPARATION FROM ValidationAgent:
  ValidationAgent   → uses LLM reasoning to inspect whether results make sense
  VerificationEngine → performs deterministic/system-level checks

Both are needed. Neither replaces the other.

RULE: The engine never calls an LLM.
All checks are deterministic Python code or tool calls.

Verification Policy (by task type):
  simple_chat  → SKIP (no verification needed)
  data_query   → STANDARD (numeric + source check)
  form_autofill → STANDARD (field mapping + required fields)
  artifact_gen → FULL (file exists + structure + values)
  db_write     → FULL (post-action state check)
  critical     → MAXIMUM (full + independent validation)
"""

from __future__ import annotations

import logging
import time
from typing import Any, Dict, List, Optional

from app.services.verification.models import (
    VerificationCheck,
    VerificationEvidence,
    VerificationResult,
    VerificationStatus,
    VerificationType,
    EvidenceSource,
    EVIDENCE_AUTHORITY,
)
from app.services.verification.evidence import EvidenceBuilder, EvidenceHierarchy

logger = logging.getLogger("ai_backend.verification.engine")

# ── Verification Policy ───────────────────────────────────────────────────────

# Maps task_type → set of VerificationType checks to perform
# This is DETERMINISTIC — the model cannot add/remove checks
VERIFICATION_POLICY: Dict[str, List[VerificationType]] = {
    # No verification — simple informational
    "simple_chat":       [],
    "faq":               [],
    "greeting":          [],

    # Light — source validity only
    "knowledge_rag":     [VerificationType.KNOWLEDGE],
    "knowledge":         [VerificationType.KNOWLEDGE],

    # Standard — data + numeric
    "data_query":        [VerificationType.DATA, VerificationType.NUMERIC],
    "analytics":         [VerificationType.DATA, VerificationType.NUMERIC, VerificationType.CROSS],
    "form_autofill":     [VerificationType.DATA, VerificationType.SCHEMA],

    # Full — artifact + state
    "artifact_gen":      [VerificationType.ARTIFACT, VerificationType.DATA],
    "excel_export":      [VerificationType.ARTIFACT, VerificationType.DATA, VerificationType.SCHEMA],
    "pdf_export":        [VerificationType.ARTIFACT],
    "db_write":          [VerificationType.STATE, VerificationType.DATA],
    "action":            [VerificationType.STATE, VerificationType.PERMISSION],

    # Maximum — all checks
    "critical_workflow": [
        VerificationType.STATE, VerificationType.DATA, VerificationType.ARTIFACT,
        VerificationType.SCHEMA, VerificationType.PERMISSION, VerificationType.BUSINESS,
        VerificationType.NUMERIC, VerificationType.CROSS,
    ],
}

# Verification level thresholds
LEVEL_NONE     = "NONE"
LEVEL_LIGHT    = "LIGHT"
LEVEL_STANDARD = "STANDARD"
LEVEL_FULL     = "FULL"
LEVEL_MAXIMUM  = "MAXIMUM"


class VerificationEngine:
    """
    Core deterministic verification engine.

    Usage:
        result = await verification_engine.verify(
            task_id="...",
            task_type="db_write",
            execution_result={...},
            expected_state={...},
            context={...},
            evidence_list=[...],
        )
    """

    async def verify(
        self,
        task_id: str,
        task_type: str,
        execution_result: Dict[str, Any],
        expected_state: Dict[str, Any] = None,
        context: Dict[str, Any] = None,
        evidence_list: List[VerificationEvidence] = None,
    ) -> VerificationResult:
        """
        Entry point — routes to correct verification strategy based on task type.

        Returns VerificationResult with computed status.
        Never raises — on unexpected errors returns NOT_VERIFIABLE.
        """
        start = time.monotonic()
        evidence_list = evidence_list or []
        expected_state = expected_state or {}
        context = context or {}

        # Get policy for this task type
        check_types = VERIFICATION_POLICY.get(task_type, [])

        # If no checks needed — SKIP (simple informational tasks)
        if not check_types:
            logger.debug("[VerificationEngine] SKIP: task_type=%s requires no verification", task_type)
            return VerificationResult.not_verifiable(
                task_id=task_id,
                task_type=task_type,
                reason=f"task_type={task_type} does not require system-level verification",
            )

        logger.info(
            "[VerificationEngine] Starting verification: task_id=%s task_type=%s checks=%s",
            task_id, task_type, [c.value for c in check_types]
        )

        checks: List[VerificationCheck] = []
        warnings: List[str] = []
        errors: List[str] = []

        try:
            for check_type in check_types:
                if check_type == VerificationType.STATE:
                    new_checks = await self._verify_state(
                        execution_result, expected_state, evidence_list, context
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.DATA:
                    new_checks = self._verify_data(
                        execution_result, expected_state, evidence_list
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.ARTIFACT:
                    new_checks = await self._verify_artifact(
                        execution_result, expected_state, context
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.SCHEMA:
                    new_checks = self._verify_schema(
                        execution_result, expected_state
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.NUMERIC:
                    new_checks = self._verify_numeric(
                        execution_result, expected_state, evidence_list
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.KNOWLEDGE:
                    new_checks = self._verify_knowledge(
                        evidence_list
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.PERMISSION:
                    new_checks = self._verify_permission(
                        execution_result, context
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.CROSS:
                    new_checks = self._verify_cross_source(
                        evidence_list
                    )
                    checks.extend(new_checks)

                elif check_type == VerificationType.BUSINESS:
                    new_checks = self._verify_business_rules(
                        execution_result, expected_state, context
                    )
                    checks.extend(new_checks)

        except Exception as e:
            error_msg = f"Verification engine error: {type(e).__name__}: {e}"
            logger.error("[VerificationEngine] %s", error_msg, exc_info=True)
            errors.append(error_msg)

        # Collect warnings from failed non-critical checks
        for check in checks:
            if not check.passed and not check.is_critical:
                warnings.append(f"Verification warning [{check.name}]: {check.details}")

        # Compute final status deterministically from check results
        status = VerificationResult.compute_status(checks)

        # Promote to VERIFIED_WITH_WARNINGS if there are non-critical failures but overall passed
        if status == VerificationStatus.VERIFIED and warnings:
            status = VerificationStatus.VERIFIED_WITH_WARNINGS

        duration_ms = (time.monotonic() - start) * 1000
        logger.info(
            "[VerificationEngine] Completed: task_id=%s status=%s checks=%d warnings=%d duration=%.1fms",
            task_id, status.value, len(checks), len(warnings), duration_ms
        )

        return VerificationResult(
            task_id=task_id,
            task_type=task_type,
            status=status,
            checks=checks,
            evidence=evidence_list,
            warnings=warnings,
            errors=errors,
            duration_ms=round(duration_ms, 2),
        )

    # ── A: State Verification ─────────────────────────────────────────────────

    async def _verify_state(
        self,
        execution_result: Dict,
        expected_state: Dict,
        evidence_list: List[VerificationEvidence],
        context: Dict,
    ) -> List[VerificationCheck]:
        """
        Did the expected resource actually change/exist in the system?

        Checks tool-result evidence for confirmation of state.
        """
        checks = []

        # Check 1: Did the action return a success indicator?
        action_success = execution_result.get("success", None)
        checks.append(VerificationCheck(
            name="action_reported_success",
            type=VerificationType.STATE,
            passed=bool(action_success),
            details=f"Execution result success={action_success}",
            is_critical=False,  # Not critical alone — we need state evidence
        ))

        # Check 2: Do we have LIVE_TOOL_RESULT or DATABASE_STATE evidence?
        high_auth_evidence = [
            e for e in evidence_list
            if e.type in (EvidenceSource.LIVE_TOOL_RESULT, EvidenceSource.DATABASE_STATE,
                          EvidenceSource.NODE_SERVICE_RESULT)
        ]
        checks.append(VerificationCheck(
            name="system_evidence_present",
            type=VerificationType.STATE,
            passed=len(high_auth_evidence) > 0,
            details=(
                f"Found {len(high_auth_evidence)} high-authority evidence records"
                if high_auth_evidence else
                "No system-level evidence found — cannot verify state"
            ),
            is_critical=True,  # CRITICAL: must have at least one system evidence
        ))

        # Check 3: Does evidence confirm expected resource exists?
        if expected_state.get("resource_id"):
            resource_id = expected_state["resource_id"]
            confirming = [
                e for e in high_auth_evidence
                if resource_id in str(e.reference) or resource_id in str(e.value)
            ]
            checks.append(VerificationCheck(
                name="expected_resource_confirmed",
                type=VerificationType.STATE,
                passed=len(confirming) > 0,
                details=(
                    f"Resource {resource_id} confirmed in evidence"
                    if confirming else
                    f"Resource {resource_id} NOT found in evidence — state unverified"
                ),
                is_critical=True,
            ))

        # Check 4: HTTP status from node service (if available)
        http_status = execution_result.get("http_status") or execution_result.get("status_code")
        if http_status is not None:
            is_success_status = 200 <= int(http_status) < 300
            checks.append(VerificationCheck(
                name="http_status_success",
                type=VerificationType.STATE,
                passed=is_success_status,
                details=f"HTTP status={http_status}",
                is_critical=False,
            ))

        return checks

    # ── B: Data Verification ──────────────────────────────────────────────────

    def _verify_data(
        self,
        execution_result: Dict,
        expected_state: Dict,
        evidence_list: List[VerificationEvidence],
    ) -> List[VerificationCheck]:
        """Are returned values correct and internally consistent?"""
        checks = []

        # Check: result is not empty when data was expected
        data = execution_result.get("data") or execution_result.get("result") or {}
        expected_non_empty = expected_state.get("expect_data", False)
        if expected_non_empty:
            checks.append(VerificationCheck(
                name="result_not_empty",
                type=VerificationType.DATA,
                passed=bool(data),
                details="Result data is non-empty" if data else "Result data is empty",
                is_critical=False,
            ))

        # Check: expected count matches actual count
        expected_count = expected_state.get("expected_count")
        if expected_count is not None:
            actual_count = execution_result.get("count") or len(data) if isinstance(data, list) else None
            if actual_count is not None:
                checks.append(VerificationCheck(
                    name="count_matches_expected",
                    type=VerificationType.DATA,
                    passed=int(actual_count) == int(expected_count),
                    details=f"expected={expected_count} actual={actual_count}",
                    is_critical=False,
                ))

        # Check: no model output overriding system evidence
        system_evidence = [
            e for e in evidence_list
            if EVIDENCE_AUTHORITY.get(e.type, 0) >= 0.85
        ]
        model_evidence = [
            e for e in evidence_list
            if e.type == EvidenceSource.MODEL_OUTPUT
        ]
        if model_evidence and system_evidence:
            # Verify model claim doesn't contradict system evidence
            sys_values = {str(e.value) for e in system_evidence}
            model_values = {str(e.value) for e in model_evidence}
            contradiction = bool(sys_values and model_values and not sys_values.intersection(model_values))
            checks.append(VerificationCheck(
                name="model_claim_not_overriding_system",
                type=VerificationType.DATA,
                passed=not contradiction,
                details=(
                    "Model output consistent with system evidence"
                    if not contradiction else
                    "WARNING: Model claim contradicts system evidence — system evidence wins"
                ),
                is_critical=False,
            ))

        return checks

    # ── C: Artifact Verification ──────────────────────────────────────────────

    async def _verify_artifact(
        self,
        execution_result: Dict,
        expected_state: Dict,
        context: Dict,
    ) -> List[VerificationCheck]:
        """Is the generated file valid and contains expected content?"""
        checks = []

        artifact_path = (
            execution_result.get("artifact_path")
            or execution_result.get("file_path")
            or expected_state.get("artifact_path")
        )
        artifact_type = (
            execution_result.get("artifact_type")
            or expected_state.get("artifact_type", "unknown")
        )

        if not artifact_path:
            checks.append(VerificationCheck(
                name="artifact_path_available",
                type=VerificationType.ARTIFACT,
                passed=False,
                details="No artifact path provided — cannot verify artifact",
                is_critical=True,
            ))
            return checks

        # Delegate to ArtifactValidator
        try:
            from app.services.verification.artifact_validator import artifact_validator
            result = await artifact_validator.validate(
                artifact_path=artifact_path,
                artifact_type=artifact_type,
                expected_state=expected_state,
            )

            checks.append(VerificationCheck(
                name="artifact_exists",
                type=VerificationType.ARTIFACT,
                passed=result.file_exists,
                details=f"File exists: {result.file_exists}",
                is_critical=True,
            ))
            checks.append(VerificationCheck(
                name="artifact_opens",
                type=VerificationType.ARTIFACT,
                passed=result.can_open,
                details=f"File can be opened: {result.can_open}",
                is_critical=True,
            ))
            checks.append(VerificationCheck(
                name="artifact_structure_valid",
                type=VerificationType.ARTIFACT,
                passed=result.expected_structure_present,
                details=f"Expected structure present: {result.expected_structure_present}",
                is_critical=False,
            ))
            checks.extend(result.format_checks)

        except Exception as e:
            logger.error("[VerificationEngine] Artifact validation error: %s", e)
            checks.append(VerificationCheck(
                name="artifact_validation_error",
                type=VerificationType.ARTIFACT,
                passed=False,
                details=f"Artifact validator failed: {e}",
                is_critical=False,
            ))

        return checks

    # ── D: Schema Verification ────────────────────────────────────────────────

    def _verify_schema(
        self,
        execution_result: Dict,
        expected_state: Dict,
    ) -> List[VerificationCheck]:
        """Does the result conform to expected structure?"""
        checks = []

        required_keys = expected_state.get("required_keys", [])
        for key in required_keys:
            present = key in execution_result or key in (execution_result.get("data") or {})
            checks.append(VerificationCheck(
                name=f"schema_key_{key}",
                type=VerificationType.SCHEMA,
                passed=present,
                details=f"Required key '{key}' {'present' if present else 'MISSING'}",
                is_critical=False,
            ))

        return checks

    # ── E: Numeric Verification ───────────────────────────────────────────────

    def _verify_numeric(
        self,
        execution_result: Dict,
        expected_state: Dict,
        evidence_list: List[VerificationEvidence],
    ) -> List[VerificationCheck]:
        """Are numeric claims independently recomputable?"""
        checks = []

        # Get claimed count from result
        claimed_count = execution_result.get("count") or execution_result.get("total")
        if claimed_count is None:
            return checks  # No numeric claim to verify

        # Look for CALCULATION evidence to cross-check
        calc_evidence = [e for e in evidence_list if e.type == EvidenceSource.CALCULATION]
        if calc_evidence:
            computed = calc_evidence[0].value
            try:
                match = abs(float(claimed_count) - float(computed)) <= 0.01
                checks.append(VerificationCheck(
                    name="numeric_count_verified",
                    type=VerificationType.NUMERIC,
                    passed=match,
                    details=(
                        f"Claimed={claimed_count} Computed={computed} → MATCH"
                        if match else
                        f"Claimed={claimed_count} Computed={computed} → MISMATCH"
                    ),
                    evidence_id=calc_evidence[0].evidence_id,
                    is_critical=False,
                ))
            except (TypeError, ValueError):
                pass

        return checks

    # ── F: Knowledge Verification ─────────────────────────────────────────────

    def _verify_knowledge(
        self,
        evidence_list: List[VerificationEvidence],
    ) -> List[VerificationCheck]:
        """Is the cited knowledge source active and not archived?"""
        checks = []

        kb_evidence = [e for e in evidence_list if e.type == EvidenceSource.KNOWLEDGE_SOURCE]
        if not kb_evidence:
            return checks

        for e in kb_evidence:
            is_active = e.metadata.get("is_active", True)
            checks.append(VerificationCheck(
                name=f"knowledge_source_active:{e.reference[:40]}",
                type=VerificationType.KNOWLEDGE,
                passed=bool(is_active),
                details=(
                    f"Source {e.source} is active"
                    if is_active else
                    f"Source {e.source} is ARCHIVED — must not be cited"
                ),
                is_critical=not is_active,  # Archived source is critical failure
                evidence_id=e.evidence_id,
            ))

        return checks

    # ── G: Permission Verification ────────────────────────────────────────────

    def _verify_permission(
        self,
        execution_result: Dict,
        context: Dict,
    ) -> List[VerificationCheck]:
        """Was the action executed under valid authority?"""
        checks = []

        # Check HTTP status for permission denial
        http_status = execution_result.get("http_status") or execution_result.get("status_code")
        if http_status is not None:
            is_denied = int(http_status) in (401, 403)
            checks.append(VerificationCheck(
                name="permission_not_denied",
                type=VerificationType.PERMISSION,
                passed=not is_denied,
                details=(
                    f"Action permitted (HTTP {http_status})"
                    if not is_denied else
                    f"Action DENIED (HTTP {http_status}) — authorization failure"
                ),
                is_critical=True,
            ))

        # Check for error message indicating permission issue
        error_msg = str(execution_result.get("error", "")).lower()
        if any(kw in error_msg for kw in ("forbidden", "unauthorized", "permission denied", "not allowed")):
            checks.append(VerificationCheck(
                name="no_permission_error_in_response",
                type=VerificationType.PERMISSION,
                passed=False,
                details=f"Permission error detected in response: {error_msg[:100]}",
                is_critical=True,
            ))

        return checks

    # ── H: Cross-Source Verification ─────────────────────────────────────────

    def _verify_cross_source(
        self,
        evidence_list: List[VerificationEvidence],
    ) -> List[VerificationCheck]:
        """Do multiple trusted sources agree?"""
        checks = []

        has_conflict = EvidenceHierarchy.has_conflict(evidence_list)
        high_auth = [
            e for e in evidence_list
            if EVIDENCE_AUTHORITY.get(e.type, 0.0) >= 0.80
        ]

        checks.append(VerificationCheck(
            name="cross_source_agreement",
            type=VerificationType.CROSS,
            passed=not has_conflict,
            details=(
                f"All {len(high_auth)} high-authority sources agree"
                if not has_conflict else
                "CONFLICT: High-authority sources disagree — do not present either value as verified"
            ),
            is_critical=False,
        ))

        return checks

    # ── I: Business Rule Verification ────────────────────────────────────────

    def _verify_business_rules(
        self,
        execution_result: Dict,
        expected_state: Dict,
        context: Dict,
    ) -> List[VerificationCheck]:
        """Does the final state satisfy application business rules?"""
        checks = []

        rules = expected_state.get("business_rules", [])
        for rule in rules:
            rule_name = rule.get("name", "unnamed_rule")
            rule_field = rule.get("field")
            rule_value = rule.get("expected_value")
            rule_operator = rule.get("operator", "equals")

            actual = execution_result.get(rule_field)
            if actual is None:
                actual = (execution_result.get("data") or {}).get(rule_field)

            passed = False
            if actual is not None and rule_value is not None:
                try:
                    if rule_operator == "equals":
                        passed = actual == rule_value
                    elif rule_operator == "gte":
                        passed = float(actual) >= float(rule_value)
                    elif rule_operator == "lte":
                        passed = float(actual) <= float(rule_value)
                    elif rule_operator == "contains":
                        passed = str(rule_value) in str(actual)
                except Exception:
                    passed = False

            checks.append(VerificationCheck(
                name=f"business_rule:{rule_name}",
                type=VerificationType.BUSINESS,
                passed=passed,
                details=(
                    f"Rule '{rule_name}': {rule_field}={actual} {rule_operator} {rule_value} → {'PASS' if passed else 'FAIL'}"
                ),
                is_critical=rule.get("is_critical", False),
            ))

        return checks


# ── Singleton ─────────────────────────────────────────────────────────────────

verification_engine = VerificationEngine()
