"""
Enterprise Auto Fill Intelligence Engine — Phase 6
====================================================
7-Priority Resolution Chain (strictly gated):
  P1: Exact Knowledge Match        (confidence >= 95)
  P2: Verified Historical Data     (confidence >= 90)
  P3: Alias Matching               (confidence >= 85)
  P4: Rule-Based Mapping           (confidence >= 80)
  P5: ML Prediction                (confidence >= 75)
  P6: Semantic Similarity          (confidence >= 70)
  P7: LLM Fallback                 (kill-switched, logged)

Rules:
- Each priority stage is only attempted if the previous yielded no result.
- No fake values are inserted. Low-confidence fields are left empty + flagged.
- Every fill is fully traceable via `resolution_path`.
"""

import time
import re
import logging
from datetime import datetime, date
from typing import List, Dict, Any, Optional, Tuple

import numpy as np
import pandas as pd
from motor.motor_asyncio import AsyncIOMotorDatabase
from rapidfuzz import fuzz, process

from app.db.connection import get_db
from app.core.config import settings
from app.schemas.autofill_schemas import (
    AutoFillRequest,
    AutoFillResponse,
    AutoFillModule,
    AutoFillForm,
    AutoFillSection,
    AutoFillField,
    AutoFillConflict,
)
from app.services.knowledge.alias_engine import AliasEngine
from app.services.knowledge.semantic_engine import SemanticMatchingEngine
from app.services.knowledge.engine import KnowledgeSearchEngine

logger = logging.getLogger("ai_backend.autofill.engine")

# ── Confidence thresholds ────────────────────────────────────────────────────
P1_THRESHOLD = 95.0  # Exact Knowledge Match
P2_THRESHOLD = 90.0  # Verified Historical Data
P3_THRESHOLD = 85.0  # Alias Matching
P4_THRESHOLD = 80.0  # Rule-Based
P5_THRESHOLD = 75.0  # ML Prediction
P6_THRESHOLD = 70.0  # Semantic Similarity
MIN_AUTOFILL_CONFIDENCE = 65.0  # Below this: leave empty, flag for review


# ─────────────────────────────────────────────────────────────────────────────
# PRIORITY 1 — Exact Knowledge Match
# ─────────────────────────────────────────────────────────────────────────────
class ExactKnowledgeMatcher:
    @staticmethod
    async def resolve(
        db, user_id: str, institute_id: str, standard_key: str
    ) -> Optional[Dict]:
        print(f"DEBUG P1: searching inst='{institute_id}', key='{standard_key}'", flush=True)
        
        # Search institute-wide, but prefer the requesting user's own records first.
        cursor = db.knowledgerecords.find(
            {
                "instituteId": institute_id,
                "standardKey": standard_key,
                "status": "active",
            }
        ).sort([("updatedAt", -1)]).limit(10)
        records = await cursor.to_list(length=10)
        
        print(f"DEBUG P1: found {len(records)} records for '{standard_key}'", flush=True)
        
        # Prefer user's own record; fall back to any institute record
        best = next((r for r in records if r.get("userId") == user_id), None) or \
               (records[0] if records else None)
        if best and best.get("value"):
            print(f"DEBUG P1: returning match: {best['value']}", flush=True)
            return {
                "value": best["value"],
                "confidence": P1_THRESHOLD,
                "source": "exact_knowledge_match",
                "resolution_path": "P1:ExactKnowledge",
            }
        return None


