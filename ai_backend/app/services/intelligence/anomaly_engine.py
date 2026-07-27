import uuid
from typing import List
from datetime import datetime, timezone
import numpy as np

from app.db.connection import get_db
from app.schemas.intelligence_schemas import Anomaly


class AnomalyEngine:
    """Detects statistical and logical anomalies in institutional data."""

    @staticmethod
    async def scan_for_anomalies(institute_id: str) -> List[Anomaly]:
        db = get_db()
        anomalies = []

        # Example Anomaly: Unusually short knowledge records
        # This builds upon DataQualityAnalyzer but persists as an Anomaly
        cursor = db.knowledgerecords.find(
            {
                "instituteId": institute_id,
                "status": "active",
            }
        ).limit(200)

        records = await cursor.to_list(length=200)

        if len(records) > 5:
            lengths = np.array([len(str(r.get("value", ""))) for r in records], dtype=np.float64)
            if len(lengths) > 0 and np.std(lengths) > 0:
                mean_len = np.mean(lengths)
                std_len = np.std(lengths)
                threshold = max(2.0, mean_len - 2 * std_len)
                
                outliers = [r for r, l in zip(records, lengths) if l < threshold and l > 0]
                
                if len(outliers) > 0:
                    anomaly = Anomaly(
                        anomaly_id=str(uuid.uuid4()),
                        category="outlier",
                        severity="Low",
                        description=f"Found {len(outliers)} unusually short data entries.",
                        explanation=f"The average text length is {mean_len:.1f} characters, but these are below {threshold:.1f}.",
                        affected_records=[{"record_id": str(r["_id"]), "key": r.get("standardKey")} for r in outliers[:5]],
                        investigation_steps=[
                            "Review the flagged records for completeness.",
                            "Update the values if they are acronyms missing full context."
                        ]
                    )
                    
                    # Store anomaly
                    await db.ai_anomalies.update_one(
                        {"category": "outlier", "severity": "Low", "status": "open"},
                        {"$set": anomaly.model_dump()},
                        upsert=True
                    )
                    anomalies.append(anomaly)

        return anomalies

    @staticmethod
    async def get_active_anomalies(institute_id: str) -> List[Anomaly]:
        db = get_db()
        cursor = db.ai_anomalies.find({"status": "open"})
        
        # NOTE: Using a generic query for now; should filter by instituteId if stored in anomaly
        anomalies_data = await cursor.to_list(length=50)
        return [Anomaly(**doc) for doc in anomalies_data]

    @staticmethod
    async def resolve_anomaly(anomaly_id: str, notes: str) -> bool:
        db = get_db()
        result = await db.ai_anomalies.update_one(
            {"anomaly_id": anomaly_id},
            {"$set": {"status": "resolved", "notes": notes, "resolved_at": datetime.now(timezone.utc)}}
        )
        return result.modified_count > 0
