"""
app/api/routes/v1/verification.py — Step 10: Verification API Routes

Exposes manual verification triggers, checkpoint history, and audit trail.
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Dict, Any, List

from app.services.verification.checkpoint_manager import checkpoint_manager, TaskCheckpoint
from app.services.intelligence.governance_engine import GovernanceEngine

router = APIRouter(prefix="/verification", tags=["verification"])


@router.get("/checkpoints/{task_id}")
async def get_task_checkpoints(
    task_id: str,
) -> Dict[str, Any]:
    """Retrieve the step-by-step checkpoints for a specific task."""
    try:
        checkpoints = await checkpoint_manager.get_checkpoints(task_id)
        final_status = checkpoint_manager.get_task_final_status(checkpoints)
        
        return {
            "task_id": task_id,
            "final_status": final_status.value,
            "total_steps": len(checkpoints),
            "checkpoints": [c.model_dump() for c in checkpoints],
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch checkpoints: {e}")


@router.get("/audit/{institute_id}")
async def get_verification_audit_trail(
    institute_id: str,
    limit: int = Query(50, ge=1, le=500),
) -> Dict[str, Any]:
    """Retrieve the recent governance and verification audit trail for an institution."""
    try:
        entries = await GovernanceEngine.get_audit_trail(institute_id, limit=limit)
        return {
            "institute_id": institute_id,
            "count": len(entries),
            "audit_trail": [entry.model_dump() for entry in entries],
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch audit trail: {e}")
