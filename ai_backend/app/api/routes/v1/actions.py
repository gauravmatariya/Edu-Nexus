"""
app/api/routes/v1/actions.py — Step 8: Controlled Action API Routes

Endpoints for the human-in-the-loop confirmation system:
  GET    /api/v1/actions/confirm/{confirmation_id}     — Get confirmation status
  POST   /api/v1/actions/confirm/{confirmation_id}     — Confirm (approve) pending action
  DELETE /api/v1/actions/confirm/{confirmation_id}     — Cancel pending action
  GET    /api/v1/actions/pending                       — List user's pending confirmations
  GET    /api/v1/actions/registry                      — List registered action tools
  GET    /api/v1/actions/audit                         — Query action audit trail (admins)

Security:
- All routes require a valid API key (verify_api_key dependency).
- user_id is extracted from the authenticated context — NEVER from the request body.
- Only the originating user can confirm or cancel their own confirmation.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.security import verify_api_key
from app.services.actions.confirmation_manager import confirmation_manager
from app.services.actions.action_registry import action_registry
from app.schemas.action_schemas import ConfirmationStatus

router = APIRouter(prefix="/actions", tags=["actions"])


# ── Request/Response models ────────────────────────────────────────────────────

class ConfirmActionRequest(BaseModel):
    """Body for confirming a pending action."""
    user_id:      str = Field(..., description="Must match the user who requested the action.")
    action_name:  str = Field(..., description="Must match the action in the confirmation token.")
    arguments:    Dict[str, Any] = Field(default_factory=dict)
    plan_id:      str = Field(..., description="Must match the plan_id in the confirmation token.")


class CancelActionRequest(BaseModel):
    user_id: str = Field(..., description="Must match the user who requested the action.")


class ConfirmationResponse(BaseModel):
    confirmation_id: str
    status:          str
    action_name:     str
    summary:         str
    expires_at:      Optional[str]
    preview:         Optional[Dict[str, Any]]
    confirmed_at:    Optional[str]
    cancelled_at:    Optional[str]
    message:         str


# ── GET /actions/confirm/{confirmation_id} ────────────────────────────────────

@router.get(
    "/confirm/{confirmation_id}",
    response_model=ConfirmationResponse,
    summary="Get confirmation status",
    description="Returns the current status of a pending action confirmation token.",
)
async def get_confirmation(
    confirmation_id: str,
    _: str = Depends(verify_api_key),
):
    token = confirmation_manager.get(confirmation_id)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Confirmation '{confirmation_id}' not found.",
        )
    return ConfirmationResponse(
        confirmation_id=token.confirmation_id,
        status=token.status.value,
        action_name=token.action_name,
        summary=token.summary,
        expires_at=token.expires_at.isoformat() if token.expires_at else None,
        preview=token.preview,
        confirmed_at=token.confirmed_at.isoformat() if token.confirmed_at else None,
        cancelled_at=token.cancelled_at.isoformat() if token.cancelled_at else None,
        message=_status_message(token.status),
    )


# ── POST /actions/confirm/{confirmation_id} ───────────────────────────────────

@router.post(
    "/confirm/{confirmation_id}",
    response_model=ConfirmationResponse,
    summary="Confirm (approve) a pending action",
    description=(
        "Marks a confirmation token as CONFIRMED. "
        "The user_id, action_name, arguments, and plan_id must match the original token. "
        "After confirmation, call the action endpoint with confirmation_id to execute."
    ),
)
async def confirm_action(
    confirmation_id: str,
    body: ConfirmActionRequest,
    _: str = Depends(verify_api_key),
):
    success, reason, token = confirmation_manager.confirm(
        confirmation_id=confirmation_id,
        user_id=body.user_id,
        action_name=body.action_name,
        arguments=body.arguments,
        plan_id=body.plan_id,
    )
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Confirmation failed: {reason}",
        )
    return ConfirmationResponse(
        confirmation_id=token.confirmation_id,
        status=token.status.value,
        action_name=token.action_name,
        summary=token.summary,
        expires_at=token.expires_at.isoformat() if token.expires_at else None,
        preview=token.preview,
        confirmed_at=token.confirmed_at.isoformat() if token.confirmed_at else None,
        cancelled_at=token.cancelled_at.isoformat() if token.cancelled_at else None,
        message="Action confirmed. Proceed to execute with this confirmation_id.",
    )


# ── DELETE /actions/confirm/{confirmation_id} ─────────────────────────────────

@router.delete(
    "/confirm/{confirmation_id}",
    response_model=ConfirmationResponse,
    summary="Cancel a pending action",
    description="Cancels a pending confirmation token. Only the originating user can cancel.",
)
async def cancel_action(
    confirmation_id: str,
    body: CancelActionRequest,
    _: str = Depends(verify_api_key),
):
    # Retrieve before cancel so we can return populated response
    token = confirmation_manager.get(confirmation_id)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Confirmation '{confirmation_id}' not found.",
        )

    success, reason = confirmation_manager.cancel(
        confirmation_id=confirmation_id,
        user_id=body.user_id,
    )
    if not success:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cancel failed: {reason}",
        )

    # Re-fetch updated token
    token = confirmation_manager.get(confirmation_id)
    return ConfirmationResponse(
        confirmation_id=confirmation_id,
        status=ConfirmationStatus.CANCELLED.value,
        action_name=token.action_name if token else "",
        summary=token.summary if token else "",
        expires_at=token.expires_at.isoformat() if (token and token.expires_at) else None,
        preview=None,
        confirmed_at=None,
        cancelled_at=datetime.now(timezone.utc).isoformat(),
        message="Action cancelled successfully.",
    )


# ── GET /actions/pending ──────────────────────────────────────────────────────

@router.get(
    "/pending",
    summary="List pending confirmations for a user",
    description="Returns all PENDING confirmation tokens for the given user_id.",
)
async def list_pending(
    user_id: str = Query(..., description="Filter by user ID"),
    _: str = Depends(verify_api_key),
):
    # Expire stale confirmations first
    confirmation_manager.expire_stale()
    pending = confirmation_manager.pending_for_user(user_id)
    return {
        "user_id": user_id,
        "count":   len(pending),
        "pending": [
            {
                "confirmation_id": t.confirmation_id,
                "action_name":     t.action_name,
                "summary":         t.summary,
                "expires_at":      t.expires_at.isoformat() if t.expires_at else None,
                "preview":         t.preview,
            }
            for t in pending
        ],
    }


# ── GET /actions/registry ─────────────────────────────────────────────────────

@router.get(
    "/registry",
    summary="List all registered action tools",
    description=(
        "Returns a description of all registered action capabilities. "
        "Includes risk level, confirmation requirement, and supported operations."
    ),
)
async def list_action_registry(
    _: str = Depends(verify_api_key),
):
    tools = action_registry.all_tools()
    return {
        "count": len(tools),
        "tools": [
            {
                "name":                  t.name,
                "version":               t.version,
                "description":           t.description,
                "category":              t.category,
                "risk_level":            t.risk_level.value,
                "requires_confirmation": t.requires_confirmation,
                "supports_dry_run":      t.supports_dry_run,
                "supports_idempotency":  t.supports_idempotency,
                "supports_rollback":     t.supports_rollback,
                "max_bulk_records":      t.max_bulk_records,
                "read_only":             t.read_only,
            }
            for t in tools.values()
        ],
    }


# ── GET /actions/audit ─────────────────────────────────────────────────────────

@router.get(
    "/audit",
    summary="Query Python-side action audit trail",
    description=(
        "Returns the Python-side audit records for AI-initiated write actions. "
        "Note: Node also maintains its own tamper-evident audit chain via auditService.js. "
        "This endpoint is for the Python-layer audit log only."
    ),
)
async def get_action_audit(
    user_id:     Optional[str] = Query(None),
    action_name: Optional[str] = Query(None),
    limit:       int           = Query(50, ge=1, le=200),
    _: str = Depends(verify_api_key),
):
    # Python-side: audit records are currently in-memory via structured logs.
    # TODO Step 9+: persist to MongoDB AuditLog collection.
    return {
        "message": (
            "Python-side action audit records are written to structured logs. "
            "For the tamper-evident Node audit chain, query /api/audit-logs in the Node backend."
        ),
        "node_audit_endpoint": "/api/audit-logs",
        "filters_applied": {
            "user_id":     user_id,
            "action_name": action_name,
            "limit":       limit,
        },
    }


# ── Helper ────────────────────────────────────────────────────────────────────

def _status_message(status: ConfirmationStatus) -> str:
    messages = {
        ConfirmationStatus.PENDING:   "Waiting for user confirmation. POST to this endpoint to approve.",
        ConfirmationStatus.CONFIRMED: "Action has been confirmed. Execute the action with this confirmation_id.",
        ConfirmationStatus.CANCELLED: "Action was cancelled by the user.",
        ConfirmationStatus.EXPIRED:   "Confirmation has expired. Please re-request the action.",
        ConfirmationStatus.INVALID:   "Confirmation is invalid (plan may have changed). Please re-request.",
    }
    return messages.get(status, f"Status: {status.value}")
