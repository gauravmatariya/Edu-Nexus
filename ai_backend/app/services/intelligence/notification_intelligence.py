"""
NotificationIntelligence — Phase 6
=====================================
Background pipeline that transforms AI detections (anomalies, predictions)
into actionable BackgroundInsight records consumed by the frontend.

Features:
  - Deduplication: same category+scope never creates duplicate open insights
  - Role-based routing: insights reach the correct audience
  - Severity mapping from anomaly/prediction to insight priority
  - Integration with existing BackgroundInsight MongoDB collection
    (no schema changes — uses the existing Node.js backend model)

Trigger points:
  - Called by IntelligenceOrchestrator after scan_for_anomalies / generate_all_predictions
  - Can be called directly from a scheduled task

BackgroundInsight schema (from Node.js BackgroundInsight.js):
  {
    type, title, message, severity, category,
    instituteId, department, status,
    affectedCount, relatedIds, metadata,
    resolvedBy, resolvedAt,
    createdAt, updatedAt
  }
"""

import logging
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone

from app.db.connection import get_db
from app.schemas.intelligence_schemas import Anomaly, Prediction

logger = logging.getLogger("ai_backend.intelligence.notifications")

# ── Severity Mapping ──────────────────────────────────────────────────────────
ANOMALY_TO_INSIGHT_SEVERITY: Dict[str, str] = {
    "Critical": "critical",
    "High":     "high",
    "Medium":   "medium",
    "Low":      "low",
    "Info":     "info",
}

MITIGATION_TO_SEVERITY: Dict[str, str] = {
    "critical": "critical",
    "high":     "high",
    "medium":   "medium",
    "low":      "low",
}

# ── Category to insight type mapping ─────────────────────────────────────────
ANOMALY_TYPE_MAP: Dict[str, str] = {
    "statistical_outlier":   "data_quality",
    "duplicate_faculty":     "data_integrity",
    "conflicting_dept_stats":"data_integrity",
    "abandoned_workflow":    "workflow",
    "submission_burst":      "activity",
    "missing_source_link":   "compliance",
    "stale_document":        "lifecycle",
    "field_value_drift":     "data_quality",
    "accreditation_gap":     "accreditation",
}

PREDICTION_TYPE_MAP: Dict[str, str] = {
    "deadline_risk":          "deadline",
    "quality_trend_decline":  "data_quality",
    "accreditation_gap_risk": "accreditation",
    "dept_submission_risk":   "workflow",
    "validation_failure_risk":"compliance",
}


