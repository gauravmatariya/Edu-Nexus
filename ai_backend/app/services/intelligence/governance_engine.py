import uuid
import json
from datetime import datetime, timezone
from typing import Dict, Any, List

from app.db.connection import get_db
from app.schemas.intelligence_schemas import AuditEntry


class GovernanceEngine:
    """Enterprise governance and audit trail engine."""

    @staticmethod
    async def log_action(
        action: str,
        user_id: str,
        institute_id: str,
        resource_id: str = None,
        details: Dict[str, Any] = None,
        severity: str = "Info"
    ) -> bool:
        """Logs an AI-driven action to the audit trail."""
        db = get_db()
        
        # We need an AI model or a specific string for 'model_used'. 
        # Defaulting to openrouter or the proxy.
        # AuditEntry schema uses 'action_type' (not 'action') — match the field name
        # Only pass fields defined in the schema: audit_id, action_type, user_id, institute_id, details, confidence
        entry = AuditEntry(
            audit_id=str(uuid.uuid4()),
            action_type=action,
            user_id=user_id,
            institute_id=institute_id,
            details=details or {},
        )
        
        try:
            await db.ai_audit_logs.insert_one(entry.model_dump())
            return True
        except Exception:
            # We don't want audit logging to block main flow if DB fails temporarily
            return False

    @staticmethod
    async def log_verification(
        task_id: str,
        user_id: str,
        institute_id: str,
        status: str,
        evidence_count: int,
        details: Dict[str, Any] = None,
    ) -> bool:
        """Logs a verification or self-repair event."""
        full_details = details or {}
        full_details.update({
            "task_id": task_id,
            "evidence_count": evidence_count,
            "verification_status": status,
        })
        return await GovernanceEngine.log_action(
            action=f"VERIFICATION_{status.upper()}",
            user_id=user_id,
            institute_id=institute_id,
            details=full_details,
            severity="Info" if status == "COMPLETED" else "Warning"
        )

    @staticmethod
    async def get_audit_trail(institute_id: str, limit: int = 100) -> List[AuditEntry]:
        """Retrieves the recent audit trail for an institution."""
        db = get_db()
        cursor = db.ai_audit_logs.find({"institute_id": institute_id}).sort("timestamp", -1).limit(limit)
        
        entries = []
        async for doc in cursor:
            entries.append(AuditEntry(**doc))
            
        return entries
