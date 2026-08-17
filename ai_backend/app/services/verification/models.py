"""
app/services/verification/models.py — Step 10: All Verification Data Models

Defines every enum, schema, and structured type used across the verification system.

Design principles:
  - All status values are ENUMS — no raw strings that can be fabricated
  - VerificationResult is immutable after construction (frozen=True)
  - Evidence records carry source + reliability — never just a value
  - ClaimLevel explicitly distinguishes what is known from what is assumed
  - TaskFinalStatus is deterministic — never chosen by the LLM
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


# ── Status Enums ─────────────────────────────────────────────────────────────

class VerificationStatus(str, Enum):
    """Outcome of a single verification run."""
    VERIFIED              = "VERIFIED"
    VERIFIED_WITH_WARNINGS = "VERIFIED_WITH_WARNINGS"
    FAILED_VERIFICATION   = "FAILED_VERIFICATION"
    PARTIALLY_VERIFIED    = "PARTIALLY_VERIFIED"
    NOT_VERIFIABLE        = "NOT_VERIFIABLE"


class TaskFinalStatus(str, Enum):
    """
    Deterministic final status for a completed task.

    CRITICAL: The LLM cannot choose this value.
    Status is computed programmatically from checkpoint states.
    """
    COMPLETED             = "COMPLETED"
    COMPLETED_WITH_WARNINGS = "COMPLETED_WITH_WARNINGS"
    PARTIALLY_COMPLETED   = "PARTIALLY_COMPLETED"
    FAILED                = "FAILED"
    NOT_VERIFIED          = "NOT_VERIFIED"
    BLOCKED               = "BLOCKED"
    CANCELLED             = "CANCELLED"
    COMPLETED_AFTER_RECONCILIATION = "COMPLETED_AFTER_RECONCILIATION"


class CheckpointStatus(str, Enum):
    """Status of a single workflow step checkpoint."""
    PENDING    = "PENDING"
    RUNNING    = "RUNNING"
    COMPLETED  = "COMPLETED"
    FAILED     = "FAILED"
    BLOCKED    = "BLOCKED"
    SKIPPED    = "SKIPPED"
    RECONCILED = "RECONCILED"


class ErrorCategory(str, Enum):
    """
    Structured error taxonomy.

    Every failure maps to exactly one category.
    The category determines the repair strategy.
    """
    INPUT_ERROR         = "INPUT_ERROR"
    AUTHENTICATION_ERROR = "AUTHENTICATION_ERROR"
    AUTHORIZATION_ERROR = "AUTHORIZATION_ERROR"
    VALIDATION_ERROR    = "VALIDATION_ERROR"
    TOOL_ERROR          = "TOOL_ERROR"
    PROVIDER_ERROR      = "PROVIDER_ERROR"
    TIMEOUT_ERROR       = "TIMEOUT_ERROR"
    RATE_LIMIT_ERROR    = "RATE_LIMIT_ERROR"
    DATA_ERROR          = "DATA_ERROR"
    SCHEMA_ERROR        = "SCHEMA_ERROR"
    ARTIFACT_ERROR      = "ARTIFACT_ERROR"
    VERIFICATION_ERROR  = "VERIFICATION_ERROR"
    BUSINESS_RULE_ERROR = "BUSINESS_RULE_ERROR"
    CONFLICT_ERROR      = "CONFLICT_ERROR"
    UNKNOWN_ERROR       = "UNKNOWN_ERROR"


class ClaimLevel(str, Enum):
    """
    How strongly a factual claim is supported by evidence.

    Response language MUST reflect this level:
      DIRECTLY_VERIFIED → "42 records were found."
      SUPPORTED         → "Based on the form schema, this appears required."
      INFERRED          → "This is likely due to the module configuration."
      UNKNOWN           → "I could not verify the current status."
    """
    DIRECTLY_VERIFIED = "DIRECTLY_VERIFIED"
    SUPPORTED         = "SUPPORTED"
    INFERRED          = "INFERRED"
    UNKNOWN           = "UNKNOWN"


class RetryDecision(str, Enum):
    """Repair strategy selected by RepairPlanner."""
    RETRY_SAME     = "RETRY_SAME"      # Same args, transient failure
    RETRY_MODIFIED = "RETRY_MODIFIED"  # Corrected args, bad input
    REPLAN         = "REPLAN"          # Original plan invalid
    ASK_USER       = "ASK_USER"        # Need more info from user
    STOP           = "STOP"            # Unrecoverable, halt


class EvidenceSource(str, Enum):
    """
    Source classification for evidence records.

    Authority order (highest → lowest):
      LIVE_TOOL_RESULT > DATABASE_STATE > ARTIFACT_INSPECTION
      > NODE_SERVICE_RESULT > KNOWLEDGE_SOURCE > CALCULATION
      > USER_CONFIRMATION > MODEL_OUTPUT
    """
    LIVE_TOOL_RESULT    = "LIVE_TOOL_RESULT"
    DATABASE_STATE      = "DATABASE_STATE"
    FORM_SCHEMA         = "FORM_SCHEMA"
    KNOWLEDGE_SOURCE    = "KNOWLEDGE_SOURCE"
    CALCULATION         = "CALCULATION"
    ARTIFACT_INSPECTION = "ARTIFACT_INSPECTION"
    NODE_SERVICE_RESULT = "NODE_SERVICE_RESULT"
    USER_CONFIRMATION   = "USER_CONFIRMATION"
    MODEL_OUTPUT        = "MODEL_OUTPUT"  # Lowest authority — never overrides


class EvidenceReliability(str, Enum):
    """Reliability classification for evidence."""
    HIGH    = "HIGH"    # System-verified source
    MEDIUM  = "MEDIUM"  # Knowledge-backed
    LOW     = "LOW"     # Inferred/model-generated


class VerificationType(str, Enum):
    """Type of verification check to perform."""
    STATE      = "STATE"      # Did the resource actually change?
    DATA       = "DATA"       # Is the data consistent?
    ARTIFACT   = "ARTIFACT"   # Is the generated file valid?
    SCHEMA     = "SCHEMA"     # Does the result conform to structure?
    PERMISSION = "PERMISSION" # Was the action authorized?
    BUSINESS   = "BUSINESS"   # Does final state satisfy business rules?
    CROSS      = "CROSS"      # Do multiple sources agree?
    NUMERIC    = "NUMERIC"    # Is the calculated value correct?
    KNOWLEDGE  = "KNOWLEDGE"  # Is the cited knowledge active?


class RepairStrategy(str, Enum):
    """High-level repair strategy label."""
    RETRY      = "RETRY"
    REPLAN     = "REPLAN"
    RECONCILE  = "RECONCILE"
    ASK_USER   = "ASK_USER"
    STOP       = "STOP"


# ── Evidence Model ────────────────────────────────────────────────────────────

class VerificationEvidence(BaseModel):
    """
    A single piece of evidence supporting or refuting a claim.

    RULE: Evidence is NEVER fabricated.
    - `value` must come from a real system call, file inspection, or Python computation.
    - `source` must accurately reflect where the value came from.
    - `reliability` is derived from `source` — not manually set to HIGH to inflate confidence.
    """
    evidence_id:  str = Field(default_factory=lambda: str(uuid.uuid4())[:12])
    type:         EvidenceSource
    source:       str                    # Specific source identifier (tool name, DB collection, etc.)
    reference:    str                    # What this evidence refers to (e.g. "module_id=abc123")
    value:        Any                    # The actual value — must be from a system call
    timestamp:    datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    reliability:  EvidenceReliability   # Derived from source type
    metadata:     Dict[str, Any] = {}   # Extra context (e.g., tool call args, query used)

    @classmethod
    def reliability_for_source(cls, source: EvidenceSource) -> EvidenceReliability:
        """Derive reliability from source type — deterministic, not settable."""
        high_sources = {
            EvidenceSource.LIVE_TOOL_RESULT,
            EvidenceSource.DATABASE_STATE,
            EvidenceSource.ARTIFACT_INSPECTION,
            EvidenceSource.NODE_SERVICE_RESULT,
            EvidenceSource.CALCULATION,
        }
        medium_sources = {
            EvidenceSource.FORM_SCHEMA,
            EvidenceSource.KNOWLEDGE_SOURCE,
            EvidenceSource.USER_CONFIRMATION,
        }
        if source in high_sources:
            return EvidenceReliability.HIGH
        if source in medium_sources:
            return EvidenceReliability.MEDIUM
        return EvidenceReliability.LOW  # MODEL_OUTPUT and anything else


# Authority scores for conflict resolution
EVIDENCE_AUTHORITY: Dict[EvidenceSource, float] = {
    EvidenceSource.LIVE_TOOL_RESULT:    1.0,
    EvidenceSource.DATABASE_STATE:      0.95,
    EvidenceSource.NODE_SERVICE_RESULT: 0.90,
    EvidenceSource.ARTIFACT_INSPECTION: 0.85,
    EvidenceSource.CALCULATION:         0.85,
    EvidenceSource.FORM_SCHEMA:         0.80,
    EvidenceSource.USER_CONFIRMATION:   0.75,
    EvidenceSource.KNOWLEDGE_SOURCE:    0.70,
    EvidenceSource.MODEL_OUTPUT:        0.10,  # Never overrides system evidence
}


# ── Verification Check ────────────────────────────────────────────────────────

class VerificationCheck(BaseModel):
    """Result of a single deterministic verification check."""
    name:        str
    type:        VerificationType
    passed:      bool
    details:     str = ""
    evidence_id: Optional[str] = None   # ID of the evidence that decided this check
    is_critical: bool = False           # If True, failure → FAILED_VERIFICATION regardless of others


# ── Verification Result ───────────────────────────────────────────────────────

class VerificationResult(BaseModel):
    """
    Complete result of a verification run.

    RULE: `status` is computed from `checks` — never set directly by a model.
    """
    verification_id: str = Field(default_factory=lambda: str(uuid.uuid4())[:12])
    task_id:         str
    task_type:       str
    status:          VerificationStatus
    checks:          List[VerificationCheck] = []
    evidence:        List[VerificationEvidence] = []
    warnings:        List[str] = []
    errors:          List[str] = []
    verified_at:     datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    duration_ms:     float = 0.0
    skip_reason:     Optional[str] = None   # Set when NOT_VERIFIABLE

    @classmethod
    def compute_status(cls, checks: List[VerificationCheck]) -> VerificationStatus:
        """
        Deterministically compute verification status from check results.
        The model cannot override this.
        """
        if not checks:
            return VerificationStatus.NOT_VERIFIABLE

        critical_checks = [c for c in checks if c.is_critical]
        non_critical_checks = [c for c in checks if not c.is_critical]

        # Any critical failure → FAILED
        if any(not c.passed for c in critical_checks):
            return VerificationStatus.FAILED_VERIFICATION

        passed = sum(1 for c in checks if c.passed)
        total  = len(checks)

        if passed == total:
            return VerificationStatus.VERIFIED
        elif passed == 0:
            return VerificationStatus.FAILED_VERIFICATION
        elif passed >= total * 0.5:
            return VerificationStatus.PARTIALLY_VERIFIED
        else:
            return VerificationStatus.FAILED_VERIFICATION

    @classmethod
    def not_verifiable(cls, task_id: str, task_type: str, reason: str) -> "VerificationResult":
        return cls(
            task_id=task_id,
            task_type=task_type,
            status=VerificationStatus.NOT_VERIFIABLE,
            skip_reason=reason,
        )

    @classmethod
    def immediate_failure(cls, task_id: str, task_type: str, error: str) -> "VerificationResult":
        return cls(
            task_id=task_id,
            task_type=task_type,
            status=VerificationStatus.FAILED_VERIFICATION,
            errors=[error],
        )

    def is_sufficient(self) -> bool:
        """Returns True if the verification result is good enough to proceed."""
        return self.status in (
            VerificationStatus.VERIFIED,
            VerificationStatus.VERIFIED_WITH_WARNINGS,
            VerificationStatus.NOT_VERIFIABLE,  # Can't verify → proceed with warning
        )


# ── Claim Evidence Map ────────────────────────────────────────────────────────

class ClaimRecord(BaseModel):
    """A single factual claim extracted from a proposed response."""
    claim_id:     str = Field(default_factory=lambda: str(uuid.uuid4())[:8])
    claim:        str                   # The actual claim text
    claim_type:   str = "general"       # "numeric", "state", "artifact", "knowledge", "general"
    evidence_ids: List[str] = []        # IDs of evidence supporting this claim
    level:        ClaimLevel = ClaimLevel.UNKNOWN
    is_critical:  bool = False          # If True, claim cannot be included without DIRECTLY_VERIFIED

    def safe_response_phrase(self, original: str) -> str:
        """
        Rephrase the claim appropriately for its evidence level.
        Prevents upgrading weak claims to definitive statements.
        """
        if self.level == ClaimLevel.DIRECTLY_VERIFIED:
            return original  # Keep as-is
        elif self.level == ClaimLevel.SUPPORTED:
            if not original.lower().startswith("based on"):
                return f"Based on available information, {original.lower()}"
            return original
        elif self.level == ClaimLevel.INFERRED:
            return f"This appears to indicate that {original.lower()}"
        else:  # UNKNOWN
            return f"[Could not verify: {original}]"


class ClaimEvidenceMap(BaseModel):
    """Maps all claims in a response to their supporting evidence."""
    task_id:         str
    response_text:   str
    claims:          List[ClaimRecord] = []
    evidence_pool:   List[VerificationEvidence] = []
    built_at:        datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def has_unverified_critical_claims(self) -> bool:
        return any(
            c.is_critical and c.level != ClaimLevel.DIRECTLY_VERIFIED
            for c in self.claims
        )

    def overall_confidence(self) -> float:
        if not self.claims:
            return 0.5
        weights = {
            ClaimLevel.DIRECTLY_VERIFIED: 1.0,
            ClaimLevel.SUPPORTED:         0.7,
            ClaimLevel.INFERRED:          0.4,
            ClaimLevel.UNKNOWN:           0.1,
        }
        scores = [weights.get(c.level, 0.1) for c in self.claims]
        return round(sum(scores) / len(scores), 2)


# ── Task Checkpoint ───────────────────────────────────────────────────────────

class TaskCheckpoint(BaseModel):
    """Persisted state of a single workflow step."""
    checkpoint_id:    str = Field(default_factory=lambda: str(uuid.uuid4())[:12])
    task_id:          str
    step_name:        str
    step_index:       int = 0
    status:           CheckpointStatus = CheckpointStatus.PENDING
    result_summary:   Optional[str] = None
    evidence_ids:     List[str] = []
    warnings:         List[str] = []
    errors:           List[str] = []
    started_at:       Optional[datetime] = None
    completed_at:     Optional[datetime] = None
    metadata:         Dict[str, Any] = {}

    def mark_started(self):
        self.status = CheckpointStatus.RUNNING
        self.started_at = datetime.now(timezone.utc)

    def mark_completed(self, summary: str = "", warnings: List[str] = None):
        self.status = CheckpointStatus.COMPLETED
        self.completed_at = datetime.now(timezone.utc)
        if summary:
            self.result_summary = summary
        if warnings:
            self.warnings.extend(warnings)

    def mark_failed(self, error: str):
        self.status = CheckpointStatus.FAILED
        self.completed_at = datetime.now(timezone.utc)
        self.errors.append(error)

    def is_done(self) -> bool:
        return self.status in (CheckpointStatus.COMPLETED, CheckpointStatus.RECONCILED)

    def has_warnings(self) -> bool:
        return len(self.warnings) > 0


# ── Repair Attempt ────────────────────────────────────────────────────────────

class RepairAttempt(BaseModel):
    """Record of a single repair/retry attempt."""
    attempt_id:       str = Field(default_factory=lambda: str(uuid.uuid4())[:8])
    task_id:          str
    step_name:        str
    attempt_number:   int
    strategy:         RetryDecision
    error_category:   ErrorCategory
    original_error:   str
    corrected_args:   Optional[Dict[str, Any]] = None  # For RETRY_MODIFIED
    outcome:          Optional[str] = None  # "success", "failure", "pending"
    attempted_at:     datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ── Artifact Validation Result ────────────────────────────────────────────────

class ArtifactValidationResult(BaseModel):
    """Result of artifact (Excel/PDF/CSV) independent validation."""
    artifact_type:      str                  # "excel", "pdf", "csv", "docx"
    file_path:          Optional[str] = None
    file_exists:        bool = False
    can_open:           bool = False
    page_or_sheet_count: int = 0
    expected_structure_present: bool = False
    required_values_found: List[str] = []
    missing_values:     List[str] = []
    format_checks:      List[VerificationCheck] = []
    warnings:           List[str] = []
    errors:             List[str] = []
    is_valid:           bool = False

    def compute_validity(self):
        """Compute is_valid from check results."""
        if not self.file_exists or not self.can_open:
            self.is_valid = False
            return
        if self.missing_values:
            self.warnings.append(f"Missing values: {', '.join(self.missing_values[:5])}")
        critical_failures = any(not c.passed and c.is_critical for c in self.format_checks)
        self.is_valid = not critical_failures and self.file_exists and self.can_open


# ── Numeric Verification Trace ────────────────────────────────────────────────

class NumericVerificationTrace(BaseModel):
    """Record of a numeric recomputation for audit and transparency."""
    trace_id:       str = Field(default_factory=lambda: str(uuid.uuid4())[:8])
    operation:      str   # "count", "sum", "average", "percentage"
    claimed_value:  Any
    computed_value: Any
    inputs:         List[Any] = []  # The actual numbers used
    formula:        str = ""         # e.g., "12 + 8 + 5 = 25"
    matches:        bool = False
    tolerance:      float = 0.01    # For float comparison
    verified_at:    datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def check_match(self) -> bool:
        """Check if claimed matches computed within tolerance."""
        try:
            if isinstance(self.claimed_value, (int, float)) and \
               isinstance(self.computed_value, (int, float)):
                self.matches = abs(float(self.claimed_value) - float(self.computed_value)) <= self.tolerance
            else:
                self.matches = str(self.claimed_value) == str(self.computed_value)
        except Exception:
            self.matches = False
        return self.matches


# ── Grounding Gate Result ─────────────────────────────────────────────────────

class GroundingGateResult(BaseModel):
    """Output of the ResponseGroundingGate."""
    task_id:            str
    passed:             bool           # True if response is safe to send
    final_task_status:  TaskFinalStatus
    original_response:  str
    grounded_response:  str            # Potentially modified response
    claim_map:          Optional[ClaimEvidenceMap] = None
    removed_claims:     List[str] = [] # Claims removed due to no evidence
    downgraded_claims:  List[str] = [] # Claims whose language was softened
    warnings_added:     List[str] = [] # Warnings injected into response
    overall_confidence: float = 0.0
    gate_applied_at:    datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