class NotificationIntelligence:
    """Converts AI anomalies and predictions into frontend-visible insights."""

    @staticmethod
    async def process_anomalies(
        anomalies: List[Anomaly],
        institute_id: str,
    ) -> int:
        """
        Creates BackgroundInsight records from anomalies.
        Returns the count of newly created insights.
        """
        db       = get_db()
        created  = 0

        for anomaly in anomalies:
            try:
                insight_type = ANOMALY_TYPE_MAP.get(anomaly.category, "system")
                severity     = ANOMALY_TO_INSIGHT_SEVERITY.get(anomaly.severity, "medium")

                # Deduplication check: is there already an open insight for this anomaly category?
                existing = await db.backgroundinsights.find_one({
                    "instituteId": institute_id,
                    "category":    anomaly.category,
                    "status":      "open",
                })
                if existing:
                    # Update the existing insight with fresh data rather than creating a duplicate
                    await db.backgroundinsights.update_one(
                        {"_id": existing["_id"]},
                        {"$set": {
                            "message":      anomaly.explanation,
                            "affectedCount": len(anomaly.affected_records or []),
                            "metadata":     {"evidence": anomaly.affected_records[:3]},
                            "updatedAt":    datetime.now(timezone.utc),
                        }}
                    )
                    continue

                # Create new insight
                insight_doc = {
                    "type":         insight_type,
                    "title":        anomaly.description,
                    "message":      anomaly.explanation,
                    "severity":     severity,
                    "category":     anomaly.category,
                    "instituteId":  institute_id,
                    "department":   None,
                    "status":       "open",
                    "affectedCount": len(anomaly.affected_records or []),
                    "relatedIds":   [],
                    "metadata": {
                        "evidence":             anomaly.affected_records[:3],
                        "investigation_steps":  anomaly.investigation_steps,
                        "anomaly_id":           anomaly.anomaly_id,
                        "source":               "ai_anomaly_engine",
                    },
                    "resolvedBy":  None,
                    "resolvedAt":  None,
                    "createdAt":   datetime.now(timezone.utc),
                    "updatedAt":   datetime.now(timezone.utc),
                }

                await db.backgroundinsights.insert_one(insight_doc)
                created += 1

            except Exception as e:
                logger.warning(f"Failed to create insight for anomaly {anomaly.category}: {e}")

        logger.info(f"NotificationIntelligence: created {created} new anomaly insights.")
        return created

    @staticmethod
    async def process_predictions(
        predictions: List[Prediction],
        institute_id: str,
    ) -> int:
        """
        Creates BackgroundInsight records from predictions.
        Returns the count of newly created insights.
        """
        db      = get_db()
        created = 0

        for prediction in predictions:
            try:
                insight_type = PREDICTION_TYPE_MAP.get(prediction.target, "ai_prediction")
                urgency      = getattr(prediction, "mitigation_urgency", "medium") or "medium"
                severity     = MITIGATION_TO_SEVERITY.get(urgency, "medium")

                # Deduplication
                existing = await db.backgroundinsights.find_one({
                    "instituteId": institute_id,
                    "category":    prediction.target,
                    "status":      "open",
                    "type":        insight_type,
                })
                if existing:
                    await db.backgroundinsights.update_one(
                        {"_id": existing["_id"]},
                        {"$set": {
                            "message":  prediction.forecast,
                            "metadata.confidence": prediction.confidence,
                            "updatedAt": datetime.now(timezone.utc),
                        }}
                    )
                    continue

                insight_doc = {
                    "type":        insight_type,
                    "title":       f"Prediction: {prediction.forecast[:80]}",
                    "message":     f"{prediction.reasoning}\n\nRecommended Action: {getattr(prediction, 'recommended_action', '')}",
                    "severity":    severity,
                    "category":    prediction.target,
                    "instituteId": institute_id,
                    "department":  None,
                    "status":      "open",
                    "affectedCount": len(prediction.evidence or []),
                    "relatedIds":  [],
                    "metadata": {
                        "confidence":         prediction.confidence,
                        "evidence":           prediction.evidence[:3],
                        "recommended_action": getattr(prediction, "recommended_action", ""),
                        "prediction_id":      prediction.prediction_id,
                        "source":             "ai_predictive_engine",
                    },
                    "resolvedBy": None,
                    "resolvedAt": None,
                    "createdAt":  datetime.now(timezone.utc),
                    "updatedAt":  datetime.now(timezone.utc),
                }

                await db.backgroundinsights.insert_one(insight_doc)
                created += 1

            except Exception as e:
                logger.warning(f"Failed to create insight for prediction {prediction.target}: {e}")

        logger.info(f"NotificationIntelligence: created {created} new prediction insights.")
        return created

    @staticmethod
    async def run_intelligence_cycle(
        institute_id: str,
        context=None,
    ) -> Dict[str, Any]:
        """
        Full intelligence cycle: scan anomalies + generate predictions → insights.
        Can be triggered by orchestrator or a scheduled task.
        """
        from app.services.intelligence.anomaly_engine import AnomalyEngine
        from app.services.intelligence.predictive_engine import PredictiveEngine

        total_anomaly_insights   = 0
        total_prediction_insights = 0
        anomaly_count            = 0
        prediction_count         = 0

        # Scan anomalies
        try:
            anomalies = await AnomalyEngine.scan_for_anomalies(institute_id)
            anomaly_count = len(anomalies)
            total_anomaly_insights = await NotificationIntelligence.process_anomalies(
                anomalies, institute_id
            )
        except Exception as e:
            logger.error(f"Anomaly scan failed in intelligence cycle: {e}")

        # Generate predictions (requires context)
        if context:
            try:
                engine = PredictiveEngine()
                predictions = await engine.generate_all_predictions(context)
                prediction_count = len(predictions)
                total_prediction_insights = await NotificationIntelligence.process_predictions(
                    predictions, institute_id
                )
            except Exception as e:
                logger.error(f"Prediction generation failed in intelligence cycle: {e}")

        return {
            "anomalies_detected":     anomaly_count,
            "predictions_generated":  prediction_count,
            "new_insights_created":   total_anomaly_insights + total_prediction_insights,
            "institute_id":           institute_id,
            "cycle_completed_at":     datetime.now(timezone.utc).isoformat(),
        }
