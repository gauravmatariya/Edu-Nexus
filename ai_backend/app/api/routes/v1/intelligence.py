"""
AI Backend v1 routes — Semantic Search + Accreditation Readiness
"""

import time
from fastapi import APIRouter, Depends, Body, HTTPException, Query
from pydantic import BaseModel
from typing import Optional, List, Dict, Any

from app.core.security import verify_api_key
from app.services.intelligence.semantic_search_service import SemanticSearchService
from app.services.intelligence.accreditation_engine import AccreditationEngine
from app.services.intelligence.notification_intelligence import NotificationIntelligence

router = APIRouter()


# ── Semantic Search ────────────────────────────────────────────────────────────

class SearchRequest(BaseModel):
    query: str
    institute_id: str
    role: str = "admin"
    limit: int = 10
    filters: Optional[Dict[str, Any]] = None


@router.post("/search", dependencies=[Depends(verify_api_key)])
async def semantic_search(request: SearchRequest = Body(...)):
    start_time = time.time()
    try:
        results = await SemanticSearchService.search(
            query=request.query,
            institute_id=request.institute_id,
            role=request.role,
            limit=min(request.limit, 20),
            filters=request.filters,
        )
        return {
            **results,
            "processing_time_ms": int((time.time() - start_time) * 1000),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Accreditation Readiness ────────────────────────────────────────────────────

@router.get("/accreditation/{institute_id}", dependencies=[Depends(verify_api_key)])
async def get_accreditation_readiness(
    institute_id: str,
    frameworks: Optional[str] = Query(default="NAAC,NIRF,NBA"),
):
    start_time = time.time()
    try:
        fw_list = [f.strip().upper() for f in (frameworks or "NAAC").split(",")]
        report  = await AccreditationEngine.compute_readiness(institute_id, fw_list)
        return {
            "success": True,
            "report":  report,
            "processing_time_ms": int((time.time() - start_time) * 1000),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Intelligence Cycle (trigger full anomaly + prediction + notification run) ──

class IntelligenceCycleRequest(BaseModel):
    institute_id: str
    user_id: Optional[str] = None
    role: Optional[str] = "admin"
    department: Optional[str] = None


@router.post("/cycle", dependencies=[Depends(verify_api_key)])
async def run_intelligence_cycle(request: IntelligenceCycleRequest = Body(...)):
    start_time = time.time()
    try:
        # Build minimal context for prediction engine
        context = None
        try:
            from app.services.intelligence.context_engine import InstitutionalContextEngine
            context = await InstitutionalContextEngine.build_context(
                user_id=request.user_id or "system",
                institute_id=request.institute_id,
                role=request.role,
                department=request.department,
            )
        except Exception:
            pass

        result = await NotificationIntelligence.run_intelligence_cycle(
            institute_id=request.institute_id,
            context=context,
        )
        return {
            **result,
            "processing_time_ms": int((time.time() - start_time) * 1000),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
