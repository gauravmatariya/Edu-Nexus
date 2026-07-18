import time
import uuid
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from bson.objectid import ObjectId
from rapidfuzz import fuzz

from app.database.mongodb import get_db
from app.core.logger import logger
from app.schemas.knowledge_schemas import (
    KnowledgeLearnRequest, KnowledgeMergeRequest, KnowledgeRollbackRequest,
    KnowledgeResponse, KnowledgeStatsResponse, KnowledgeHistoryResponse, KnowledgeVersion
)

class DuplicateDetectionEngine:
    @staticmethod
    async def find_duplicates(db, user_id: str, institute_id: str, standard_key: str, value: Any) -> List[Dict]:
        str_val = str(value).lower().strip()
        cursor = db.knowledgerecords.find({
            "userId": user_id,
            "instituteId": institute_id,
            "standardKey": standard_key,
            "status": "active"
        })
        records = await cursor.to_list(length=None)
        
        duplicates = []
        for r in records:
            existing_val = str(r.get("value", "")).lower().strip()
            if existing_val == str_val:
                duplicates.append(r)
            elif fuzz.WRatio(existing_val, str_val) >= 95:
                duplicates.append(r)
        return duplicates

class KnowledgeMergeEngine:
    @staticmethod
    async def merge(req: KnowledgeMergeRequest) -> KnowledgeResponse:
        start_time = time.time()
        db = get_db()
        
        if len(req.record_ids) < 2:
            return KnowledgeResponse(
                success=False,
                message="Need at least 2 records to merge",
                processing_time_ms=int((time.time() - start_time) * 1000)
            )
            
        object_ids = []
        for rid in req.record_ids:
            try:
                object_ids.append(ObjectId(rid))
            except:
                pass
                
        records = await db.knowledgerecords.find({"_id": {"$in": object_ids}}).to_list(length=None)
        if not records:
            return KnowledgeResponse(
                success=False,
                message="Records not found",
                processing_time_ms=int((time.time() - start_time) * 1000)
            )
            
        # Select primary record (most recently updated)
        records.sort(key=lambda x: x.get("updatedAt", datetime.min.replace(tzinfo=timezone.utc)), reverse=True)
        primary = records[0]
        secondaries = records[1:]
        
        for sec in secondaries:
            # Deactivate secondaries
            await db.knowledgerecords.update_one(
                {"_id": sec["_id"]},
                {"$set": {"status": "merged", "mergedInto": str(primary["_id"]), "updatedAt": datetime.now(timezone.utc)}}
            )
            
            # Audit merge
            await db.knowledgeaudits.insert_one({
                "recordId": str(sec["_id"]),
                "action": "merge",
                "userId": req.user_id,
                "instituteId": req.institute_id,
                "reason": f"Merged into {primary['_id']}",
                "timestamp": datetime.now(timezone.utc)
            })
            
        return KnowledgeResponse(
            success=True,
            message="Successfully merged records",
            records_processed=len(secondaries),
            processing_time_ms=int((time.time() - start_time) * 1000)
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
            history.append(KnowledgeVersion(
                version_id=str(a["_id"]),
                timestamp=a.get("timestamp", datetime.now(timezone.utc)),
                user_id=a.get("userId", ""),
                old_value=a.get("oldValue"),
                new_value=a.get("newValue"),
                reason=a.get("reason", "Update")
            ))
            
        return KnowledgeHistoryResponse(
            success=True,
            record_id=record_id,
            history=history,
            processing_time_ms=int((time.time() - start_time) * 1000)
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
                processing_time_ms=int((time.time() - start_time) * 1000)
            )
            
        audit = await db.knowledgeaudits.find_one({"_id": audit_id})
        if not audit:
            return KnowledgeResponse(
                success=False,
                message="Version not found",
                processing_time_ms=int((time.time() - start_time) * 1000)
            )
            
        old_val = audit.get("oldValue")
        if old_val is None:
            return KnowledgeResponse(
                success=False,
                message="Cannot rollback to empty initial state",
                processing_time_ms=int((time.time() - start_time) * 1000)
            )
            
        record = await db.knowledgerecords.find_one({"_id": record_id})
        current_val = record.get("value") if record else None
        
        await db.knowledgerecords.update_one(
            {"_id": record_id},
            {"$set": {
                "value": old_val,
                "updatedAt": datetime.now(timezone.utc)
            }}
        )
        
        await db.knowledgeaudits.insert_one({
            "recordId": str(record_id),
            "action": "rollback",
            "userId": req.user_id,
            "instituteId": req.institute_id,
            "oldValue": current_val,
            "newValue": old_val,
            "reason": f"Rollback to version {req.version_id}",
            "timestamp": datetime.now(timezone.utc)
        })
        
        return KnowledgeResponse(
            success=True,
            message="Rollback successful",
            records_processed=1,
            processing_time_ms=int((time.time() - start_time) * 1000)
        )

class KnowledgeStatisticsEngine:
    @staticmethod
    async def get_stats(institute_id: str) -> KnowledgeStatsResponse:
        start_time = time.time()
        db = get_db()
        
        total_records = await db.knowledgerecords.count_documents({"instituteId": institute_id, "status": "active"})
        total_versions = await db.knowledgeaudits.count_documents({"instituteId": institute_id})
        
        # approximate recent updates (last 7 days)
        # without complex date manipulation, we assume a simple count for demo
        recent_updates = await db.knowledgeaudits.count_documents({
            "instituteId": institute_id,
            "action": {"$in": ["update", "create", "learn"]}
        })
        
        return KnowledgeStatsResponse(
            success=True,
            total_records=total_records,
            total_versions=total_versions,
            recent_updates=recent_updates,
            processing_time_ms=int((time.time() - start_time) * 1000)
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
                warnings.append(f"Skipped low confidence or empty entry for {entry.field_name}")
                continue
                
            standard_key = entry.field_name # Assuming field_name is already standardized by frontend/gateway
            
            duplicates = await DuplicateDetectionEngine.find_duplicates(
                db, req.user_id, req.institute_id, standard_key, entry.value
            )
            
            if duplicates:
                warnings.append(f"Skipped duplicate value '{entry.value}' for {entry.field_name}")
                continue
                
            # Find existing active record
            existing = await db.knowledgerecords.find_one({
                "userId": req.user_id,
                "instituteId": req.institute_id,
                "standardKey": standard_key,
                "status": "active"
            })
            
            if existing:
                if existing.get("value") == entry.value:
                    continue # No change
                    
                old_val = existing.get("value")
                
                await db.knowledgerecords.update_one(
                    {"_id": existing["_id"]},
                    {"$set": {
                        "value": entry.value,
                        "updatedAt": datetime.now(timezone.utc),
                        "confidence": entry.confidence,
                        "source": entry.source
                    }}
                )
                
                await db.knowledgeaudits.insert_one({
                    "recordId": str(existing["_id"]),
                    "action": "update",
                    "userId": req.user_id,
                    "instituteId": req.institute_id,
                    "oldValue": old_val,
                    "newValue": entry.value,
                    "reason": "Learned from user confirmation",
                    "confidence": entry.confidence,
                    "timestamp": datetime.now(timezone.utc)
                })
                processed += 1
            else:
                res = await db.knowledgerecords.insert_one({
                    "userId": req.user_id,
                    "instituteId": req.institute_id,
                    "standardKey": standard_key,
                    "fieldName": entry.field_name,
                    "value": entry.value,
                    "confidence": entry.confidence,
                    "source": entry.source,
                    "status": "active",
                    "createdAt": datetime.now(timezone.utc),
                    "updatedAt": datetime.now(timezone.utc)
                })
                
                await db.knowledgeaudits.insert_one({
                    "recordId": str(res.inserted_id),
                    "action": "create",
                    "userId": req.user_id,
                    "instituteId": req.institute_id,
                    "oldValue": None,
                    "newValue": entry.value,
                    "reason": "Learned new knowledge",
                    "confidence": entry.confidence,
                    "timestamp": datetime.now(timezone.utc)
                })
                processed += 1
                
        return KnowledgeResponse(
            success=True,
            message="Learning completed",
            records_processed=processed,
            warnings=warnings,
            errors=errors,
            processing_time_ms=int((time.time() - start_time) * 1000)
        )
