import time
import uuid
import numpy as np
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone
from rapidfuzz import fuzz

from app.db.connection import get_db
from app.core.logger import logger
from app.schemas.copilot_schemas import (
    CopilotContext,
    CopilotRecommendation,
    CopilotResponse,
)


class PriorityEngine:
    """Numpy-enhanced priority classification using confidence thresholds."""

    # Category weight matrix for priority scoring
    CATEGORY_WEIGHTS = {
        "Duplicate Records": 0.9,
        "Missing Information": 0.85,
        "Incorrect Formatting": 0.6,
        "Consistency": 0.5,
        "Data Quality": 0.7,
    }

    @classmethod
    def classify(cls, category: str, confidence: float) -> str:
        weight = cls.CATEGORY_WEIGHTS.get(category, 0.5)
        score = confidence * weight

        if score > 85:
            return "Critical"
        elif score > 70:
            return "High"
        elif score > 50:
            return "Medium"
        elif score > 30:
            return "Low"
        return "Informational"

    @staticmethod
    def batch_classify(
        recommendations: List[CopilotRecommendation],
    ) -> List[CopilotRecommendation]:
        """Use numpy for efficient batch priority classification."""
        if not recommendations:
            return recommendations

        confidences = np.array([r.confidence for r in recommendations])
        weights = np.array(
            [
                PriorityEngine.CATEGORY_WEIGHTS.get(r.category, 0.5)
                for r in recommendations
            ]
        )

        scores = confidences * weights

        # Vectorized classification
        for i, score in enumerate(scores):
            if score > 85:
                recommendations[i].priority = "Critical"
            elif score > 70:
                recommendations[i].priority = "High"
            elif score > 50:
                recommendations[i].priority = "Medium"
            elif score > 30:
                recommendations[i].priority = "Low"
            else:
                recommendations[i].priority = "Informational"

        return recommendations


class CompletenessAnalyzer:
    @staticmethod
    async def analyze(db, context: CopilotContext) -> List[CopilotRecommendation]:
        recs = []
        if not context.module_id:
            return recs

        # Check assigned module
        assigned = await db.assignedmodules.find_one(
            {
                "userId": context.user_id,
                "instituteId": context.institute_id,
                "moduleId": context.module_id,
                "status": {"$ne": "submitted"},
            }
        )

        if assigned:
            form_data = assigned.get("formData", {})
            missing = [k for k, v in form_data.items() if not v]
            total_fields = len(form_data)
            filled_fields = total_fields - len(missing)

            if missing:
                completion_pct = (
                    (filled_fields / total_fields * 100) if total_fields > 0 else 0
                )
                recs.append(
                    CopilotRecommendation(
                        recommendation_id=str(uuid.uuid4()),
                        category="Missing Information",
                        priority="High",
                        confidence=95.0,
                        affected_module=context.module_id,
                        affected_fields=missing[:5],  # up to 5 fields
                        description=f"You have {len(missing)} missing fields ({completion_pct:.0f}% complete).",
                        reason="Incomplete forms cannot be submitted for final approval.",
                        suggested_action={
                            "type": "autofill_prompt",
                            "target_fields": missing[:5],
                        },
                    )
                )
        return recs


class DuplicateAnalyzer:
    """Enhanced duplicate detection using numpy for batch similarity scoring."""

    @staticmethod
    async def analyze(db, context: CopilotContext) -> List[CopilotRecommendation]:
        recs = []
        # Find active records that might have duplicates
        cursor = db.knowledgerecords.find(
            {
                "userId": context.user_id,
                "instituteId": context.institute_id,
                "status": "active",
            }
        ).limit(100)

        records = await cursor.to_list(length=100)

        if len(records) < 2:
            return recs

        # Group by standardKey for efficient comparison
        key_groups: Dict[str, List] = {}
        for r in records:
            key = r.get("standardKey", "")
            if key:
                key_groups.setdefault(key, []).append(r)

        duplicates = []
        for key, group in key_groups.items():
            if len(group) < 2:
                continue

            # Extract values and compute pairwise similarity using numpy
            values = [str(r.get("value", "")).strip().lower() for r in group]

            try:
                import numpy as np

                n = len(values)
                # Build similarity matrix using fuzzy matching scores
                sim_matrix = np.zeros((n, n))
                for i in range(n):
                    for j in range(i + 1, n):
                        score = fuzz.ratio(values[i], values[j])
                        sim_matrix[i][j] = score
                        sim_matrix[j][i] = score

                # Find pairs above similarity threshold (85%)
                for i in range(n):
                    for j in range(i + 1, n):
                        if sim_matrix[i][j] >= 85:
                            duplicates.append(
                                (group[i], group[j], float(sim_matrix[i][j]))
                            )
            except ImportError:
                # Fallback: exact string comparison
                seen_values: Dict[str, Any] = {}
                for r in group:
                    val = str(r.get("value", "")).strip().lower()
                    if val in seen_values:
                        duplicates.append((seen_values[val], r, 100.0))
                    else:
                        seen_values[val] = r

        if duplicates:
            # Generate recommendation for the highest-similarity duplicate found
            duplicates.sort(key=lambda x: x[2], reverse=True)
            primary, duplicate, similarity = duplicates[0]
            recs.append(
                CopilotRecommendation(
                    recommendation_id=str(uuid.uuid4()),
                    category="Duplicate Records",
                    priority="Medium",
                    confidence=similarity,
                    affected_fields=[primary.get("standardKey")],
                    description=f"Potential duplicate knowledge records found ({similarity:.0f}% match).",
                    reason=f"Found '{primary.get('value')}' and '{duplicate.get('value')}' under '{primary.get('standardKey')}'.",
                    suggested_action={
                        "type": "merge_records",
                        "record_ids": [str(primary["_id"]), str(duplicate["_id"])],
                    },
                )
            )

        return recs


