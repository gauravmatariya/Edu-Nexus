import time
from fastapi import APIRouter, Depends, Body, HTTPException, status
from pydantic import BaseModel
from app.core.security import verify_api_key
from app.schemas.intelligence_schemas import AnomalyResponse
from app.services.intelligence.anomaly_engine import AnomalyEngine

router = APIRouter()

class ResolveRequest(BaseModel):
    notes: str = ""

@router.get("/scan/{institute_id}", response_model=AnomalyResponse, dependencies=[Depends(verify_api_key)])
async def scan_anomalies(institute_id: str):
    start_time = time.time()
    try:
        anomalies = await AnomalyEngine.scan_for_anomalies(institute_id)
        return {
            "success": True,
            "anomalies": anomalies,
            "stats": {"detected": len(anomalies)},
            "processing_time_ms": int((time.time() - start_time) * 1000)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/active/{institute_id}", response_model=AnomalyResponse, dependencies=[Depends(verify_api_key)])
async def get_active_anomalies(institute_id: str):
    start_time = time.time()
    try:
        anomalies = await AnomalyEngine.get_active_anomalies(institute_id)
        return {
            "success": True,
            "anomalies": anomalies,
            "stats": {"active": len(anomalies)},
            "processing_time_ms": int((time.time() - start_time) * 1000)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.put("/{anomaly_id}/resolve", dependencies=[Depends(verify_api_key)])
async def resolve_anomaly(anomaly_id: str, request: ResolveRequest = Body(...)):
    try:
        success = await AnomalyEngine.resolve_anomaly(anomaly_id, request.notes)
        return {"success": success}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
