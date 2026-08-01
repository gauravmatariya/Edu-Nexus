"""
QualityMonitor — MongoDB-Backed Continuous AI Metrics
======================================================
Phase 5: Replaces the in-memory metrics store with full MongoDB
persistence, trend analysis, and regression detection.

Collection: inst_quality_metrics

Metric Types:
  parsing_accuracy | module_generation_accuracy | field_classification_accuracy |
  semantic_consistency | duplicate_precision | recommendation_acceptance |
  admin_corrections | processing_time_ms | confidence_calibration | regression_flag

Also integrates with Prometheus counters/histograms already defined in
app.api.middleware.metrics.
"""

import logging
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List, Optional

logger = logging.getLogger("ai_backend.knowledge.quality")

VALID_METRIC_TYPES = {
    "parsing_accuracy",
    "module_generation_accuracy",
    "field_classification_accuracy",
    "semantic_consistency",
    "duplicate_precision",
    "recommendation_acceptance",
    "admin_corrections",
    "processing_time_ms",
    "confidence_calibration",
    "regression_flag",
}

REGRESSION_THRESHOLD = 0.10  # 10% drop triggers a regression flag


# ── Index Bootstrap ────────────────────────────────────────────────────────────

async def ensure_quality_indexes(db) -> None:
    await db.inst_quality_metrics.create_index(
        [("instituteId", 1), ("metricType", 1), ("timestamp", -1)],
        background=True,
    )
    await db.inst_quality_metrics.create_index(
        [("instituteId", 1), ("timestamp", -1)], background=True
    )
    logger.info("Quality monitor indexes ensured.")


# ── QualityMonitor ────────────────────────────────────────────────────────────

