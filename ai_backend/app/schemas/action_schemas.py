"""
app/schemas/action_schemas.py — Step 8: Controlled Action Layer Schemas.

Defines all Pydantic models for the action system:
- RiskLevel:          Deterministic classification, LLM cannot change it
- ActionStatus:       Full state machine for action lifecycle
- ActionEventType:    Events emitted during action execution
- ActionToolDefinition: Registry entry for each action capability
- ActionRequest:      Validated incoming action instruction
- ActionResult:       Final outcome from an executed action
- ActionConfirmation: User-scoped, time-bounded approval token
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, field_validator


# ── Risk Classification ───────────────────────────────────────────────────────

class RiskLevel(str, Enum):
    """
    Deterministic risk classification for action tools.

    The LLM CANNOT lower a risk level.  Risk is set at tool-definition time
    and is immutable at runtime.
    """
    LOW      = "LOW"       # non-destructive metadata updates
    MEDIUM   = "MEDIUM"    # normal record edits, progress save
    HIGH     = "HIGH"      # module create/send, notifications, bulk updates
    CRITICAL = "CRITICAL"  # password, role, permission, security/account ops


# ── Action Lifecycle States ────────────────────────────────────────────────────

class ActionStatus(str, Enum):
    """Complete state machine for an action."""
    # Happy path
    PLANNED               = "PLANNED"
    AUTHORIZED            = "AUTHORIZED"
    WAITING_CONFIRMATION  = "WAITING_CONFIRMATION"
    CONFIRMED             = "CONFIRMED"
    EXECUTING             = "EXECUTING"
    VERIFYING             = "VERIFYING"
    COMPLETED             = "COMPLETED"

    # Failure branches
    DENIED                = "DENIED"
    FAILED                = "FAILED"
    ROLLED_BACK           = "ROLLED_BACK"
    PARTIALLY_COMPLETED   = "PARTIALLY_COMPLETED"
    CANCELLED             = "CANCELLED"
    EXPIRED               = "EXPIRED"
    NEEDS_VERIFICATION    = "NEEDS_VERIFICATION"  # outcome uncertain


# ── Confirmation States ────────────────────────────────────────────────────────

class ConfirmationStatus(str, Enum):
    PENDING   = "PENDING"
    CONFIRMED = "CONFIRMED"
    CANCELLED = "CANCELLED"
    EXPIRED   = "EXPIRED"
    INVALID   = "INVALID"   # plan changed after confirmation was issued


# ── Action Event Types ─────────────────────────────────────────────────────────

class ActionEventType(str, Enum):
    """Events emitted to TaskContext during action execution."""
    ACTION_PLANNED                 = "ACTION_PLANNED"
    ACTION_PERMISSION_CHECKED      = "ACTION_PERMISSION_CHECKED"
    ACTION_WAITING_CONFIRMATION    = "ACTION_WAITING_CONFIRMATION"
    ACTION_CONFIRMED               = "ACTION_CONFIRMED"
    ACTION_STARTED                 = "ACTION_STARTED"
    ACTION_COMPLETED               = "ACTION_COMPLETED"
    ACTION_FAILED                  = "ACTION_FAILED"
    ACTION_ROLLED_BACK             = "ACTION_ROLLED_BACK"
    ACTION_PARTIALLY_COMPLETED     = "ACTION_PARTIALLY_COMPLETED"
    ACTION_VERIFICATION_STARTED    = "ACTION_VERIFICATION_STARTED"
    ACTION_VERIFICATION_COMPLETED  = "ACTION_VERIFICATION_COMPLETED"
    ACTION_DENIED                  = "ACTION_DENIED"
    ACTION_CANCELLED               = "ACTION_CANCELLED"
    ACTION_EXPIRED                 = "ACTION_EXPIRED"
    ACTION_DRY_RUN_COMPLETED       = "ACTION_DRY_RUN_COMPLETED"


# ── Action Tool Definition ─────────────────────────────────────────────────────

class ActionToolDefinition(BaseModel):
    """
    Registry entry that describes a controlled write action.

    Risk, capabilities, and confirmation requirements are set here — immutably.
    The LLM reads descriptions but cannot alter any security-relevant field.
    """
    name:                  str
    version:               str = "1.0"
    description:           str
    category:              str  # MODULE | SUBMISSION | NOTIFICATION | PROFILE | SECURITY

    # Security properties — immutable at runtime
    read_only:             bool = False  # Always False for action tools
    risk_level:            RiskLevel
    required_capabilities: List[str] = Field(default_factory=list)
    requires_confirmation: bool
    supports_dry_run:      bool = True
    supports_idempotency:  bool = False
    supports_rollback:     bool = False  # Only where Node service supports it

    # Safety limits
    max_bulk_records:      Optional[int] = None  # None = not a bulk operation

    # Input/output schema hints (for documentation; actual validation is separate)
    input_schema:          Dict[str, Any] = Field(default_factory=dict)
    output_schema:         Dict[str, Any] = Field(default_factory=dict)

    # Node internal endpoint to call
    node_action_endpoint:  Optional[str] = None  # e.g. "/internal/ai/action/module/create"
    node_dry_run_endpoint: Optional[str] = None

    class Config:
        frozen = True  # Tool definitions are immutable after registration


# ── Action Request ─────────────────────────────────────────────────────────────

class ActionRequest(BaseModel):
    """
    Validated instruction for the ActionExecutor.

    Every field is strictly typed.  The executor validates arguments against
    the tool's input_schema before proceeding.
    """
    task_id:          str
    plan_id:          str
    step_id:          str
    action_name:      str
    arguments:        Dict[str, Any] = Field(default_factory=dict)
    idempotency_key:  Optional[str] = None
    dry_run:          bool = False
    confirmation_id:  Optional[str] = None

    @field_validator("action_name")
    @classmethod
    def action_name_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("action_name must not be empty")
        return v.strip()

    @field_validator("task_id", "plan_id", "step_id")
    @classmethod
    def ids_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("IDs must not be empty")
        return v.strip()


# ── Action Result ──────────────────────────────────────────────────────────────

class ChangeRecord(BaseModel):
    """Captures a single field change: before → after."""
    field:      str
    before:     Any = None
    after:      Any = None
    resource:   Optional[str] = None  # which resource this change belongs to


class PartialResultItem(BaseModel):
    """One item in a bulk partial-success result."""
    index:      int
    identifier: str   # e.g. user_id or module_id
    success:    bool
    status:     ActionStatus
    message:    str = ""
    resource_id: Optional[str] = None


class ActionResult(BaseModel):
    """
    Authoritative outcome of an action.

    Rules:
    - success=True ONLY when the underlying Node service confirmed completion.
    - If Node returned 403 → status=DENIED, success=False.
    - If Node returned 500 → status=FAILED, success=False.
    - If verification could not confirm → status=NEEDS_VERIFICATION.
    - For bulk: success=False if ANY item failed; partial_results carries details.
    """
    success:          bool
    action:           str
    status:           ActionStatus
    resource_type:    Optional[str] = None
    resource_id:      Optional[str] = None
    message:          str = ""
    warnings:         List[str] = Field(default_factory=list)
    changes:          List[ChangeRecord] = Field(default_factory=list)
    partial_results:  List[PartialResultItem] = Field(default_factory=list)
    audit_id:         Optional[str] = None
    dry_run:          bool = False
    dry_run_preview:  Optional[Dict[str, Any]] = None   # populated when dry_run=True
    duration_ms:      int = 0
    node_status_code: Optional[int] = None  # raw HTTP status from Node


# ── Action Confirmation ────────────────────────────────────────────────────────

def _compute_action_hash(action_name: str, arguments: Dict[str, Any], plan_id: str) -> str:
    """
    SHA-256 fingerprint of the canonical action plan.

    Changing action_name, arguments, or plan_id produces a different hash.
    This prevents: approve plan A → execute plan B.
    """
    canonical = json.dumps(
        {"action": action_name, "plan_id": plan_id, "args": arguments},
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


class ActionConfirmation(BaseModel):
    """
    Time-bounded, user-scoped approval token for a single action.

    Security properties:
    - user_id:    Only the originating user can confirm.
    - task_id:    Scoped to the originating task.
    - plan_id:    Scoped to the specific plan version.
    - action_hash: SHA-256 of canonical (action_name + arguments + plan_id).
                  If arguments change → hash mismatch → confirmation invalid.
    - expires_at: Stale confirmations are never executed.
    """
    confirmation_id:  str
    user_id:          str
    task_id:          str
    plan_id:          str
    action_name:      str
    action_hash:      str   # SHA-256 fingerprint
    summary:          str   # human-readable description shown to user
    preview:          Optional[Dict[str, Any]] = None  # dry-run result
    expires_at:       datetime
    status:           ConfirmationStatus = ConfirmationStatus.PENDING
    created_at:       datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    confirmed_at:     Optional[datetime] = None
    cancelled_at:     Optional[datetime] = None

    @classmethod
    def create(
        cls,
        confirmation_id: str,
        user_id: str,
        task_id: str,
        plan_id: str,
        action_name: str,
        arguments: Dict[str, Any],
        summary: str,
        expiry_seconds: int = 300,
        preview: Optional[Dict[str, Any]] = None,
    ) -> "ActionConfirmation":
        return cls(
            confirmation_id=confirmation_id,
            user_id=user_id,
            task_id=task_id,
            plan_id=plan_id,
            action_name=action_name,
            action_hash=_compute_action_hash(action_name, arguments, plan_id),
            summary=summary,
            preview=preview,
            expires_at=datetime.now(timezone.utc).replace(microsecond=0).__class__.fromisoformat(
                datetime.now(timezone.utc).isoformat()
            ).replace(
                second=datetime.now(timezone.utc).second
            ),
        )

    def is_valid_for(
        self,
        user_id: str,
        action_name: str,
        arguments: Dict[str, Any],
        plan_id: str,
    ) -> tuple[bool, str]:
        """
        Validates that this confirmation token is still usable.

        Returns (valid: bool, reason: str).
        """
        if self.status != ConfirmationStatus.PENDING:
            return False, f"Confirmation is {self.status.value}"
        if datetime.now(timezone.utc) > self.expires_at:
            return False, "Confirmation has expired"
        if self.user_id != user_id:
            return False, "Confirmation does not belong to this user"
        if self.action_name != action_name:
            return False, "Action name does not match confirmed action"
        if self.plan_id != plan_id:
            return False, "Plan ID does not match confirmed plan"
        current_hash = _compute_action_hash(action_name, arguments, plan_id)
        if current_hash != self.action_hash:
            return False, "Action arguments have changed since confirmation was issued — please confirm again"
        return True, "ok"


# ── Action Event ───────────────────────────────────────────────────────────────

class ActionEvent(BaseModel):
    """Event emitted to TaskContext during action lifecycle."""
    event_type:       ActionEventType
    action_name:      str
    task_id:          str
    step_id:          str
    timestamp:        datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    data:             Dict[str, Any] = Field(default_factory=dict)
    message:          str = ""


# ── Audit Record ───────────────────────────────────────────────────────────────

class ActionAuditRecord(BaseModel):
    """
    Audit record produced by the Python layer.

    Minimum fields required.  Never log: password, tokens, API keys, secrets.
    The Node auditService also logs via its own chain — this is the Python-side record.
    """
    audit_id:         str
    user_id:          str
    task_id:          str
    plan_id:          str
    action_name:      str
    resource_type:    Optional[str] = None
    resource_id:      Optional[str] = None
    timestamp:        datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    status:           ActionStatus
    confirmation_id:  Optional[str] = None
    dry_run:          bool = False
    result_summary:   str = ""
    node_status_code: Optional[int] = None
    duration_ms:      int = 0
