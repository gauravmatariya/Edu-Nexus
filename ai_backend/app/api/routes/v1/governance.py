"""
Governance API Routes — /api/v1/governance
==========================================
Phase 5: Exposes the GovernanceService to the Node.js gateway.

Endpoints:
  GET  /governance/pending                         — list patterns awaiting approval
  POST /governance/approve/{pattern_key}           — approve a learned pattern
  POST /governance/reject/{pattern_key}            — reject a learned pattern
  GET  /governance/history/{entity_type}/{entity_id} — full version history
  POST /governance/rollback                        — roll back to a previous version
  GET  /governance/activity                        — recent governance activity
  GET  /governance/stats                           — governance statistics
"""

from fastapi import APIRouter, Depends, HTTPException, Query, Body
from pydantic import BaseModel, Field
from typing import Optional, List, Any

from app.core.security import verify_api_key
from app.db.connection import get_db
from app.services.knowledge.governance_service import governance_service

router = APIRouter()


# ── Request/Response Schemas ──────────────────────────────────────────────────

class ApprovalRequest(BaseModel):
    institute_id: str
    actor_id: str
    comment: Optional[str] = ""


class RollbackRequest(BaseModel):
    institute_id: str
    entity_type: str
    entity_id: str
    target_version: int
    actor_id: str
    comment: Optional[str] = ""


# ── Routes ────────────────────────────────────────────────────────────────────

@router.get(
    "/pending",
    summary="List learned patterns awaiting administrator approval",
    dependencies=[Depends(verify_api_key)],
)
async def list_pending_promotions(
    institute_id: str = Query(..., description="Institution identifier"),
    limit: int = Query(100, le=500),
):
    db = get_db()
    try:
        patterns = await governance_service.list_pending_promotions(db, institute_id)
        return {"success": True, "count": len(patterns), "patterns": patterns}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/approve/{pattern_key:path}",
    summary="Administrator approves a learned pattern for production use",
    dependencies=[Depends(verify_api_key)],
)
async def approve_pattern(
    pattern_key: str,
    body: ApprovalRequest = Body(...),
):
    db = get_db()
    try:
        success = await governance_service.approve_promotion(
            db=db,
            institute_id=body.institute_id,
            pattern_key=pattern_key,
            actor_id=body.actor_id,
            comment=body.comment or "",
        )
        if not success:
            raise HTTPException(status_code=404, detail=f"Pattern '{pattern_key}' not found.")
        return {
            "success": True,
            "message": f"Pattern '{pattern_key}' approved for production.",
            "pattern_key": pattern_key,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/reject/{pattern_key:path}",
    summary="Administrator rejects a learned pattern",
    dependencies=[Depends(verify_api_key)],
)
async def reject_pattern(
    pattern_key: str,
    body: ApprovalRequest = Body(...),
):
    db = get_db()
    try:
        success = await governance_service.reject_promotion(
            db=db,
            institute_id=body.institute_id,
            pattern_key=pattern_key,
            actor_id=body.actor_id,
            comment=body.comment or "",
        )
        if not success:
            raise HTTPException(status_code=404, detail=f"Pattern '{pattern_key}' not found.")
        return {
            "success": True,
            "message": f"Pattern '{pattern_key}' rejected and retracted.",
            "pattern_key": pattern_key,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/history/{entity_type}/{entity_id:path}",
    summary="Retrieve complete version history for a knowledge entity",
    dependencies=[Depends(verify_api_key)],
)
async def get_entity_history(
    entity_type: str,
    entity_id: str,
    institute_id: str = Query(...),
    limit: int = Query(50, le=200),
):
    db = get_db()
    try:
        history = await governance_service.get_history(
            db=db,
            institute_id=institute_id,
            entity_type=entity_type,
            entity_id=entity_id,
            limit=limit,
        )
        return {"success": True, "entity_id": entity_id, "history": history}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/rollback",
    summary="Roll back a knowledge entity to a previous version",
    dependencies=[Depends(verify_api_key)],
)
async def rollback_entity(body: RollbackRequest = Body(...)):
    db = get_db()
    try:
        restored = await governance_service.rollback_to_version(
            db=db,
            institute_id=body.institute_id,
            entity_type=body.entity_type,
            entity_id=body.entity_id,
            target_version=body.target_version,
            actor_id=body.actor_id,
            comment=body.comment or "",
        )
        return {
            "success": True,
            "message": f"Entity '{body.entity_id}' rolled back to version {body.target_version}.",
            "restored_state": restored,
        }
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/activity",
    summary="Recent governance activity log",
    dependencies=[Depends(verify_api_key)],
)
async def get_recent_activity(
    institute_id: str = Query(...),
    limit: int = Query(50, le=200),
    entity_type: Optional[str] = Query(None),
    actor_id: Optional[str] = Query(None),
):
    db = get_db()
    try:
        activity = await governance_service.get_recent_activity(
            db=db,
            institute_id=institute_id,
            limit=limit,
            entity_type=entity_type,
            actor_id=actor_id,
        )
        return {"success": True, "count": len(activity), "activity": activity}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/stats",
    summary="Governance statistics for an institution",
    dependencies=[Depends(verify_api_key)],
)
async def get_governance_stats(
    institute_id: str = Query(...),
):
    db = get_db()
    try:
        stats = await governance_service.get_governance_stats(db, institute_id)
        return {"success": True, **stats}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
