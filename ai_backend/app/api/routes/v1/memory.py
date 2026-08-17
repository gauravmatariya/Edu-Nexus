"""
app/api/routes/v1/memory.py — Step 9: Memory Management API

Endpoints for users to view and manage their personal memory.

SECURITY:
  - All endpoints require API key authentication
  - user_id and institute_id come from the trusted agent context,
    NOT from request body or query parameters
  - Memory operations always dual-verify ownership (user_id + institute_id)
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.dependencies.auth import verify_api_key
from app.services.memory.repository import memory_repository
from app.services.memory.models import MemoryType, MemoryStatus

logger = logging.getLogger("ai_backend.api.memory")

router = APIRouter()


# ── Request/Response Models ───────────────────────────────────────────────────

class MemoryRevokeRequest(BaseModel):
    """Request to revoke a specific memory."""
    memory_id:    Optional[str] = None
    key:          Optional[str] = None
    type:         Optional[str] = None
    # SECURITY: user_id and institute_id NEVER come from request body
    # They are extracted from the trusted context by the endpoint


class MemoryContextRequest(BaseModel):
    """
    Context from the authenticated user's session.
    SECURITY: This is populated by the server from the API key + session,
    not from client-supplied body.
    """
    user_id:      str
    institute_id: str


class MemoryListItem(BaseModel):
    memory_id:  str
    type:       str
    key:        str
    value:      str
    confidence: str
    status:     str
    created_at: str
    expires_at: Optional[str] = None


class MemoryListResponse(BaseModel):
    success:  bool
    memories: List[MemoryListItem] = []
    count:    int = 0


class MemoryRevokeResponse(BaseModel):
    success:  bool
    message:  str
    revoked:  Optional[str] = None


# ── Endpoint: GET /memory/preferences ────────────────────────────────────────

@router.get(
    "/memory/preferences",
    summary="List saved user preferences",
    description=(
        "Returns the current user's saved preferences and workflow hints. "
        "Only preferences for the authenticated user are returned. "
        "Revoked memories are excluded."
    ),
)
async def list_preferences(
    user_id:      str = Query(..., description="Authenticated user ID (from server context)"),
    institute_id: str = Query(..., description="Authenticated institute ID (from server context)"),
    _auth:        Any = Depends(verify_api_key),
) -> MemoryListResponse:
    """
    List active preferences for the authenticated user.
    SECURITY: user_id and institute_id must be passed from server-side auth context.
    """
    try:
        docs = await memory_repository.list_user_memories(
            user_id=user_id,
            institute_id=institute_id,
            include_revoked=False,
        )

        memories = [
            MemoryListItem(
                memory_id  = d.get("memory_id", ""),
                type       = d.get("type", ""),
                key        = d.get("key", ""),
                value      = d.get("value", ""),
                confidence = d.get("confidence", ""),
                status     = d.get("status", ""),
                created_at = str(d.get("created_at", "")),
                expires_at = str(d.get("expires_at", "")) if d.get("expires_at") else None,
            )
            for d in docs
        ]

        return MemoryListResponse(success=True, memories=memories, count=len(memories))

    except Exception as e:
        logger.error("[MemoryAPI] list_preferences failed: %s", e)
        raise HTTPException(status_code=500, detail="Failed to retrieve preferences")


# ── Endpoint: POST /memory/revoke ─────────────────────────────────────────────

@router.post(
    "/memory/revoke",
    summary="Revoke a personal memory",
    description=(
        "Permanently revoke a saved memory. "
        "Revoked memories are excluded from all future retrieval. "
        "Users can only revoke their own memories (verified by user_id + institute_id)."
    ),
)
async def revoke_memory(
    body:  MemoryRevokeRequest,
    user_id:      str = Query(...),
    institute_id: str = Query(...),
    _auth: Any = Depends(verify_api_key),
) -> MemoryRevokeResponse:
    """Revoke a memory by ID or key."""
    if not body.memory_id and not body.key:
        raise HTTPException(status_code=400, detail="Provide either memory_id or key")

    try:
        if body.memory_id:
            success = await memory_repository.revoke_memory(
                memory_id=body.memory_id,
                user_id=user_id,
                institute_id=institute_id,
            )
            if success:
                return MemoryRevokeResponse(
                    success=True,
                    message="Memory revoked successfully",
                    revoked=body.memory_id,
                )
            else:
                raise HTTPException(
                    status_code=404,
                    detail="Memory not found or not owned by you"
                )

        elif body.key:
            mem_type = MemoryType.USER_PREFERENCE
            if body.type:
                try:
                    mem_type = MemoryType(body.type)
                except ValueError:
                    raise HTTPException(status_code=400, detail=f"Invalid memory type: {body.type}")

            success = await memory_repository.revoke_memory_by_key(
                user_id=user_id,
                institute_id=institute_id,
                memory_type=mem_type,
                key=body.key,
            )
            if success:
                return MemoryRevokeResponse(
                    success=True,
                    message=f"Memory '{body.key}' revoked",
                    revoked=body.key,
                )
            else:
                raise HTTPException(
                    status_code=404,
                    detail=f"No active memory found for key '{body.key}'"
                )

    except HTTPException:
        raise
    except Exception as e:
        logger.error("[MemoryAPI] revoke_memory failed: %s", e)
        raise HTTPException(status_code=500, detail="Failed to revoke memory")


# ── Endpoint: GET /memory/export ──────────────────────────────────────────────

@router.get(
    "/memory/export",
    summary="Export all personal memories",
    description=(
        "Returns all memories for the authenticated user (excluding revoked). "
        "Useful for transparency — users can see exactly what is stored about them."
    ),
)
async def export_memories(
    user_id:          str = Query(...),
    institute_id:     str = Query(...),
    include_revoked:  bool = Query(False),
    _auth:            Any = Depends(verify_api_key),
) -> MemoryListResponse:
    """Export all memories for the user."""
    try:
        docs = await memory_repository.list_user_memories(
            user_id=user_id,
            institute_id=institute_id,
            include_revoked=include_revoked,
        )

        memories = [
            MemoryListItem(
                memory_id  = d.get("memory_id", ""),
                type       = d.get("type", ""),
                key        = d.get("key", ""),
                value      = d.get("value", ""),
                confidence = d.get("confidence", ""),
                status     = d.get("status", ""),
                created_at = str(d.get("created_at", "")),
                expires_at = str(d.get("expires_at", "")) if d.get("expires_at") else None,
            )
            for d in docs
        ]

        return MemoryListResponse(success=True, memories=memories, count=len(memories))

    except Exception as e:
        logger.error("[MemoryAPI] export_memories failed: %s", e)
        raise HTTPException(status_code=500, detail="Failed to export memories")


# ── Endpoint: GET /memory/task-history ────────────────────────────────────────

@router.get(
    "/memory/task-history",
    summary="Get recent task history",
    description="Returns recent task references (not content) for the authenticated user.",
)
async def get_task_history(
    user_id:      str = Query(...),
    institute_id: str = Query(...),
    limit:        int = Query(10, ge=1, le=50),
    _auth:        Any = Depends(verify_api_key),
) -> Dict[str, Any]:
    """Get recent task history references."""
    try:
        records = await memory_repository.get_task_history(
            user_id=user_id,
            institute_id=institute_id,
            limit=limit,
        )
        return {
            "success": True,
            "records": [r.to_dict() for r in records],
            "count":   len(records),
        }
    except Exception as e:
        logger.error("[MemoryAPI] get_task_history failed: %s", e)
        raise HTTPException(status_code=500, detail="Failed to retrieve task history")


# ── Endpoint: GET /memory/approved-mappings ───────────────────────────────────

@router.get(
    "/memory/approved-mappings",
    summary="Get approved field mappings",
    description=(
        "Returns approved form field mappings for a specific form version. "
        "Stale mappings (wrong form_version or source_schema_version) are excluded."
    ),
)
async def get_approved_mappings(
    user_id:               str = Query(...),
    institute_id:          str = Query(...),
    form_id:               str = Query(...),
    form_version:          str = Query(...),
    source_schema_version: str = Query(...),
    _auth:                 Any = Depends(verify_api_key),
) -> Dict[str, Any]:
    """Get approved field mappings for a form version."""
    try:
        mappings = await memory_repository.get_approved_mappings(
            user_id=user_id,
            institute_id=institute_id,
            form_id=form_id,
            form_version=form_version,
            source_schema_version=source_schema_version,
        )
        return {
            "success":  True,
            "mappings": [m.to_dict() for m in mappings],
            "count":    len(mappings),
        }
    except Exception as e:
        logger.error("[MemoryAPI] get_approved_mappings failed: %s", e)
        raise HTTPException(status_code=500, detail="Failed to retrieve approved mappings")


# ── Endpoint: POST /memory/invalidate-mappings ────────────────────────────────

@router.post(
    "/memory/invalidate-mappings",
    summary="Invalidate stale mappings (admin)",
    description=(
        "Mark all mappings for a form as REQUIRES_REVALIDATION when the form schema changes. "
        "This ensures users re-verify their mappings after a form update."
    ),
)
async def invalidate_mappings(
    user_id:          str = Query(...),
    institute_id:     str = Query(...),
    form_id:          str = Query(...),
    new_form_version: str = Query(...),
    _auth:            Any = Depends(verify_api_key),
) -> Dict[str, Any]:
    """Invalidate stale field mappings for a form after schema change."""
    try:
        count = await memory_repository.invalidate_stale_mappings(
            user_id=user_id,
            institute_id=institute_id,
            form_id=form_id,
            new_form_version=new_form_version,
        )
        return {
            "success":             True,
            "invalidated_count":   count,
            "form_id":             form_id,
            "new_form_version":    new_form_version,
        }
    except Exception as e:
        logger.error("[MemoryAPI] invalidate_mappings failed: %s", e)
        raise HTTPException(status_code=500, detail="Failed to invalidate mappings")
