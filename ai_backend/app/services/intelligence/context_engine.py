from typing import Dict, Any, Optional
from datetime import datetime, timezone

from app.db.connection import get_db
from app.schemas.intelligence_schemas import (
    InstitutionalContext,
    ModuleContext,
    AccreditationContext,
)


class InstitutionalContextEngine:
    """Assembles multi-dimensional institutional context for AI reasoning."""

    @classmethod
    async def build_context(
        cls,
        user_id: str,
        institute_id: str,
        role: str,
        department: Optional[str] = None,
        module_id: Optional[str] = None,
        form_id: Optional[str] = None,
        section_id: Optional[str] = None,
    ) -> InstitutionalContext:
        
        db = get_db()
        
        # 1. Fetch Module Context if active
        workspace_state = None
        if module_id:
            workspace_state = await cls.get_module_context(
                db, user_id, institute_id, module_id, form_id, section_id
            )

        # 2. Fetch Accreditation Context
        accreditation_state = await cls.get_accreditation_context(db, institute_id)

        # 3. Fetch Recent History (last 5 actions)
        recent_history = []
        try:
            # We assume an audit or activity collection exists; otherwise fallback to empty
            cursor = db.knowledgeaudits.find(
                {"userId": user_id, "instituteId": institute_id}
            ).sort("timestamp", -1).limit(5)
            async for doc in cursor:
                doc["_id"] = str(doc["_id"])
                if "recordId" in doc:
                    doc["recordId"] = str(doc["recordId"])
                recent_history.append(doc)
        except Exception:
            pass

        return InstitutionalContext(
            user_id=user_id,
            institute_id=institute_id,
            role=role,
            department=department,
            workspace_state=workspace_state,
            accreditation_state=accreditation_state,
            recent_history=recent_history,
        )

    @classmethod
    async def get_module_context(
        cls,
        db,
        user_id: str,
        institute_id: str,
        module_id: str,
        form_id: Optional[str] = None,
        section_id: Optional[str] = None,
    ) -> ModuleContext:
        """Fetches module schema, completion %, submission history, validation issues."""
        assigned = await db.assignedmodules.find_one(
            {"userId": user_id, "instituteId": institute_id, "moduleId": module_id}
        )

        status = "unknown"
        completion_pct = 0.0
        
        if assigned:
            status = assigned.get("status", "in_progress")
            form_data = assigned.get("formData", {})
            total_fields = len(form_data)
            filled_fields = sum(1 for v in form_data.values() if v)
            if total_fields > 0:
                completion_pct = round(filled_fields / total_fields * 100, 1)

        return ModuleContext(
            module_id=module_id,
            form_id=form_id,
            section_id=section_id,
            status=status,
            completion_percentage=completion_pct,
            validation_issues=[],  # Placeholder for future validation engine integration
        )

    @classmethod
    async def get_accreditation_context(cls, db, institute_id: str) -> AccreditationContext:
        """Evaluates institutional readiness against NAAC criteria."""
        # This could query an accreditation tracking collection.
        # For now, we return a mock/placeholder context.
        return AccreditationContext(
            active_cycle="2026-2027",
            target_framework="NAAC",
            readiness_score=65.5,
        )