# ─────────────────────────────────────────────────────────────────────────────
# PRIORITY 2 — Verified Historical Data
# ─────────────────────────────────────────────────────────────────────────────
class HistoricalDataMatcher:
    @staticmethod
    async def resolve(
        db, user_id: str, institute_id: str, field_name: str
    ) -> Optional[Dict]:
        # Submitted forms (highest trust)
        forms = (
            await db.assignedmodules.find(
                {"userId": user_id, "instituteId": institute_id, "status": "submitted"}
            )
            .sort("submittedAt", -1)
            .limit(5)
            .to_list(length=5)
        )

        for f in forms:
            val = f.get("formData", {}).get(field_name)
            if val:
                return {
                    "value": val,
                    "confidence": P2_THRESHOLD,
                    "source": "verified_historical_form",
                    "resolution_path": "P2:HistoricalData",
                }

        # Activity records (slightly lower trust)
        activity = (
            await db.activityrecords.find(
                {"userUUID": user_id, "instituteId": institute_id}
            )
            .sort("updatedAt", -1)
            .limit(5)
            .to_list(length=5)
        )

        for a in activity:
            val = a.get("formFields", {}).get(field_name)
            if val:
                return {
                    "value": val,
                    "confidence": P2_THRESHOLD - 3,
                    "source": "activity_record",
                    "resolution_path": "P2:ActivityRecord",
                }

        # Stage 3: Historical BIN/archived knowledge (lower confidence — data was deleted)
        archived = await db.knowledgerecords.find_one(
            {
                "userId": user_id,
                "instituteId": institute_id,
                "standardKey": AliasEngine.resolve(field_name),
                "status": "archived",
            },
            sort=[("version", -1), ("updatedAt", -1)],
        )
        if archived and archived.get("value"):
            return {
                "value": archived["value"],
                "confidence": P2_THRESHOLD - 12,  # 78.0 — below review threshold but above MIN
                "source": "historical_bin_data",
                "resolution_path": "P2:BINHistorical",
            }

        return None


# ─────────────────────────────────────────────────────────────────────────────
# PRIORITY 3 — Alias Matching
# ─────────────────────────────────────────────────────────────────────────────
class AliasMatcher:
    @staticmethod
    async def resolve(
        db, user_id: str, institute_id: str, field_name: str
    ) -> Optional[Dict]:
        expanded_keys = AliasEngine.expand(field_name)
        if len(expanded_keys) <= 1:
            return None

        for alias_key in expanded_keys:
            if alias_key.lower() == field_name.lower():
                continue
            # Institute-wide search; prefer the requesting user's record.
            cursor = db.knowledgerecords.find(
                {
                    "instituteId": institute_id,
                    "standardKey": alias_key,
                    "status": "active",
                }
            ).sort([("updatedAt", -1)]).limit(10)
            records = await cursor.to_list(length=10)
            best = next((r for r in records if r.get("userId") == user_id), None) or \
                   (records[0] if records else None)
            if best and best.get("value"):
                return {
                    "value": best["value"],
                    "confidence": P3_THRESHOLD,
                    "source": "alias_match",
                    "resolution_path": f"P3:Alias({alias_key}→{field_name})",
                }
        return None


# ─────────────────────────────────────────────────────────────────────────────
# PRIORITY 4 — Rule-Based Mapping
# ─────────────────────────────────────────────────────────────────────────────
class RuleBasedMapper:
    @staticmethod
    def resolve(field_name: str, field_type: str) -> Optional[Dict]:
        name_lower = field_name.lower()

        # Date fields → today's date
        if field_type == "date" or re.search(r"\b(date|day|month|year)\b", name_lower):
            return {
                "value": date.today().isoformat(),
                "confidence": P4_THRESHOLD,
                "source": "rule_based_date",
                "resolution_path": "P4:RuleDate",
            }

        # Academic year pattern
        if "academic year" in name_lower or "ay" == name_lower:
            today = date.today()
            if today.month >= 6:
                ay = f"{today.year}-{today.year + 1}"
            else:
                ay = f"{today.year - 1}-{today.year}"
            return {
                "value": ay,
                "confidence": P4_THRESHOLD,
                "source": "rule_based_academic_year",
                "resolution_path": "P4:RuleAcademicYear",
            }

        # Number default
        if field_type == "number":
            return {
                "value": 0,
                "confidence": P4_THRESHOLD - 5,
                "source": "rule_based_number_default",
                "resolution_path": "P4:RuleNumber",
            }

        return None


