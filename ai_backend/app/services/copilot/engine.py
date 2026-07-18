import time
import uuid
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone
from rapidfuzz import fuzz

from app.database.mongodb import get_db
from app.core.logger import logger
from app.schemas.copilot_schemas import (
    CopilotContext, CopilotRecommendation, CopilotResponse
)

class PriorityEngine:
    @staticmethod
    def classify(category: str, confidence: float) -> str:
        if category in ["Duplicate Records", "Missing Information"] and confidence > 90:
            return "High"
        elif category in ["Incorrect Formatting", "Consistency"]:
            return "Medium"
        return "Informational"

class CompletenessAnalyzer:
    @staticmethod
    async def analyze(db, context: CopilotContext) -> List[CopilotRecommendation]:
        recs = []
        if not context.module_id:
            return recs
            
        # Check assigned module
        assigned = await db.assignedmodules.find_one({
            "userId": context.user_id,
            "instituteId": context.institute_id,
            "moduleId": context.module_id,
            "status": {"$ne": "submitted"}
        })
        
        if assigned:
            form_data = assigned.get("formData", {})
            missing = [k for k, v in form_data.items() if not v]
            if missing:
                recs.append(CopilotRecommendation(
                    recommendation_id=str(uuid.uuid4()),
                    category="Missing Information",
                    priority="High",
                    confidence=95.0,
                    affected_module=context.module_id,
                    affected_fields=missing[:5], # up to 5 fields
                    description=f"You have {len(missing)} missing fields in the current module.",
                    reason="Incomplete forms cannot be submitted for final approval.",
                    suggested_action={"type": "autofill_prompt", "target_fields": missing[:5]}
                ))
        return recs

class DuplicateAnalyzer:
    @staticmethod
    async def analyze(db, context: CopilotContext) -> List[CopilotRecommendation]:
        recs = []
        # Find active records that might have duplicates
        cursor = db.knowledgerecords.find({
            "userId": context.user_id,
            "instituteId": context.institute_id,
            "status": "active"
        }).limit(50)
        
        records = await cursor.to_list(length=50)
        seen_values = {}
        duplicates = []
        
        for r in records:
            val = str(r.get("value", "")).lower().strip()
            key = r.get("standardKey", "")
            if not val or not key:
                continue
                
            seen_key = f"{key}:{val}"
            if seen_key in seen_values:
                duplicates.append((seen_values[seen_key], r))
            else:
                seen_values[seen_key] = r
                
        if duplicates:
            # Generate recommendation for the first duplicate found
            primary, duplicate = duplicates[0]
            recs.append(CopilotRecommendation(
                recommendation_id=str(uuid.uuid4()),
                category="Duplicate Records",
                priority="Medium",
                confidence=90.0,
                affected_fields=[primary.get("standardKey")],
                description="Potential duplicate knowledge records found.",
                reason=f"Found multiple active records for '{primary.get('value')}' under '{primary.get('standardKey')}'.",
                suggested_action={
                    "type": "merge_records",
                    "record_ids": [str(primary["_id"]), str(duplicate["_id"])]
                }
            ))
            
        return recs

class ConsistencyAnalyzer:
    @staticmethod
    async def analyze(db, context: CopilotContext) -> List[CopilotRecommendation]:
        recs = []
        # Placeholder for complex consistency logic
        return recs

class CopilotEngine:
    @classmethod
    async def analyze(cls, context: CopilotContext) -> CopilotResponse:
        start_time = time.time()
        db = get_db()
        
        recommendations = []
        warnings = []
        
        try:
            completeness_recs = await CompletenessAnalyzer.analyze(db, context)
            recommendations.extend(completeness_recs)
            
            duplicate_recs = await DuplicateAnalyzer.analyze(db, context)
            recommendations.extend(duplicate_recs)
            
            consistency_recs = await ConsistencyAnalyzer.analyze(db, context)
            recommendations.extend(consistency_recs)
            
            # Apply dynamic priority
            for r in recommendations:
                r.priority = PriorityEngine.classify(r.category, r.confidence)
                
            # Sort by priority (Critical > High > Medium > Low > Informational)
            priority_map = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3, "Informational": 4}
            recommendations.sort(key=lambda x: priority_map.get(x.priority, 5))
            
        except Exception as e:
            logger.error(f"Copilot analysis failed: {str(e)}")
            warnings.append("Partial analysis completed due to internal errors.")
            
        processing_time = int((time.time() - start_time) * 1000)
        
        stats = {
            "total_recommendations": len(recommendations),
            "critical": sum(1 for r in recommendations if r.priority == "Critical"),
            "high": sum(1 for r in recommendations if r.priority == "High")
        }
        
        return CopilotResponse(
            success=True,
            recommendations=recommendations,
            stats=stats,
            warnings=warnings,
            processing_time_ms=processing_time
        )
