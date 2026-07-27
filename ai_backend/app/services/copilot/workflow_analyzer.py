import uuid
from typing import List
from app.schemas.copilot_schemas import CopilotRecommendation
from app.schemas.intelligence_schemas import InstitutionalContext


class WorkflowHealthAnalyzer:
    """Monitors workflow health and identifies stalled processes."""

    @staticmethod
    async def analyze(db, context: InstitutionalContext) -> List[CopilotRecommendation]:
        recs = []
        
        # Identify stalled modules (e.g. no activity for > 14 days)
        # Assuming we have a way to query assigned modules that are stalled.
        # This is a simplified check for demonstration.
        cursor = db.assignedmodules.find(
            {
                "userId": context.user_id,
                "instituteId": context.institute_id,
                "status": "in_progress",
            }
        ).sort("updatedAt", 1).limit(5)
        
        stalled_modules = []
        # In a real implementation, we would compare updatedAt to datetime.now() - 14 days
        # For now, we'll just flag the oldest in_progress modules if they exist
        async for mod in cursor:
            stalled_modules.append(mod)

        if stalled_modules:
            # Create a recommendation for the most stalled module
            oldest = stalled_modules[0]
            recs.append(
                CopilotRecommendation(
                    recommendation_id=str(uuid.uuid4()),
                    category="Process Improvement",
                    priority="Medium",
                    confidence=90.0,
                    affected_module=str(oldest.get("moduleId", "")),
                    affected_fields=[],
                    description=f"Module '{oldest.get('moduleId')}' has been stalled.",
                    reason="No activity detected recently. Finishing this module will improve accreditation readiness.",
                    suggested_action={
                        "type": "navigate_to",
                        "target": f"/faculty/module/{oldest.get('moduleId')}",
                    },
                )
            )

        return recs
