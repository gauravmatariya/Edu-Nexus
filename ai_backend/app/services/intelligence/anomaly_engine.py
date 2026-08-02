"""
AnomalyEngine — Phase 6 Expansion
===================================
Continuously active anomaly detection for institutional data integrity.

Phase 5: 1 detector (statistical outliers on knowledge records)
Phase 6: 9 total detectors covering all institutional data domains.

Detectors:
  1. statistical_outlier        — unusually short knowledge record values
  2. duplicate_faculty          — fuzzy name + department match across users
  3. conflicting_dept_stats     — same metric key with divergent values across departments
  4. abandoned_workflow         — in_progress modules untouched > 14 days
  5. submission_burst           — >3x mean submissions in a 24h window
  6. missing_source_link        — modules with no source document relationship
  7. stale_document             — source documents >2 years old still marked active
  8. field_value_drift          — same field key with wildly different value distributions
  9. accreditation_gap          — criteria with 0 evidence approaching cycle deadline

Every anomaly:
  - includes human-readable explanation (WHY it's unusual)
  - includes affected_records (what to investigate)
  - includes investigation_steps (what action to take)
  - is persisted to ai_anomalies collection (upsert by category+scope)
  - is tagged with instituteId for proper access control
"""

import uuid
import logging
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone, timedelta

import numpy as np
from rapidfuzz import fuzz

from app.db.connection import get_db
from app.schemas.intelligence_schemas import Anomaly

logger = logging.getLogger("ai_backend.intelligence.anomaly")

# ── Thresholds ────────────────────────────────────────────────────────────────
OUTLIER_STD_MULTIPLIER   = 2.0   # z-score threshold for short record detection
DUPLICATE_NAME_THRESHOLD = 88    # RapidFuzz token_sort_ratio threshold
FIELD_DRIFT_CV_THRESHOLD = 2.5   # Coefficient of variation triggering drift anomaly
BURST_MULTIPLIER         = 3.0   # Submissions > mean * this in 24h = burst
STALE_DOCUMENT_DAYS      = 730   # 2 years
ABANDONED_MODULE_DAYS    = 14    # 2 weeks without any update
MIN_RECORDS_FOR_STATS    = 5     # Minimum sample for statistical tests


