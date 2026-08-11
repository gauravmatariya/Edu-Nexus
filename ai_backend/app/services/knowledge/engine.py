import time
import uuid
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from bson.objectid import ObjectId
from rapidfuzz import fuzz

from app.db.connection import get_db
from app.core.logger import logger
from app.schemas.knowledge_schemas import (
    KnowledgeLearnRequest,
    KnowledgeMergeRequest,
    KnowledgeRollbackRequest,
    KnowledgeResponse,
    KnowledgeStatsResponse,
    KnowledgeHistoryResponse,
    KnowledgeVersion,
)
from app.services.knowledge.alias_engine import AliasEngine
from app.services.knowledge.semantic_engine import SemanticMatchingEngine


class DuplicateDetectionEngine:
    @staticmethod
    async def find_duplicates(
        db, user_id: str, institute_id: str, standard_key: str, value: Any
    ) -> List[Dict]:
        str_val = str(value).lower().strip()

        # Expand search to all known aliases for the standard_key
        key_aliases = AliasEngine.expand(standard_key)

        cursor = db.knowledgerecords.find(
            {
                "userId": user_id,
                "instituteId": institute_id,
                "standardKey": {"$in": key_aliases},
                "status": "active",
            }
        )
        records = await cursor.to_list(length=None)

        # Fit semantic engine on the retrieved corpus for second-pass
        SemanticMatchingEngine.fit(records)

        duplicates = []
        for r in records:
            existing_val = str(r.get("value", "")).lower().strip()
            # Pass 1: Exact match
            if existing_val == str_val:
                duplicates.append(r)
            # Pass 2: Fuzzy match (rapidfuzz)
            elif fuzz.WRatio(existing_val, str_val) >= 92:
                duplicates.append(r)

        # Pass 3: Semantic ML match (for records not caught by string similarity)
        if not duplicates:
            semantic_matches = SemanticMatchingEngine.find_semantic_duplicates(
                standard_key, str_val
            )
            for match in semantic_matches:
                if (
                    match.get("userId") == user_id
                    and match.get("instituteId") == institute_id
                ):
                    duplicates.append(match)

        return duplicates


class KnowledgeSearchEngine:
    """Multi-strategy intelligent search over the Knowledge Brain."""

    @staticmethod
    async def search(
        db, user_id: str, institute_id: str, query: str, limit: int = 20
    ) -> List[Dict]:
        """Search knowledge records using exact → alias → fuzzy → semantic strategies."""
        results = []
        seen_ids = set()

        # Strategy 1: Exact standardKey match
        async def _collect(cursor):
            for r in await cursor.to_list(length=limit):
                rid = str(r.get("_id", ""))
                if rid not in seen_ids:
                    seen_ids.add(rid)
                    results.append(r)

        await _collect(
            db.knowledgerecords.find(
                {
                    "userId": user_id,
                    "instituteId": institute_id,
                    "standardKey": query,
                    "status": "active",
                }
            )
        )

        # Strategy 2: Alias expansion
        expanded = AliasEngine.expand(query)
        if len(expanded) > 1:
            await _collect(
                db.knowledgerecords.find(
                    {
                        "userId": user_id,
                        "instituteId": institute_id,
                        "standardKey": {"$in": expanded},
                        "status": "active",
                    }
                )
            )

        # Strategy 3: MongoDB text / regex fuzzy search on fieldName
        if len(results) < limit:
            regex_cursor = db.knowledgerecords.find(
                {
                    "userId": user_id,
                    "instituteId": institute_id,
                    "status": "active",
                    "fieldName": {"$regex": query, "$options": "i"},
                }
            )
            await _collect(regex_cursor)

        # Strategy 4: Semantic ML search (if still insufficient results)
        if len(results) < 3:
            all_records = await db.knowledgerecords.find(
                {"userId": user_id, "instituteId": institute_id, "status": "active"}
            ).to_list(length=500)
            SemanticMatchingEngine.fit(all_records)
            semantic = SemanticMatchingEngine.find_semantic_duplicates(
                query, query, threshold=0.6
            )
            for r in semantic:
                rid = str(r.get("_id", ""))
                if rid not in seen_ids:
                    seen_ids.add(rid)
                    results.append(r)

        # Strategy 5: Historical BIN/archived knowledge (institute-scoped for RBAC)
        # Only query if we still have fewer results than requested — this is a last resort
        # before LLM fallback. Archived results are marked so callers can apply
        # a lower confidence weight.
        if len(results) < limit:
            archived_cursor = db.knowledgerecords.find(
                {
                    "userId": user_id,
                    "instituteId": institute_id,
                    "status": "archived",
                    "standardKey": {"$in": AliasEngine.expand(query)},
                }
            ).sort([("version", -1), ("updatedAt", -1)]).limit(limit - len(results))
            archived_records = await archived_cursor.to_list(length=limit - len(results))
            for r in archived_records:
                rid = str(r.get("_id", ""))
                if rid not in seen_ids:
                    seen_ids.add(rid)
                    # Tag as archived so callers know the confidence should be lower
                    r["_from_archive"] = True
                    results.append(r)

        return results[:limit]