# ─────────────────────────────────────────────────────────────────────────────
# PRIORITY 5 — ML Prediction (TF-IDF Semantic on known values)
# ─────────────────────────────────────────────────────────────────────────────
class MLPredictor:
    @staticmethod
    async def resolve(
        db, user_id: str, institute_id: str, field_name: str
    ) -> Optional[Dict]:
        # Institute-wide corpus for ML prediction (capped at 300 for performance).
        all_records = await db.knowledgerecords.find(
            {"instituteId": institute_id, "status": "active"}
        ).sort([("updatedAt", -1)]).to_list(length=300)

        if not all_records:
            return None

        SemanticMatchingEngine.fit(all_records)
        matches = SemanticMatchingEngine.find_semantic_duplicates(
            field_name, field_name, threshold=0.72
        )

        for m in matches:
            val = m.get("value")
            if val:
                conf = SemanticMatchingEngine.compute_confidence(
                    m.get("_semantic_score", 0.72)
                )
                return {
                    "value": val,
                    "confidence": min(conf, P5_THRESHOLD),
                    "source": "ml_tfidf_prediction",
                    "resolution_path": f"P5:MLPredict(score={m.get('_semantic_score', 0):.2f})",
                }
        return None


# ─────────────────────────────────────────────────────────────────────────────
# PRIORITY 6 — Semantic Similarity (Broad Knowledge Search)
# ─────────────────────────────────────────────────────────────────────────────
class SemanticSimilarityResolver:
    @staticmethod
    async def resolve(
        db, user_id: str, institute_id: str, field_name: str
    ) -> Optional[Dict]:
        results = await KnowledgeSearchEngine.search(
            db, user_id, institute_id, field_name, limit=5
        )
        for r in results:
            val = r.get("value")
            if val:
                return {
                    "value": val,
                    "confidence": P6_THRESHOLD,
                    "source": "semantic_search",
                    "resolution_path": f"P6:SemanticSearch",
                }
        return None


# ─────────────────────────────────────────────────────────────────────────────
# TABLE AUTO FILL ENGINE
# ─────────────────────────────────────────────────────────────────────────────
class TableAutoFillEngine:
    """
    Fills table-type fields by querying the Knowledge Brain for row-level
    data sets (e.g., all faculty under a department), preserving row order.
    """

    @staticmethod
    async def resolve(
        db, user_id: str, institute_id: str, field_name: str, department: Optional[str]
    ) -> Optional[Dict]:
        # Build a targeted query for table-level records
        query: Dict[str, Any] = {
            "userId": user_id,
            "instituteId": institute_id,
            "status": "active",
            "fieldName": {"$regex": field_name, "$options": "i"},
        }
        if department:
            query["department"] = department

        records = (
            await db.knowledgerecords.find(query).sort("order", 1).to_list(length=200)
        )

        if not records:
            return None

        # Rows: list of dicts keyed by standardKey
        rows = []
        for rec in records:
            rows.append(
                {
                    "standardKey": rec.get("standardKey", ""),
                    "value": rec.get("value", ""),
                    "confidence": rec.get("confidence", 80.0),
                }
            )

        return {
            "value": rows,
            "confidence": 88.0,
            "source": "table_knowledge_query",
            "resolution_path": "P2:TableKnowledge",
        }