class AnomalyEngine:
    """Detects statistical and logical anomalies in institutional data."""

    # ─────────────────────────────────────────────────────────────────────────
    # Public Interface
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def scan_for_anomalies(institute_id: str) -> List[Anomaly]:
        """Runs all 9 detectors and returns newly found anomalies."""
        db = get_db()
        all_anomalies: List[Anomaly] = []

        detectors = [
            AnomalyEngine._detect_statistical_outliers,
            AnomalyEngine._detect_duplicate_faculty,
            AnomalyEngine._detect_conflicting_dept_stats,
            AnomalyEngine._detect_abandoned_workflows,
            AnomalyEngine._detect_submission_burst,
            AnomalyEngine._detect_missing_source_links,
            AnomalyEngine._detect_stale_documents,
            AnomalyEngine._detect_field_value_drift,
            AnomalyEngine._detect_accreditation_gaps,
        ]

        for detector in detectors:
            try:
                found = await detector(db, institute_id)
                all_anomalies.extend(found)
            except Exception as e:
                logger.warning(f"Anomaly detector {detector.__name__} failed: {e}")

        return all_anomalies

    @staticmethod
    async def get_active_anomalies(institute_id: str) -> List[Anomaly]:
        db = get_db()
        cursor = db.ai_anomalies.find(
            {"institute_id": institute_id, "status": "open"}
        ).sort("created_at", -1).limit(50)
        docs = await cursor.to_list(length=50)
        result = []
        for doc in docs:
            doc.pop("_id", None)
            try:
                result.append(Anomaly(**doc))
            except Exception:
                pass
        return result

    @staticmethod
    async def resolve_anomaly(anomaly_id: str, notes: str) -> bool:
        db = get_db()
        result = await db.ai_anomalies.update_one(
            {"anomaly_id": anomaly_id},
            {"$set": {
                "status": "resolved",
                "notes": notes,
                "resolved_at": datetime.now(timezone.utc),
            }}
        )
        return result.modified_count > 0

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 1: Statistical outliers in knowledge record values
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_statistical_outliers(
        db, institute_id: str
    ) -> List[Anomaly]:
        cursor = db.knowledgerecords.find(
            {"instituteId": institute_id, "status": "active"}
        ).limit(300)
        records = await cursor.to_list(length=300)
        anomalies: List[Anomaly] = []

        if len(records) <= MIN_RECORDS_FOR_STATS:
            return anomalies

        lengths = np.array(
            [len(str(r.get("value", ""))) for r in records], dtype=np.float64
        )
        if np.std(lengths) == 0:
            return anomalies

        mean_len = np.mean(lengths)
        std_len  = np.std(lengths)
        threshold = max(OUTLIER_STD_MULTIPLIER, mean_len - OUTLIER_STD_MULTIPLIER * std_len)

        outliers = [
            r for r, l in zip(records, lengths)
            if l < threshold and l > 0
        ]

        if outliers:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="statistical_outlier",
                severity="Low",
                description=f"{len(outliers)} knowledge record(s) have unusually short values.",
                explanation=(
                    f"The average value length is {mean_len:.0f} characters. "
                    f"These {len(outliers)} record(s) are below {threshold:.0f} characters, "
                    f"which is more than {OUTLIER_STD_MULTIPLIER} standard deviations below the mean. "
                    f"This often indicates incomplete data entry or placeholder values."
                ),
                affected_records=[
                    {"record_id": str(r["_id"]), "key": r.get("standardKey")}
                    for r in outliers[:5]
                ],
                investigation_steps=[
                    "Review each flagged record for completeness.",
                    "Check if the values are acronyms that need full context.",
                    "Update or flag for faculty correction.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 2: Duplicate faculty records
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_duplicate_faculty(
        db, institute_id: str
    ) -> List[Anomaly]:
        cursor = db.users.find(
            {"instituteName": institute_id, "role": "faculty"},
            {"_id": 1, "name": 1, "department": 1, "email": 1}
        ).limit(200)
        users = await cursor.to_list(length=200)
        anomalies: List[Anomaly] = []
        duplicates: List[Dict[str, Any]] = []

        for i in range(len(users)):
            for j in range(i + 1, len(users)):
                u1, u2 = users[i], users[j]
                name_score = fuzz.token_sort_ratio(
                    str(u1.get("name", "")), str(u2.get("name", ""))
                )
                same_dept = u1.get("department", "").lower() == u2.get("department", "").lower()
                if name_score >= DUPLICATE_NAME_THRESHOLD and same_dept:
                    duplicates.append({
                        "user_1": str(u1["_id"]),
                        "user_2": str(u2["_id"]),
                        "name_1": u1.get("name"),
                        "name_2": u2.get("name"),
                        "dept": u1.get("department"),
                        "similarity": name_score,
                    })

        if duplicates:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="duplicate_faculty",
                severity="High",
                description=f"{len(duplicates)} potential duplicate faculty account(s) detected.",
                explanation=(
                    f"Found {len(duplicates)} pair(s) of faculty accounts with highly similar names "
                    f"(>{DUPLICATE_NAME_THRESHOLD}% match) in the same department. "
                    f"Duplicate records can inflate accreditation metrics and cause data integrity issues."
                ),
                affected_records=duplicates[:5],
                investigation_steps=[
                    "Review each pair in User Management.",
                    "Verify if these are genuinely different faculty members.",
                    "Merge or deactivate duplicate accounts as appropriate.",
                    "Update all module assignments linked to the duplicate account.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 3: Conflicting department statistics
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_conflicting_dept_stats(
        db, institute_id: str
    ) -> List[Anomaly]:
        """Detects the same metric key reported with conflicting values across departments."""
        cursor = db.knowledgerecords.find(
            {"instituteId": institute_id, "status": "active"},
            {"standardKey": 1, "value": 1, "department": 1}
        ).limit(500)
        records = await cursor.to_list(length=500)
        anomalies: List[Anomaly] = []

        # Group numeric values by standardKey
        from collections import defaultdict
        key_values: Dict[str, List[float]] = defaultdict(list)
        key_dept: Dict[str, List[str]] = defaultdict(list)

        for r in records:
            key = r.get("standardKey", "")
            val = r.get("value", "")
            dept = r.get("department", "unknown")
            try:
                num = float(str(val).replace(",", "").replace("%", ""))
                if 0 < num < 1_000_000:
                    key_values[key].append(num)
                    key_dept[key].append(dept)
            except (ValueError, TypeError):
                pass

        conflicts = []
        for key, values in key_values.items():
            if len(values) >= 3:
                mean_v = np.mean(values)
                std_v  = np.std(values)
                cv     = (std_v / mean_v) if mean_v > 0 else 0
                if cv > FIELD_DRIFT_CV_THRESHOLD:
                    conflicts.append({
                        "key": key,
                        "departments": list(set(key_dept[key][:3])),
                        "min": round(min(values), 2),
                        "max": round(max(values), 2),
                        "mean": round(mean_v, 2),
                        "cv": round(cv, 2),
                    })

        if conflicts:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="conflicting_dept_stats",
                severity="Medium",
                description=f"{len(conflicts)} metric(s) reported with conflicting values across departments.",
                explanation=(
                    f"These metrics show coefficient of variation >{FIELD_DRIFT_CV_THRESHOLD:.1f}x, "
                    f"meaning the same metric key is reporting wildly different numeric values "
                    f"across departments. This may indicate inconsistent reporting standards or data errors."
                ),
                affected_records=conflicts[:5],
                investigation_steps=[
                    "Review each flagged metric across departments.",
                    "Standardize the reporting unit (e.g., count vs. percentage).",
                    "Update data entry guidelines if inconsistency is systematic.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 4: Abandoned workflows
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_abandoned_workflows(
        db, institute_id: str
    ) -> List[Anomaly]:
        cutoff = datetime.now(timezone.utc) - timedelta(days=ABANDONED_MODULE_DAYS)
        cursor = db.assignedmodules.find({
            "instituteId": institute_id,
            "status": "in_progress",
            "updatedAt": {"$lt": cutoff},
        }, {"_id": 1, "moduleId": 1, "userId": 1, "updatedAt": 1}).limit(50)
        abandoned = await cursor.to_list(length=50)
        anomalies: List[Anomaly] = []

        if abandoned:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="abandoned_workflow",
                severity="Medium",
                description=f"{len(abandoned)} module(s) have been in-progress for >{ABANDONED_MODULE_DAYS} days without update.",
                explanation=(
                    f"These assigned modules were last updated more than {ABANDONED_MODULE_DAYS} days ago "
                    f"and are still marked 'in_progress'. Abandoned workflows can create gaps in "
                    f"accreditation evidence and inflate pending metrics."
                ),
                affected_records=[
                    {"module_id": str(r.get("moduleId")), "user_id": str(r.get("userId")),
                     "last_updated": str(r.get("updatedAt", ""))}
                    for r in abandoned[:5]
                ],
                investigation_steps=[
                    "Contact assigned users to resume or close these modules.",
                    "Consider auto-closing modules inactive for >30 days.",
                    "Review if the modules are still required for the current accreditation cycle.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 5: Submission burst anomaly
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_submission_burst(
        db, institute_id: str
    ) -> List[Anomaly]:
        """Detects >3x mean 24h submissions in any recent 24h window."""
        from collections import Counter
        cutoff_30d = datetime.now(timezone.utc) - timedelta(days=30)
        cursor = db.assignedmodules.find(
            {"instituteId": institute_id, "createdAt": {"$gte": cutoff_30d}},
            {"createdAt": 1}
        ).limit(500)
        docs = await cursor.to_list(length=500)
        anomalies: List[Anomaly] = []

        if len(docs) < MIN_RECORDS_FOR_STATS:
            return anomalies

        # Bucket by day
        daily_counts: Counter = Counter()
        for doc in docs:
            dt = doc.get("createdAt")
            if isinstance(dt, datetime):
                day_key = dt.strftime("%Y-%m-%d")
                daily_counts[day_key] += 1

        if len(daily_counts) < 3:
            return anomalies

        counts = list(daily_counts.values())
        mean_c = np.mean(counts)
        burst_threshold = mean_c * BURST_MULTIPLIER
        burst_days = [(day, cnt) for day, cnt in daily_counts.items() if cnt >= burst_threshold]

        if burst_days:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="submission_burst",
                severity="Low",
                description=f"Unusually high submission volume detected on {len(burst_days)} day(s).",
                explanation=(
                    f"The average daily submission rate is {mean_c:.1f}. "
                    f"On these days, submissions exceeded {burst_threshold:.1f} ({BURST_MULTIPLIER}x average). "
                    f"Burst submissions may indicate bulk data imports, deadline pressure, or automated scripts."
                ),
                affected_records=[{"date": d, "count": c} for d, c in burst_days[:5]],
                investigation_steps=[
                    "Review the submissions from these dates for data quality.",
                    "Verify whether the burst was due to a planned data migration.",
                    "Check for automated or scripted submissions that bypassed validation.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 6: Missing source document links
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_missing_source_links(
        db, institute_id: str
    ) -> List[Anomaly]:
        """Modules with no associated source document."""
        cursor = db.modules.find(
            {"instituteId": institute_id, "status": "approved"},
            {"_id": 1, "name": 1, "sourceDocumentId": 1, "createdAt": 1}
        ).limit(200)
        modules = await cursor.to_list(length=200)
        anomalies: List[Anomaly] = []

        unlinked = [
            m for m in modules
            if not m.get("sourceDocumentId")
        ]

        if unlinked and len(unlinked) > max(3, len(modules) * 0.2):
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="missing_source_link",
                severity="Medium",
                description=f"{len(unlinked)} approved module(s) have no source document linked.",
                explanation=(
                    f"{len(unlinked)} of {len(modules)} approved modules have no source document reference. "
                    f"Source document traceability is required for accreditation evidence chains. "
                    f"These modules cannot be verified during accreditation review."
                ),
                affected_records=[
                    {"module_id": str(m["_id"]), "name": m.get("name", "")}
                    for m in unlinked[:5]
                ],
                investigation_steps=[
                    "Upload and link source documents for each affected module.",
                    "Use Document Vault to find uploaded documents that may relate to these modules.",
                    "Set a policy requiring source documents for all new module approvals.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 7: Stale documents
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_stale_documents(
        db, institute_id: str
    ) -> List[Anomaly]:
        cutoff = datetime.now(timezone.utc) - timedelta(days=STALE_DOCUMENT_DAYS)
        cursor = db.sourcedocuments.find(
            {
                "instituteId": institute_id,
                "status": {"$in": ["active", "processed"]},
                "uploadedAt": {"$lt": cutoff},
            },
            {"_id": 1, "fileName": 1, "uploadedAt": 1, "category": 1}
        ).limit(50)
        stale = await cursor.to_list(length=50)
        anomalies: List[Anomaly] = []

        if stale:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="stale_document",
                severity="Low",
                description=f"{len(stale)} source document(s) are over {STALE_DOCUMENT_DAYS // 365} years old and still active.",
                explanation=(
                    f"These {len(stale)} documents were uploaded more than {STALE_DOCUMENT_DAYS // 365} years ago "
                    f"and are still marked as active. Outdated documents may no longer reflect current "
                    f"institutional standards and could be misleading during accreditation reviews."
                ),
                affected_records=[
                    {"doc_id": str(d["_id"]), "name": d.get("fileName", ""), "uploaded": str(d.get("uploadedAt", ""))}
                    for d in stale[:5]
                ],
                investigation_steps=[
                    "Review each document for continued relevance.",
                    "Archive documents that are superseded by newer versions.",
                    "Update documents that still reflect current practice.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 8: Field value drift across modules
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_field_value_drift(
        db, institute_id: str
    ) -> List[Anomaly]:
        """Detects same field key appearing with wildly inconsistent value formats."""
        cursor = db.knowledgerecords.find(
            {"instituteId": institute_id, "status": "active"},
            {"standardKey": 1, "value": 1}
        ).limit(400)
        records = await cursor.to_list(length=400)
        anomalies: List[Anomaly] = []

        from collections import defaultdict
        key_values: Dict[str, List[Any]] = defaultdict(list)
        for r in records:
            key_values[r.get("standardKey", "")].append(str(r.get("value", "")))

        drifted = []
        for key, values in key_values.items():
            if len(values) < MIN_RECORDS_FOR_STATS:
                continue
            # Check type consistency: all numeric vs. all text vs. mixed
            numeric_count = sum(1 for v in values if v.replace(".", "").replace(",", "").replace("-", "").isdigit())
            text_count    = len(values) - numeric_count
            if 0 < numeric_count < len(values) * 0.8 and text_count > 1:
                drifted.append({"key": key, "total": len(values), "numeric": numeric_count, "text": text_count})

        if drifted:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="field_value_drift",
                severity="Medium",
                description=f"{len(drifted)} field(s) contain inconsistent value formats (mixed numeric/text).",
                explanation=(
                    f"{len(drifted)} field keys have values that are sometimes numbers and sometimes text. "
                    f"This indicates inconsistent data entry practices and can cause validation failures "
                    f"and incorrect analytics calculations."
                ),
                affected_records=drifted[:5],
                investigation_steps=[
                    "Standardize the expected data type for each flagged field.",
                    "Add validation rules to enforce consistent formatting.",
                    "Correct existing non-standard values through bulk editing.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Detector 9: Accreditation gap anomaly
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _detect_accreditation_gaps(
        db, institute_id: str
    ) -> List[Anomaly]:
        """Criteria with 0 evidence approaching the accreditation deadline."""
        from app.services.intelligence.context_engine import NAAC_CRITERIA_MAPPING

        cursor = db.modules.find(
            {"instituteId": institute_id, "status": {"$in": ["approved", "active"]}},
            {"category": 1, "subCategory": 1}
        ).limit(300)
        modules = await cursor.to_list(length=300)
        anomalies: List[Anomaly] = []

        all_cats = " ".join([
            (m.get("category", "") + " " + m.get("subCategory", "")).lower()
            for m in modules
        ])

        zero_coverage = [
            criterion
            for criterion, keywords in NAAC_CRITERIA_MAPPING.items()
            if not any(kw in all_cats for kw in keywords)
        ]

        if zero_coverage:
            anomaly = await AnomalyEngine._persist_anomaly(db, Anomaly(
                anomaly_id=str(uuid.uuid4()),
                institute_id=institute_id,
                category="accreditation_gap",
                severity="Critical",
                description=f"{len(zero_coverage)} NAAC criterion/criteria have zero supporting evidence.",
                explanation=(
                    f"The following NAAC criteria have no modules or records providing supporting evidence: "
                    f"{', '.join(zero_coverage[:4])}. "
                    f"Zero evidence for any criterion will result in a failing score for that criterion "
                    f"during the accreditation review."
                ),
                affected_records=[{"criterion": c} for c in zero_coverage],
                investigation_steps=[
                    "Immediately identify which departments are responsible for each missing criterion.",
                    "Create and assign modules to collect the required evidence.",
                    "Upload any existing documentation for these criteria to the Document Vault.",
                    "Contact the IQAC committee to prioritize gap closure.",
                ],
            ))
            anomalies.append(anomaly)

        return anomalies

    # ─────────────────────────────────────────────────────────────────────────
    # Persistence Helper
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def _persist_anomaly(db, anomaly: Anomaly) -> Anomaly:
        """Upserts an anomaly record (same category+institute_id = update, not duplicate)."""
        try:
            doc = anomaly.model_dump()
            doc["created_at"] = datetime.now(timezone.utc)
            await db.ai_anomalies.update_one(
                {"category": anomaly.category, "institute_id": anomaly.institute_id, "status": "open"},
                {"$set": doc},
                upsert=True,
            )
        except Exception as e:
            logger.warning(f"Failed to persist anomaly {anomaly.category}: {e}")
        return anomaly