class QualityMonitor:
    """
    Persistently records and analyzes AI quality metrics per institution.
    Detects regressions and provides time-series dashboards.
    """

    async def log_event(
        self,
        db,
        institute_id: str,
        metric_type: str,
        value: float,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        """
        Record a quality metric event to MongoDB.
        Also triggers regression detection for accuracy metrics.
        """
        if metric_type not in VALID_METRIC_TYPES:
            logger.warning(f"QualityMonitor: Unknown metric type '{metric_type}'. Skipping.")
            return

        doc = {
            "instituteId": institute_id,
            "metricType": metric_type,
            "value": float(value),
            "metadata": metadata or {},
            "timestamp": datetime.now(timezone.utc),
        }
        await db.inst_quality_metrics.insert_one(doc)

        # Check for regression on accuracy metrics
        if metric_type in (
            "parsing_accuracy", "module_generation_accuracy",
            "field_classification_accuracy", "semantic_consistency"
        ):
            await self._check_regression(db, institute_id, metric_type, float(value))

    # ── Convenience loggers (keep old API) ─────────────────────────────────

    async def log_parsing_accuracy(
        self, db, institute_id: str, accuracy_score: float, document_id: str
    ) -> None:
        await self.log_event(
            db, institute_id, "parsing_accuracy", accuracy_score,
            {"documentId": document_id}
        )

    async def log_recommendation_outcome(
        self, db, institute_id: str, recommendation_type: str, accepted: bool
    ) -> None:
        await self.log_event(
            db, institute_id, "recommendation_acceptance", 1.0 if accepted else 0.0,
            {"recommendationType": recommendation_type, "accepted": accepted}
        )

    async def log_admin_correction(
        self, db, institute_id: str, field: str
    ) -> None:
        await self.log_event(
            db, institute_id, "admin_corrections", 1.0,
            {"field": field}
        )

    async def log_processing_time(
        self, db, institute_id: str, operation: str, duration_ms: float
    ) -> None:
        await self.log_event(
            db, institute_id, "processing_time_ms", duration_ms,
            {"operation": operation}
        )

    # ── Dashboard ──────────────────────────────────────────────────────────

    async def get_dashboard(
        self,
        db,
        institute_id: str,
        days: int = 30,
    ) -> Dict[str, Any]:
        """
        Returns a time-series summary of all quality metrics for an institution.
        """
        since = datetime.now(timezone.utc) - timedelta(days=days)
        cursor = db.inst_quality_metrics.find(
            {"instituteId": institute_id, "timestamp": {"$gte": since}},
            {"_id": 0},
        ).sort("timestamp", -1)
        events = await cursor.to_list(length=5000)

        # Group by metricType
        grouped: Dict[str, List[float]] = {}
        for event in events:
            mt = event["metricType"]
            if mt not in grouped:
                grouped[mt] = []
            grouped[mt].append(event["value"])

        summary: Dict[str, Any] = {"period_days": days, "institute_id": institute_id, "metrics": {}}
        for metric_type, values in grouped.items():
            avg = sum(values) / len(values) if values else 0.0
            trend = _compute_trend(values)
            summary["metrics"][metric_type] = {
                "count": len(values),
                "average": round(avg, 4),
                "min": round(min(values), 4),
                "max": round(max(values), 4),
                "trend": trend,  # "improving" | "declining" | "stable"
            }

        # Correction count
        corrections = grouped.get("admin_corrections", [])
        summary["total_admin_corrections"] = len(corrections)

        # Recommendation acceptance rate
        rec_values = grouped.get("recommendation_acceptance", [])
        if rec_values:
            summary["recommendation_acceptance_rate_pct"] = round(
                (sum(rec_values) / len(rec_values)) * 100, 1
            )
        else:
            summary["recommendation_acceptance_rate_pct"] = None

        # Average parsing accuracy
        pa = grouped.get("parsing_accuracy", [])
        summary["average_parsing_accuracy"] = round(sum(pa) / len(pa), 4) if pa else None

        return summary

    async def get_time_series(
        self,
        db,
        institute_id: str,
        metric_type: str,
        days: int = 30,
    ) -> List[Dict[str, Any]]:
        """Returns raw time-series data for a specific metric."""
        since = datetime.now(timezone.utc) - timedelta(days=days)
        cursor = db.inst_quality_metrics.find(
            {
                "instituteId": institute_id,
                "metricType": metric_type,
                "timestamp": {"$gte": since},
            },
            {"_id": 0, "value": 1, "timestamp": 1, "metadata": 1},
        ).sort("timestamp", 1)
        events = await cursor.to_list(length=5000)
        return [
            {
                "value": e["value"],
                "timestamp": e["timestamp"].isoformat(),
                "metadata": e.get("metadata", {}),
            }
            for e in events
        ]

    # ── Regression Detection ───────────────────────────────────────────────

    async def _check_regression(
        self,
        db,
        institute_id: str,
        metric_type: str,
        current_value: float,
        baseline_window_days: int = 7,
    ) -> None:
        """
        Compare current value against the rolling average of the last
        baseline_window_days. Logs a regression_flag if drop > threshold.
        """
        since = datetime.now(timezone.utc) - timedelta(days=baseline_window_days)
        cursor = db.inst_quality_metrics.find(
            {
                "instituteId": institute_id,
                "metricType": metric_type,
                "timestamp": {"$gte": since},
            },
            {"_id": 0, "value": 1},
        )
        baseline_events = await cursor.to_list(length=1000)
        if len(baseline_events) < 3:
            return  # Not enough data for regression detection

        baseline_avg = sum(e["value"] for e in baseline_events) / len(baseline_events)
        if baseline_avg > 0 and (baseline_avg - current_value) / baseline_avg > REGRESSION_THRESHOLD:
            logger.warning(
                f"QualityMonitor: Regression detected for '{metric_type}' in {institute_id}. "
                f"Baseline={baseline_avg:.3f}, Current={current_value:.3f}, "
                f"Drop={((baseline_avg - current_value) / baseline_avg * 100):.1f}%"
            )
            await db.inst_quality_metrics.insert_one({
                "instituteId": institute_id,
                "metricType": "regression_flag",
                "value": current_value,
                "metadata": {
                    "affected_metric": metric_type,
                    "baseline_avg": round(baseline_avg, 4),
                    "drop_pct": round((baseline_avg - current_value) / baseline_avg * 100, 2),
                },
                "timestamp": datetime.now(timezone.utc),
            })

    async def get_regressions(
        self, db, institute_id: str, days: int = 7
    ) -> List[Dict[str, Any]]:
        """Returns recent regression flags for an institution."""
        since = datetime.now(timezone.utc) - timedelta(days=days)
        cursor = db.inst_quality_metrics.find(
            {
                "instituteId": institute_id,
                "metricType": "regression_flag",
                "timestamp": {"$gte": since},
            },
            {"_id": 0},
        ).sort("timestamp", -1)
        events = await cursor.to_list(length=50)
        return [
            {**e, "timestamp": e["timestamp"].isoformat()}
            for e in events
        ]


# ── Helpers ────────────────────────────────────────────────────────────────────

def _compute_trend(values: List[float]) -> str:
    """Simple trend detection: compare first half avg vs second half avg."""
    if len(values) < 4:
        return "stable"
    mid = len(values) // 2
    first_half_avg = sum(values[:mid]) / mid
    second_half_avg = sum(values[mid:]) / (len(values) - mid)
    delta = second_half_avg - first_half_avg
    if delta > 0.02:
        return "improving"
    elif delta < -0.02:
        return "declining"
    return "stable"


# ── Singleton ──────────────────────────────────────────────────────────────────
quality_monitor = QualityMonitor()
