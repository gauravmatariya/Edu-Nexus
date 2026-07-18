from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
import datetime

# Stub components to return static placeholder data identical to Node.js
class VersionManager:
    def snapshot(self):
        return {"infrastructure": "1.0.0", "phase": "phase-1-step-3", "api": "v1"}

class LifecycleManager:
    def status(self):
        return {"state": "IDLE"}

class FeatureDiscovery:
    def summary(self):
        return {"capabilities": [{"id": "chat", "enabled": False, "phase": "phase-2"}]}

class Diagnostics:
    def snapshot(self):
        return {
            "capturedAt": datetime.datetime.now().isoformat(),
            "version": version_manager.snapshot(),
            "lifecycle": lifecycle_manager.status(),
            "config": {"enabled": False},
            "capabilities": feature_discovery.summary(),
            "dependencies": {},
            "metrics": {"counters": {"requestsTotal": 0}}
        }
    
    async def healthSnapshot(self):
        return {
            "capturedAt": datetime.datetime.now().isoformat(),
            "status": "HEALTHY",
            "components": []
        }

version_manager = VersionManager()
lifecycle_manager = LifecycleManager()
feature_discovery = FeatureDiscovery()
diagnostics = Diagnostics()

router = APIRouter(prefix="/copilot", tags=["copilot"])

@router.get("/health")
async def health_check():
    return {
        "status": "HEALTHY",
        "module": "ai-naac-copilot",
        "lifecycle": lifecycle_manager.status()["state"],
        "components": [],
        "checkedAt": datetime.datetime.now().isoformat()
    }

@router.get("/version")
async def get_version():
    return {
        "success": True,
        "version": version_manager.snapshot()
    }

@router.get("/capabilities")
async def get_capabilities():
    return {
        "success": True,
        "capabilities": feature_discovery.summary()
    }

@router.get("/diagnostics")
async def get_diagnostics():
    try:
        snap = diagnostics.snapshot()
        health = await diagnostics.healthSnapshot()
        return {"success": True, "diagnostics": snap, "health": health}
    except Exception as str_err:
        raise HTTPException(status_code=500, detail="Diagnostics collection failed")