class DataQualityAnalyzer:
    """New analyzer: check data quality patterns using numpy statistics."""

    @staticmethod
    async def analyze(db, context: CopilotContext) -> List[CopilotRecommendation]:
        recs = []

        # Check for unusually short field values
        cursor = db.knowledgerecords.find(
            {
                "userId": context.user_id,
                "instituteId": context.institute_id,
                "status": "active",
            }
        ).limit(200)

        records = await cursor.to_list(length=200)

        if len(records) < 5:
            return recs

        # Analyze value lengths using numpy
        lengths = np.array(
            [len(str(r.get("value", ""))) for r in records], dtype=np.float64
        )

        if len(lengths) > 0 and np.std(lengths) > 0:
            mean_len = np.mean(lengths)
            std_len = np.std(lengths)

            # Flag records with suspiciously short values (< mean - 2*std)
            threshold = max(2, mean_len - 2 * std_len)
            short_records = [
                r for r, l in zip(records, lengths) if l < threshold and l > 0
            ]

            if short_records and len(short_records) >= 3:
                recs.append(
                    CopilotRecommendation(
                        recommendation_id=str(uuid.uuid4()),
                        category="Data Quality",
                        priority="Low",
                        confidence=75.0,
                        affected_fields=[
                            r.get("standardKey") for r in short_records[:3]
                        ],
                        description=f"{len(short_records)} fields have unusually short values that may be incomplete.",
                        reason=f"Average field length is {mean_len:.0f} chars, but these are under {threshold:.0f} chars.",
                        suggested_action={
                            "type": "review_fields",
                            "record_ids": [str(r["_id"]) for r in short_records[:5]],
                        },
                    )
                )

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

        # Build Institutional Context
        from app.services.intelligence.context_engine import InstitutionalContextEngine
        
        # Attempt to get user role
        user_doc = await db.users.find_one({"userId": context.user_id})
        role = user_doc.get("role", "unknown") if user_doc else "unknown"

        institutional_context = await InstitutionalContextEngine.build_context(
            user_id=context.user_id,
            institute_id=context.institute_id,
            role=role,
            department=context.department,
            module_id=context.module_id,
            form_id=context.form_id,
            section_id=context.section_id,
        )

        recommendations = []
        warnings = []

        try:
            completeness_recs = await CompletenessAnalyzer.analyze(db, context)
            recommendations.extend(completeness_recs)

            duplicate_recs = await DuplicateAnalyzer.analyze(db, context)
            recommendations.extend(duplicate_recs)

            quality_recs = await DataQualityAnalyzer.analyze(db, context)
            recommendations.extend(quality_recs)

            consistency_recs = await ConsistencyAnalyzer.analyze(db, context)
            recommendations.extend(consistency_recs)
            
            from app.services.copilot.accreditation_analyzer import AccreditationGapAnalyzer
            from app.services.copilot.workflow_analyzer import WorkflowHealthAnalyzer
            
            accreditation_recs = await AccreditationGapAnalyzer.analyze(db, institutional_context)
            recommendations.extend(accreditation_recs)
            
            workflow_recs = await WorkflowHealthAnalyzer.analyze(db, institutional_context)
            recommendations.extend(workflow_recs)

            # Batch priority classification using numpy
            recommendations = PriorityEngine.batch_classify(recommendations)

            # Sort by priority (Critical > High > Medium > Low > Informational)
            priority_map = {
                "Critical": 0,
                "High": 1,
                "Medium": 2,
                "Low": 3,
                "Informational": 4,
            }
            recommendations.sort(key=lambda x: priority_map.get(x.priority, 5))

        except Exception as e:
            logger.error(f"Copilot analysis failed: {str(e)}")
            warnings.append("Partial analysis completed due to internal errors.")

        processing_time = int((time.time() - start_time) * 1000)

        stats = {
            "total_recommendations": len(recommendations),
            "critical": sum(1 for r in recommendations if r.priority == "Critical"),
            "high": sum(1 for r in recommendations if r.priority == "High"),
        }

        return CopilotResponse(
            success=True,
            recommendations=recommendations,
            stats=stats,
            warnings=warnings,
            processing_time_ms=processing_time,
        )
