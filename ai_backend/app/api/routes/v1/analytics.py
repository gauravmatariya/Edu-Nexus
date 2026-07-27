"""
analytics.py — FastAPI routes for AI-powered institutional analytics.

POST /api/v1/analytics/insights     — Generate executive AI insights
POST /api/v1/analytics/forecast     — 3-month performance forecast
POST /api/v1/analytics/accreditation-narrative — Accreditation gap narrative
GET  /api/v1/analytics/health/{institute_id}   — Institutional health score
"""

import time
from fastapi import APIRouter, Depends, Body, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any, Optional

from app.core.security import verify_api_key
from app.services.intelligence.analytics_engine import AnalyticsEngine

router = APIRouter()
engine = AnalyticsEngine()


class InsightsRequest(BaseModel):
    institute_id: str
    metrics: Dict[str, Any] = {}
    accreditation: Dict[str, Any] = {}
    risk_flags: List[Dict[str, Any]] = []
    dept_breakdown: List[Dict[str, Any]] = []


class ForecastRequest(BaseModel):
    institute_id: str
    trend_data: List[Dict[str, Any]] = []
    current_metrics: Dict[str, Any] = {}


class AccreditationNarrativeRequest(BaseModel):
    framework: str
    readiness_data: Dict[str, Any] = {}


@router.post("/insights", dependencies=[Depends(verify_api_key)])
async def generate_insights(request: InsightsRequest = Body(...)):
    start = time.time()
    try:
        result = await engine.generate_executive_insights(
            institute_id=request.institute_id,
            metrics=request.metrics,
            accreditation=request.accreditation,
            risk_flags=request.risk_flags,
            dept_breakdown=request.dept_breakdown,
        )
        return {
            "success": True,
            "data": result,
            "processing_time_ms": int((time.time() - start) * 1000)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/forecast", dependencies=[Depends(verify_api_key)])
async def generate_forecast(request: ForecastRequest = Body(...)):
    start = time.time()
    try:
        result = await engine.generate_forecast(
            institute_id=request.institute_id,
            trend_data=request.trend_data,
            current_metrics=request.current_metrics,
        )
        return {
            "success": True,
            "data": result,
            "processing_time_ms": int((time.time() - start) * 1000)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/accreditation-narrative", dependencies=[Depends(verify_api_key)])
async def generate_accreditation_narrative(request: AccreditationNarrativeRequest = Body(...)):
    start = time.time()
    try:
        narrative = await engine.generate_accreditation_narrative(
            framework=request.framework,
            readiness_data=request.readiness_data,
        )
        return {
            "success": True,
            "narrative": narrative,
            "processing_time_ms": int((time.time() - start) * 1000)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