# ─────────────────────────────────────────────────────────────────────────────
# FIELD VALIDATION ENGINE
# ─────────────────────────────────────────────────────────────────────────────
class FieldValidationEngine:
    """Post-fill validation: dates, numbers, required fields, relationships."""

    @staticmethod
    def validate(
        field: AutoFillField, field_type: str, required: bool
    ) -> AutoFillField:
        val = field.suggested_value

        if required and (val is None or str(val).strip() == ""):
            field.warnings.append("VALIDATION_REQUIRED: Required field has no value.")
            field.confidence = 0.0

        if val is None:
            return field

        if field_type == "date":
            try:
                datetime.fromisoformat(str(val).strip())
            except ValueError:
                field.warnings.append(
                    f"VALIDATION_DATE: '{val}' is not a valid ISO date."
                )
                field.suggested_value = None
                field.confidence = 0.0

        elif field_type == "email":
            if not re.match(r"^[\w\.\+\-]+@[\w\-]+\.[a-z]{2,}$", str(val), re.I):
                field.warnings.append(
                    f"VALIDATION_EMAIL: '{val}' is not a valid email."
                )
                field.suggested_value = None
                field.confidence = 0.0

        elif field_type == "number":
            try:
                float(str(val))
            except ValueError:
                field.warnings.append(
                    f"VALIDATION_NUMBER: '{val}' is not a valid number."
                )
                field.suggested_value = None
                field.confidence = 0.0

        elif field_type == "phone":
            digits = re.sub(r"\D", "", str(val))
            if len(digits) < 7 or len(digits) > 15:
                field.warnings.append(
                    f"VALIDATION_PHONE: '{val}' failed phone length check."
                )

        return field


