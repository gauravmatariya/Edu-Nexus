"""
QualityMonitor — Continuous AI Metrics Tracking
===============================================
Tracks parsing accuracy, recommendation acceptance rates, and confidence calibration.
Allows administrators to view the AI's performance evolution over time.
"""

import logging
from typing import Dict, Any, List
from datetime import datetime, timezone

logger = logging.getLogger("ai_backend.knowledge.quality")

class QualityMonitor:
    def __init__(self):
        # In-memory metrics store. In production, this would be persisted to a time-series DB.
        self._metrics = {
            "parsing_accuracy": [],
            "recommendation_acceptance": [],
            "admin_corrections": []
        }

    def log_parsing_accuracy(self, institute_id: str, accuracy_score: float, document_id: str):
        self._metrics["parsing_accuracy"].append({
            "institute_id": institute_id,
            "score": accuracy_score,
            "document_id": document_id,
            "timestamp": datetime.now(timezone.utc).isoformat()
        })
        logger.info(f"QualityMonitor: Logged parsing accuracy {accuracy_score} for doc {document_id}")

    def log_recommendation_outcome(self, institute_id: str, recommendation_type: str, accepted: bool):
        self._metrics["recommendation_acceptance"].append({
            "institute_id": institute_id,
            "type": recommendation_type,
            "accepted": accepted,
            "timestamp": datetime.now(timezone.utc).isoformat()
        })
        
    def log_admin_correction(self, institute_id: str, field: str):
        self._metrics["admin_corrections"].append({
            "institute_id": institute_id,
            "field": field,
            "timestamp": datetime.now(timezone.utc).isoformat()
        })

    def get_metrics_summary(self, institute_id: str) -> Dict[str, Any]:
        """Returns a summarized view of AI quality for the institution."""
        inst_parsing = [m["score"] for m in self._metrics["parsing_accuracy"] if m["institute_id"] == institute_id]
        avg_parsing = sum(inst_parsing) / len(inst_parsing) if inst_parsing else 0.0
        
        inst_recs = [m["accepted"] for m in self._metrics["recommendation_acceptance"] if m["institute_id"] == institute_id]
        rec_rate = (sum(inst_recs) / len(inst_recs)) * 100 if inst_recs else 0.0
        
        inst_corrections = [m for m in self._metrics["admin_corrections"] if m["institute_id"] == institute_id]
        
        return {
            "average_parsing_accuracy": round(avg_parsing, 2),
            "recommendation_acceptance_rate": round(rec_rate, 2),
            "total_admin_corrections": len(inst_corrections)
        }

quality_monitor = QualityMonitor()