class KnowledgeMergeEngine:
    @staticmethod
    async def merge(req: KnowledgeMergeRequest) -> KnowledgeResponse:
        start_time = time.time()
        db = get_db()

        if len(req.record_ids) < 2:
            return KnowledgeResponse(
                success=False,
                message="Need at least 2 records to merge",
                processing_time_ms=int((time.time() - start_time) * 1000),
            )

        object_ids = []
        for rid in req.record_ids:
            try:
                object_ids.append(ObjectId(rid))
            except:
                pass

        records = await db.knowledgerecords.find({"_id": {"$in": object_ids}}).to_list(
            length=None
        )
        if not records:
            return KnowledgeResponse(
                success=False,
                message="Records not found",
                processing_time_ms=int((time.time() - start_time) * 1000),
            )

        # Select primary record (most recently updated)
        records.sort(
            key=lambda x: x.get("updatedAt", datetime.min.replace(tzinfo=timezone.utc)),
            reverse=True,
        )
        primary = records[0]
        secondaries = records[1:]

        for sec in secondaries:
            # Deactivate secondaries
            await db.knowledgerecords.update_one(
                {"_id": sec["_id"]},
                {
                    "$set": {
                        "status": "merged",
                        "mergedInto": str(primary["_id"]),
                        "updatedAt": datetime.now(timezone.utc),
                    }
                },
            )

            # Audit merge
            await db.knowledgeaudits.insert_one(
                {
                    "recordId": str(sec["_id"]),
                    "action": "merge",
                    "userId": req.user_id,
                    "instituteId": req.institute_id,
                    "reason": f"Merged into {primary['_id']}",
                    "timestamp": datetime.now(timezone.utc),
                }
            )

        return KnowledgeResponse(
            success=True,
            message="Successfully merged records",
            records_processed=len(secondaries),
            processing_time_ms=int((time.time() - start_time) * 1000),
        )


class KnowledgeHistoryEngine:
    @staticmethod
    async def get_history(record_id: str) -> KnowledgeHistoryResponse:
        start_time = time.time()
        db = get_db()

        cursor = db.knowledgeaudits.find({"recordId": record_id}).sort("timestamp", -1)
        audits = await cursor.to_list(length=100)

        history = []
        for a in audits:
            history.append(
                KnowledgeVersion(
                    version_id=str(a["_id"]),
                    timestamp=a.get("timestamp", datetime.now(timezone.utc)),
                    user_id=a.get("userId", ""),
                    old_value=a.get("oldValue"),
                    new_value=a.get("newValue"),
                    reason=a.get("reason", "Update"),
                )
            )

        return KnowledgeHistoryResponse(
            success=True,
            record_id=record_id,
            history=history,
            processing_time_ms=int((time.time() - start_time) * 1000),
        )


class RollbackEngine:
    @staticmethod
    async def rollback(req: KnowledgeRollbackRequest) -> KnowledgeResponse:
        start_time = time.time()
        db = get_db()

        try:
            audit_id = ObjectId(req.version_id)
            record_id = ObjectId(req.record_id)
        except:
            return KnowledgeResponse(
                success=False,
                message="Invalid ID format",
                processing_time_ms=int((time.time() - start_time) * 1000),
            )

        audit = await db.knowledgeaudits.find_one({"_id": audit_id})
        if not audit:
            return KnowledgeResponse(
                success=False,
                message="Version not found",
                processing_time_ms=int((time.time() - start_time) * 1000),
            )

        old_val = audit.get("oldValue")
        if old_val is None:
            return KnowledgeResponse(
                success=False,
                message="Cannot rollback to empty initial state",
                processing_time_ms=int((time.time() - start_time) * 1000),
            )

        record = await db.knowledgerecords.find_one({"_id": record_id})
        current_val = record.get("value") if record else None

        await db.knowledgerecords.update_one(
            {"_id": record_id},
            {"$set": {"value": old_val, "updatedAt": datetime.now(timezone.utc)}},
        )

        await db.knowledgeaudits.insert_one(
            {
                "recordId": str(record_id),
                "action": "rollback",
                "userId": req.user_id,
                "instituteId": req.institute_id,
                "oldValue": current_val,
                "newValue": old_val,
                "reason": f"Rollback to version {req.version_id}",
                "timestamp": datetime.now(timezone.utc),
            }
        )

        return KnowledgeResponse(
            success=True,
            message="Rollback successful",
            records_processed=1,
            processing_time_ms=int((time.time() - start_time) * 1000),
        )