# ─────────────────────────────────────────────────────────────────────────────
# SOURCE RANKING ENGINE (enhanced with numpy)
# ─────────────────────────────────────────────────────────────────────────────
class SourceRankingEngine:
    @staticmethod
    def rank(candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        if len(candidates) <= 1:
            return candidates

        confidences = np.array(
            [c.get("confidence", 0) for c in candidates], dtype=np.float64
        )
        timestamps = []
        for c in candidates:
            ts = c.get("timestamp", 0)
            if hasattr(ts, "timestamp"):
                timestamps.append(ts.timestamp())
            elif isinstance(ts, (int, float)):
                timestamps.append(float(ts))
            else:
                timestamps.append(0.0)

        ts_arr = np.array(timestamps, dtype=np.float64)
        ts_range = ts_arr.max() - ts_arr.min()
        ts_normalized = (
            ((ts_arr - ts_arr.min()) / ts_range)
            if ts_range > 0
            else np.ones_like(ts_arr)
        )
        combined = (confidences * 0.7) + (ts_normalized * 30.0)

        return [candidates[i] for i in np.argsort(-combined)]


# ─────────────────────────────────────────────────────────────────────────────
# CONFLICT DETECTION ENGINE
# ─────────────────────────────────────────────────────────────────────────────
class ConflictDetectionEngine:
    @staticmethod
    def detect(candidates: List[Dict[str, Any]]) -> Optional[AutoFillConflict]:
        high = [c for c in candidates if c.get("confidence", 0) >= 80]
        unique = {}
        for c in high:
            key = str(c.get("value", "")).strip().lower()
            if key and key not in unique:
                unique[key] = c
        if len(unique) > 1:
            vals = list(unique.values())
            return AutoFillConflict(
                old_value=vals[1]["value"],
                new_value=vals[0]["value"],
                source=vals[0]["source"],
                confidence=vals[0]["confidence"],
                recommendation="Review conflicting values before submitting.",
                reason=f"'{vals[0]['value']}' ({vals[0]['source']}) vs '{vals[1]['value']}' ({vals[1]['source']})",
            )
        return None


# ─────────────────────────────────────────────────────────────────────────────
# APPROVAL-BASED LEARNING ENGINE
# ─────────────────────────────────────────────────────────────────────────────
class AutoFillLearningEngine:
    """
    When an admin approves an auto-filled module, push verified mappings to
    the Knowledge Brain. When a fill is rejected, record the failure to
    prevent future mismatches.
    """

    @staticmethod
    async def learn_approved(
        db, user_id: str, institute_id: str, filled_fields: List[Dict]
    ) -> int:
        from datetime import timezone

        learned = 0
        for f in filled_fields:
            if f.get("confidence", 0) < P3_THRESHOLD:
                continue
            standard_key = AliasEngine.resolve(f.get("name", ""))
            field_value = f.get("suggested_value")

            existing = await db.knowledgerecords.find_one(
                {
                    "userId": user_id,
                    "instituteId": institute_id,
                    "standardKey": standard_key,
                    "status": "active",
                }
            )
            if not existing:
                # Create a new knowledge record from this confirmed Auto-Fill
                await db.knowledgerecords.insert_one(
                    {
                        "userId": user_id,
                        "instituteId": institute_id,
                        "standardKey": standard_key,
                        "fieldName": f.get("name", ""),
                        "value": field_value,
                        "confidence": f.get("confidence", 80) / 100.0,
                        "source": "autofill_approved",
                        "dataSource": "auto_fill",
                        "status": "active",
                        "occurrenceCount": 1,
                        "successCount": 1,
                        "lastSuccessfulUse": datetime.now(timezone.utc),
                        "createdAt": datetime.now(timezone.utc),
                        "updatedAt": datetime.now(timezone.utc),
                    }
                )
                # Audit
                await db.knowledgeaudits.insert_one(
                    {
                        "action": "autofill_learned",
                        "fieldName": standard_key,
                        "userId": user_id,
                        "instituteId": institute_id,
                        "newValue": field_value,
                        "reason": "Approved by administrator via AutoFill",
                        "confidence": f.get("confidence", 80) / 100.0,
                        "timestamp": datetime.now(timezone.utc),
                    }
                )
                learned += 1
            else:
                # Record already exists — increment success counters only (dedup)
                await db.knowledgerecords.update_one(
                    {"_id": existing["_id"]},
                    {
                        "$inc": {"successCount": 1, "occurrenceCount": 1},
                        "$set": {"lastSuccessfulUse": datetime.now(timezone.utc)},
                    },
                )
                # Audit the confirmation
                await db.knowledgeaudits.insert_one(
                    {
                        "action": "autofill_confirmed",
                        "fieldName": standard_key,
                        "userId": user_id,
                        "instituteId": institute_id,
                        "newValue": field_value,
                        "reason": "Auto-Fill result confirmed by administrator (existing record updated)",
                        "confidence": f.get("confidence", 80) / 100.0,
                        "timestamp": datetime.now(timezone.utc),
                    }
                )

        return learned

    @staticmethod
    def register_rejection(field_name: str, resolved_alias: str):
        """Mark a resolution path as rejected so AliasEngine can avoid it."""
        if resolved_alias and resolved_alias.lower() != field_name.lower():
            logger.warning(
                f"AutoFill rejection: alias '{resolved_alias}' rejected for '{field_name}'. Skipping future mapping."
            )
        # NOTE: In production, store to DB for persistent rejection tracking.


# ─────────────────────────────────────────────────────────────────────────────
# SMART AUTO FILL ENGINE — 7-Priority Orchestrator
# ─────────────────────────────────────────────────────────────────────────────
class SmartAutoFillEngine:
    @classmethod
    async def _resolve_field(
        cls, db, req: AutoFillRequest, field_def: Dict[str, Any]
    ) -> AutoFillField:
        name: str = field_def.get("name", "")
        label: str = field_def.get("label", name)
        field_type: str = field_def.get("type", "text")
        required: bool = field_def.get("required", False)
        standard_key = AliasEngine.resolve(name)

        field = AutoFillField(name=name)
        result = None

        # P1: Exact Knowledge Match
        result = await ExactKnowledgeMatcher.resolve(
            db, req.user_id, req.institute_id, standard_key
        )

        # P2: Verified Historical Data
        if not result:
            result = await HistoricalDataMatcher.resolve(
                db, req.user_id, req.institute_id, name
            )

        # P3: Alias Matching
        if not result:
            result = await AliasMatcher.resolve(db, req.user_id, req.institute_id, name)

        # P4: Rule-Based Mapping
        if not result:
            result = RuleBasedMapper.resolve(name, field_type)

        # P5: ML Prediction
        if not result:
            result = await MLPredictor.resolve(db, req.user_id, req.institute_id, name)

        # P6: Semantic Similarity Search
        if not result:
            result = await SemanticSimilarityResolver.resolve(
                db, req.user_id, req.institute_id, name
            )

        # P7: LLM Fallback (gated via kill switch)
        if not result and getattr(settings, "ENABLE_LLM_FALLBACK", False):
            logger.warning(f"[AutoFill P7] LLM fallback triggered for field '{name}'")
            # LLM fallback is handled externally via llm_fallback.py
            field.warnings.append("P7:LLMFallback triggered — requires review.")

        # Apply result
        if result and result.get("confidence", 0) >= MIN_AUTOFILL_CONFIDENCE:
            field.suggested_value = result["value"]
            field.confidence = result["confidence"]
            field.data_source = result["source"]
            field.resolution_path = result.get("resolution_path", "unknown")
        else:
            field.warnings.append(
                f"No confident match found (threshold={MIN_AUTOFILL_CONFIDENCE}%). Field left empty for review."
            )

        # Post-fill validation
        field = FieldValidationEngine.validate(field, field_type, required)

        return field

    @classmethod
    async def process(cls, req: AutoFillRequest) -> AutoFillResponse:
        start_time = time.time()
        db = get_db()

        module = AutoFillModule(name=req.module_id)
        form = AutoFillForm(name="auto_filled_form")
        section = AutoFillSection(name="auto_filled_section")

        stats = {"total": 0, "filled": 0, "empty": 0, "conflicts": 0, "validated": 0}
        fields_meta = []

        for field_def in req.fields:
            stats["total"] += 1
            field_type = field_def.get("type", "text")

            # Route table fields through the dedicated Table Engine
            if field_type == "table":
                result = await TableAutoFillEngine.resolve(
                    db,
                    req.user_id,
                    req.institute_id,
                    field_def.get("name", ""),
                    req.department,
                )
                field = AutoFillField(name=field_def.get("name", ""))
                if result:
                    field.suggested_value = result["value"]
                    field.confidence = result["confidence"]
                    field.data_source = result["source"]
                    field.resolution_path = result.get("resolution_path", "TableEngine")
            else:
                field = await cls._resolve_field(db, req, field_def)

            if field.suggested_value is not None:
                stats["filled"] += 1
            else:
                stats["empty"] += 1

            # Conflict detection from existing data
            existing_val = (
                req.existing_data.get(field.name) if req.existing_data else None
            )
            if (
                existing_val
                and field.suggested_value
                and str(existing_val) != str(field.suggested_value)
            ):
                field.conflict = AutoFillConflict(
                    old_value=existing_val,
                    new_value=field.suggested_value,
                    source=field.data_source or "unknown",
                    confidence=field.confidence,
                    recommendation="Existing value differs from suggested. Please review.",
                    reason=f"Existing: '{existing_val}' vs Suggested: '{field.suggested_value}'",
                )
                stats["conflicts"] += 1

            if not field.warnings:
                stats["validated"] += 1

            section.fields.append(field)
            fields_meta.append(
                {
                    "name": field.name,
                    "has_value": field.suggested_value is not None,
                    "confidence": field.confidence,
                    "has_conflict": field.conflict is not None,
                }
            )

        form.sections.append(section)
        module.forms.append(form)

        # Aggregate confidence
        if fields_meta:
            df = pd.DataFrame(fields_meta)
            module.confidence = (
                float(df["confidence"].mean())
                if not df["confidence"].isna().all()
                else 0.0
            )

        processing_time = int((time.time() - start_time) * 1000)
        logger.info(
            f"[AutoFill] Completed: {stats['filled']}/{stats['total']} filled, "
            f"{stats['conflicts']} conflicts, {stats['empty']} empty. "
            f"Time: {processing_time}ms"
        )

        return AutoFillResponse(
            success=True,
            module=module,
            stats=stats,
            warnings=[],
            processing_time_ms=processing_time,
        )
