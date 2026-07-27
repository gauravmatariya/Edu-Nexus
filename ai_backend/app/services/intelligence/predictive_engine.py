import uuid
import time
from typing import List, Dict, Any
from datetime import datetime, timezone

from app.db.connection import get_db
from app.schemas.intelligence_schemas import Prediction, InstitutionalContext
from app.services.intelligence.reasoning_engine import ReasoningEngine


class PredictiveEngine:
    """Generates proactive predictions based on historical and current data."""

    def __init__(self):
        self.reasoning = ReasoningEngine()

    async def analyze_deadline_risks(self, context: InstitutionalContext) -> List[Prediction]:
        db = get_db()
        predictions = []

        # Example: Find assigned modules for the user's institute that are in_progress
        cursor = db.assignedmodules.find(
            {
                "instituteId": context.institute_id,
                "status": "in_progress",
            }
        ).limit(20)

        in_progress_modules = []
        async for mod in cursor:
            # We would normally check deadlines here. 
            # For this MVP phase, we just mock a deadline risk if completion is low.
            in_progress_modules.append(mod)

        # Basic heuristic model
        for mod in in_progress_modules:
            form_data = mod.get("formData", {})
            total_fields = len(form_data)
            filled_fields = sum(1 for v in form_data.values() if v)
            completion_pct = (filled_fields / total_fields * 100) if total_fields > 0 else 0

            # If completion is very low, mark as a risk
            if completion_pct < 30:
                predictions.append(
                    Prediction(
                        prediction_id=str(uuid.uuid4()),
                        target="deadline_risk",
                        confidence=75.0,
                        forecast="high_risk_of_delay",
                        reasoning=f"Module completion is low ({completion_pct:.0f}%).",
                        evidence=[{"module_id": mod.get("moduleId")}],
                    )
                )

        return predictions
