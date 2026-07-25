import time
import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field

logger = logging.getLogger("ai_backend.orchestrator.audit")


class StageAuditRecord(BaseModel):
    stage_name: str
    status: str
    duration_ms: float
    warnings: List[str] = []
    errors: List[str] = []
    metadata: Dict[str, Any] = {}


class OrchestratorAuditLog(BaseModel):
    audit_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    institute_id: str
    document_id: Optional[str] = None
    document_name: str
    start_time: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    end_time: Optional[datetime] = None
    total_duration_ms: float = 0.0
    status: str = "running"  # running, completed, failed, human_review_required
    stages: List[StageAuditRecord] = []
    llm_calls: int = 0
    final_confidence_score: float = 0.0
    errors: List[str] = []


class AuditManager:
    """
    Manages Performance Monitoring and Audit Logging.
    """

    def __init__(self, db: AsyncIOMotorDatabase):
        self.db = db

    async def initialize_log(
        self, user_id: str, institute_id: str, doc_name: str
    ) -> OrchestratorAuditLog:
        audit = OrchestratorAuditLog(
            user_id=user_id, institute_id=institute_id, document_name=doc_name
        )
        await self.db.orchestrator_audits.insert_one(audit.model_dump())
        logger.info(f"Initialized Orchestrator Audit: {audit.audit_id}")
        return audit

    async def log_stage(self, audit: OrchestratorAuditLog, stage: StageAuditRecord):
        audit.stages.append(stage)
        await self.db.orchestrator_audits.update_one(
            {"audit_id": audit.audit_id}, {"$push": {"stages": stage.model_dump()}}
        )
        logger.info(
            f"Audit [{audit.audit_id}] Stage '{stage.stage_name}' completed in {stage.duration_ms:.2f}ms. Status: {stage.status}"
        )

    async def finalize_log(
        self,
        audit: OrchestratorAuditLog,
        status: str,
        confidence: float = 0.0,
        errors: List[str] = None,
    ):
        audit.end_time = datetime.now(timezone.utc)
        audit.total_duration_ms = (
            audit.end_time - audit.start_time
        ).total_seconds() * 1000
        audit.status = status
        audit.final_confidence_score = confidence
        if errors:
            audit.errors.extend(errors)

        await self.db.orchestrator_audits.update_one(
            {"audit_id": audit.audit_id},
            {
                "$set": {
                    "end_time": audit.end_time,
                    "total_duration_ms": audit.total_duration_ms,
                    "status": audit.status,
                    "final_confidence_score": audit.final_confidence_score,
                    "errors": audit.errors,
                }
            },
        )
        logger.info(
            f"Finalized Audit [{audit.audit_id}] Status: {status} | Duration: {audit.total_duration_ms:.2f}ms"
        )