class KnowledgeStatisticsEngine:
    @staticmethod
    async def get_stats(institute_id: str) -> KnowledgeStatsResponse:
        start_time = time.time()
        db = get_db()

        total_records = await db.knowledgerecords.count_documents(
            {"instituteId": institute_id, "status": "active"}
        )
        total_versions = await db.knowledgeaudits.count_documents(
            {"instituteId": institute_id}
        )

        # approximate recent updates (last 7 days)
        # without complex date manipulation, we assume a simple count for demo
        recent_updates = await db.knowledgeaudits.count_documents(
            {
                "instituteId": institute_id,
                "action": {"$in": ["update", "create", "learn"]},
            }
        )

        return KnowledgeStatsResponse(
            success=True,
            total_records=total_records,
            total_versions=total_versions,
            recent_updates=recent_updates,
            processing_time_ms=int((time.time() - start_time) * 1000),
        )


class KnowledgeLearningEngine:
    @staticmethod
    async def process_learning(req: KnowledgeLearnRequest) -> KnowledgeResponse:
        start_time = time.time()
        db = get_db()

        processed = 0
        warnings = []
        errors = []

        for entry in req.entries:
            if not entry.value or entry.confidence < 50:
                warnings.append(
                    f"Skipped low confidence or empty entry for {entry.field_name}"
                )
                continue

            standard_key = (
                entry.field_name
            )  # Assuming field_name is already standardized by frontend/gateway

            duplicates = await DuplicateDetectionEngine.find_duplicates(
                db, req.user_id, req.institute_id, standard_key, entry.value
            )

            if duplicates:
                warnings.append(
                    f"Skipped duplicate value '{entry.value}' for {entry.field_name}"
                )
                continue

            # Find existing active record
            existing = await db.knowledgerecords.find_one(
                {
                    "userId": req.user_id,
                    "instituteId": req.institute_id,
                    "standardKey": standard_key,
                    "status": "active",
                }
            )

            if existing:
                if existing.get("value") == entry.value:
                    continue  # No change

                old_val = existing.get("value")

                await db.knowledgerecords.update_one(
                    {"_id": existing["_id"]},
                    {
                        "$set": {
                            "value": entry.value,
                            "updatedAt": datetime.now(timezone.utc),
                            "confidence": entry.confidence,
                            "source": entry.source,
                        }
                    },
                )

                await db.knowledgeaudits.insert_one(
                    {
                        "recordId": str(existing["_id"]),
                        "action": "update",
                        "userId": req.user_id,
                        "instituteId": req.institute_id,
                        "oldValue": old_val,
                        "newValue": entry.value,
                        "reason": "Learned from user confirmation",
                        "confidence": entry.confidence,
                        "timestamp": datetime.now(timezone.utc),
                    }
                )
                processed += 1
            else:
                res = await db.knowledgerecords.insert_one(
                    {
                        "userId": req.user_id,
                        "instituteId": req.institute_id,
                        "standardKey": standard_key,
                        "fieldName": entry.field_name,
                        "value": entry.value,
                        "confidence": entry.confidence,
                        "source": entry.source,
                        "status": "active",
                        "createdAt": datetime.now(timezone.utc),
                        "updatedAt": datetime.now(timezone.utc),
                    }
                )

                await db.knowledgeaudits.insert_one(
                    {
                        "recordId": str(res.inserted_id),
                        "action": "create",
                        "userId": req.user_id,
                        "instituteId": req.institute_id,
                        "oldValue": None,
                        "newValue": entry.value,
                        "reason": "Learned new knowledge",
                        "confidence": entry.confidence,
                        "timestamp": datetime.now(timezone.utc),
                    }
                )
                processed += 1

        return KnowledgeResponse(
            success=True,
            message="Learning completed",
            records_processed=processed,
            warnings=warnings,
            errors=errors,
            processing_time_ms=int((time.time() - start_time) * 1000),
        )
