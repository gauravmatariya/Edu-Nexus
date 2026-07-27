import time
from fastapi import APIRouter, Depends, HTTPException
from app.core.security import verify_api_key
from app.services.intelligence.governance_engine import GovernanceEngine

router = APIRouter()

@router.get("/{institute_id}", dependencies=[Depends(verify_api_key)])
async def get_audit_trail(institute_id: str, limit: int = 100):
    start_time = time.time()
    try:
        entries = await GovernanceEngine.get_audit_trail(institute_id, limit)
        return {
            "success": True,
            "entries": entries,
            "stats": {"count": len(entries)},
            "processing_time_ms": int((time.time() - start_time) * 1000)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
