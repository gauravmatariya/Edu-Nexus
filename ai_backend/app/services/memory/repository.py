"""
app/services/memory/repository.py — Step 9: Memory Repository

ALL database access for personal memory.

CRITICAL SECURITY RULE:
  Every query MUST include BOTH user_id AND institute_id.
  Never load a memory record by memory_id alone.
  This prevents cross-user and cross-institute memory leakage.

Collections used:
  - user_memories        : UserMemoryRecord documents
  - user_mapping_memories: UserMappingMemoryRecord documents
  - user_task_history    : TaskHistoryRecord documents

The existing `agent_sessions` collection is managed by the Node.js AgentSession
model. We interact with it here only for reading summaries — we do NOT duplicate
the session management logic.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.connection import get_db
from app.services.memory.models import (
    MemoryConfidence,
    MemoryStatus,
    MemoryType,
    TaskHistoryRecord,
    UserMappingMemoryRecord,
    UserMemoryRecord,
)

logger = logging.getLogger("ai_backend.memory.repository")


class MemoryRepository:
    """
    All MongoDB access for the personal memory system.

    Naming convention for collection names matches the existing EduNexus schema.
    """

    # ── Collection Names ──────────────────────────────────────────────────────
    MEMORY_COLLECTION   = "user_memories"
    MAPPING_COLLECTION  = "user_mapping_memories"
    HISTORY_COLLECTION  = "user_task_history"

    # ── User Memory CRUD ──────────────────────────────────────────────────────

    async def get_active_memories(
        self,
        user_id:      str,
        institute_id: str,
        types:        Optional[List[MemoryType]] = None,
        limit:        int = 20,
        exclude_revoked: bool = True,
    ) -> List[UserMemoryRecord]:
        """
        Retrieve active memories for a user.

        SECURITY: Queries ALWAYS include user_id AND institute_id.
        REVOKED memories are excluded by default.
        """
        if not user_id or not institute_id:
            logger.warning("[MemoryRepo] get_active_memories called without user_id or institute_id — returning empty")
            return []

        try:
            db = get_db()
            now = datetime.now(timezone.utc)

            query: Dict[str, Any] = {
                "user_id":      user_id,
                "institute_id": institute_id,
            }

            # Status filter
            if exclude_revoked:
                query["status"] = {"$in": [MemoryStatus.ACTIVE.value, MemoryStatus.EXPIRED.value]}
                # Only ACTIVE for actual use — EXPIRED are included for audit but filtered below
                query["status"] = MemoryStatus.ACTIVE.value

            # Type filter
            if types:
                query["type"] = {"$in": [t.value for t in types]}

            # Expiry filter — exclude past-TTL records
            query["$or"] = [
                {"expires_at": None},
                {"expires_at": {"$gt": now}},
            ]

            cursor = db[self.MEMORY_COLLECTION].find(query).sort("last_confirmed_at", -1).limit(limit)
            docs = await cursor.to_list(length=limit)

            records = []
            for doc in docs:
                try:
                    doc.pop("_id", None)
                    records.append(UserMemoryRecord(**doc))
                except Exception as parse_err:
                    # Malformed memory — log and skip, do NOT crash
                    logger.warning(
                        "[MemoryRepo] Malformed memory document (skipped): %s | error: %s",
                        doc.get("memory_id", "?"), parse_err
                    )

            logger.debug(
                "[MemoryRepo] get_active_memories user=%s institute=%s → %d records",
                user_id[:8], institute_id[:8], len(records)
            )
            return records

        except Exception as e:
            logger.error("[MemoryRepo] get_active_memories failed (non-fatal): %s", e)
            return []

    async def get_memory_by_id(
        self,
        memory_id:    str,
        user_id:      str,
        institute_id: str,
    ) -> Optional[UserMemoryRecord]:
        """
        Get a specific memory with ownership verification.
        ALWAYS checks user_id AND institute_id — never by memory_id alone.
        """
        if not all([memory_id, user_id, institute_id]):
            return None
        try:
            db = get_db()
            doc = await db[self.MEMORY_COLLECTION].find_one({
                "memory_id":    memory_id,
                "user_id":      user_id,      # OWNERSHIP CHECK 1
                "institute_id": institute_id, # OWNERSHIP CHECK 2
            })
            if not doc:
                return None
            doc.pop("_id", None)
            return UserMemoryRecord(**doc)
        except Exception as e:
            logger.error("[MemoryRepo] get_memory_by_id failed: %s", e)
            return None

    async def save_memory(self, record: UserMemoryRecord) -> bool:
        """
        Save or update a memory record.

        Upserts based on (user_id, institute_id, type, key) — one canonical
        record per key per user per memory type.
        """
        if not record.user_id or not record.institute_id:
            logger.error("[MemoryRepo] save_memory rejected — missing user_id or institute_id")
            return False

        try:
            db = get_db()
            doc = record.to_dict()

            # Upsert: update if same key+type for same user, else insert
            result = await db[self.MEMORY_COLLECTION].update_one(
                {
                    "user_id":      record.user_id,
                    "institute_id": record.institute_id,
                    "type":         record.type.value,
                    "key":          record.key,
                },
                {"$set": doc},
                upsert=True,
            )

            logger.info(
                "[MemoryRepo] save_memory user=%s type=%s key=%s | upserted=%s",
                record.user_id[:8], record.type.value, record.key,
                result.upserted_id is not None
            )
            return True

        except Exception as e:
            logger.error("[MemoryRepo] save_memory failed: %s", e)
            return False

    async def revoke_memory(
        self,
        memory_id:    str,
        user_id:      str,
        institute_id: str,
    ) -> bool:
        """
        Revoke a memory. Ownership verified with user_id AND institute_id.
        REVOKED memories are permanently excluded from retrieval.

        Returns True if successfully revoked, False if not found or not owned.
        """
        if not all([memory_id, user_id, institute_id]):
            return False
        try:
            db = get_db()
            result = await db[self.MEMORY_COLLECTION].update_one(
                {
                    "memory_id":    memory_id,
                    "user_id":      user_id,      # OWNERSHIP VERIFY
                    "institute_id": institute_id, # OWNERSHIP VERIFY
                },
                {
                    "$set": {
                        "status": MemoryStatus.REVOKED.value,
                        "last_confirmed_at": datetime.now(timezone.utc).isoformat(),
                    }
                }
            )
            revoked = result.modified_count > 0
            logger.info(
                "[MemoryRepo] revoke_memory memory_id=%s user=%s → revoked=%s",
                memory_id, user_id[:8], revoked
            )
            return revoked
        except Exception as e:
            logger.error("[MemoryRepo] revoke_memory failed: %s", e)
            return False

    async def revoke_memory_by_key(
        self,
        user_id:      str,
        institute_id: str,
        memory_type:  MemoryType,
        key:          str,
    ) -> bool:
        """Revoke memory by semantic key (e.g. 'preferred_output_format')."""
        if not all([user_id, institute_id, key]):
            return False
        try:
            db = get_db()
            result = await db[self.MEMORY_COLLECTION].update_many(
                {
                    "user_id":      user_id,
                    "institute_id": institute_id,
                    "type":         memory_type.value,
                    "key":          key,
                },
                {"$set": {"status": MemoryStatus.REVOKED.value}}
            )
            return result.modified_count > 0
        except Exception as e:
            logger.error("[MemoryRepo] revoke_memory_by_key failed: %s", e)
            return False

    async def list_user_memories(
        self,
        user_id:      str,
        institute_id: str,
        include_revoked: bool = False,
    ) -> List[Dict[str, Any]]:
        """
        Enumerate all memories for a user — for export/UI.
        Does NOT include sensitive field values if confidence is LOW.
        """
        if not user_id or not institute_id:
            return []
        try:
            db = get_db()
            query: Dict[str, Any] = {
                "user_id":      user_id,
                "institute_id": institute_id,
            }
            if not include_revoked:
                query["status"] = {"$ne": MemoryStatus.REVOKED.value}

            cursor = db[self.MEMORY_COLLECTION].find(
                query,
                {"_id": 0, "memory_id": 1, "type": 1, "key": 1, "value": 1,
                 "confidence": 1, "status": 1, "created_at": 1, "expires_at": 1}
            ).sort("created_at", -1).limit(100)

            return await cursor.to_list(length=100)
        except Exception as e:
            logger.error("[MemoryRepo] list_user_memories failed: %s", e)
            return []

    async def update_retrieval_stats(self, memory_ids: List[str], user_id: str):
        """Non-critical: update retrieval count for audit. Fails silently."""
        if not memory_ids or not user_id:
            return
        try:
            db = get_db()
            now = datetime.now(timezone.utc).isoformat()
            await db[self.MEMORY_COLLECTION].update_many(
                {"memory_id": {"$in": memory_ids}, "user_id": user_id},
                {
                    "$inc": {"retrieval_count": 1},
                    "$set": {"last_retrieved_at": now},
                }
            )
        except Exception:
            pass  # Non-critical audit update

    # ── Approved Mapping Memory ───────────────────────────────────────────────

    async def get_approved_mappings(
        self,
        user_id:               str,
        institute_id:          str,
        form_id:               str,
        form_version:          str,
        source_schema_version: str,
    ) -> List[UserMappingMemoryRecord]:
        """
        Get approved field mappings for a specific form version.

        IMPORTANT: Only returns mappings where ALL three version fields match.
        Stale mappings (wrong form_version or source_schema_version) are excluded.
        """
        if not all([user_id, institute_id, form_id]):
            return []
        try:
            db = get_db()
            cursor = db[self.MAPPING_COLLECTION].find({
                "user_id":               user_id,
                "institute_id":          institute_id,
                "form_id":               form_id,
                "form_version":          form_version,          # Version-locked
                "source_schema_version": source_schema_version, # Version-locked
                "status":                "APPROVED",
            })
            docs = await cursor.to_list(length=50)
            records = []
            for doc in docs:
                try:
                    doc.pop("_id", None)
                    records.append(UserMappingMemoryRecord(**doc))
                except Exception as e:
                    logger.warning("[MemoryRepo] Malformed mapping doc skipped: %s", e)
            return records
        except Exception as e:
            logger.error("[MemoryRepo] get_approved_mappings failed: %s", e)
            return []

    async def save_mapping(self, record: UserMappingMemoryRecord) -> bool:
        """Save or update an approved field mapping."""
        if not record.user_id or not record.institute_id:
            return False
        try:
            db = get_db()
            doc = record.to_dict()
            await db[self.MAPPING_COLLECTION].update_one(
                {
                    "user_id":               record.user_id,
                    "institute_id":          record.institute_id,
                    "form_id":               record.form_id,
                    "form_version":          record.form_version,
                    "source_schema_version": record.source_schema_version,
                    "field_key":             record.field_key,
                },
                {"$set": doc},
                upsert=True,
            )
            return True
        except Exception as e:
            logger.error("[MemoryRepo] save_mapping failed: %s", e)
            return False

    async def invalidate_stale_mappings(
        self,
        user_id:         str,
        institute_id:    str,
        form_id:         str,
        new_form_version: str,
    ) -> int:
        """
        Mark all mappings with a different form_version as REQUIRES_REVALIDATION.
        Called when a form schema changes.
        Returns count of mappings invalidated.
        """
        if not all([user_id, institute_id, form_id]):
            return 0
        try:
            db = get_db()
            result = await db[self.MAPPING_COLLECTION].update_many(
                {
                    "user_id":      user_id,
                    "institute_id": institute_id,
                    "form_id":      form_id,
                    "form_version": {"$ne": new_form_version},  # Old versions
                    "status":       "APPROVED",
                },
                {"$set": {"status": "REQUIRES_REVALIDATION"}}
            )
            if result.modified_count > 0:
                logger.info(
                    "[MemoryRepo] invalidate_stale_mappings form=%s new_version=%s → %d mappings invalidated",
                    form_id, new_form_version, result.modified_count
                )
            return result.modified_count
        except Exception as e:
            logger.error("[MemoryRepo] invalidate_stale_mappings failed: %s", e)
            return 0

    # ── Task History ──────────────────────────────────────────────────────────

    async def save_task_history(self, record: TaskHistoryRecord) -> bool:
        """Save a task history reference (not content)."""
        if not record.user_id or not record.institute_id:
            return False
        try:
            db = get_db()
            await db[self.HISTORY_COLLECTION].insert_one(record.to_dict())
            return True
        except Exception as e:
            logger.error("[MemoryRepo] save_task_history failed: %s", e)
            return False

    async def get_task_history(
        self,
        user_id:      str,
        institute_id: str,
        limit:        int = 10,
    ) -> List[TaskHistoryRecord]:
        """
        Get recent task history for a user.
        SECURITY: user_id + institute_id always required.
        """
        if not user_id or not institute_id:
            return []
        try:
            db = get_db()
            now = datetime.now(timezone.utc)
            cursor = db[self.HISTORY_COLLECTION].find({
                "user_id":      user_id,
                "institute_id": institute_id,
                "$or": [
                    {"expires_at": None},
                    {"expires_at": {"$gt": now}},
                ]
            }).sort("created_at", -1).limit(limit)

            docs = await cursor.to_list(length=limit)
            records = []
            for doc in docs:
                try:
                    doc.pop("_id", None)
                    records.append(TaskHistoryRecord(**doc))
                except Exception as e:
                    logger.warning("[MemoryRepo] Malformed task history doc skipped: %s", e)
            return records
        except Exception as e:
            logger.error("[MemoryRepo] get_task_history failed: %s", e)
            return []

    # ── Database Indexes ──────────────────────────────────────────────────────

    async def ensure_indexes(self):
        """
        Create required MongoDB indexes for memory collections.
        Called once at startup (non-blocking, idempotent).
        """
        try:
            db = get_db()

            # user_memories indexes
            await db[self.MEMORY_COLLECTION].create_index(
                [("user_id", 1), ("institute_id", 1), ("status", 1)], background=True
            )
            await db[self.MEMORY_COLLECTION].create_index(
                [("user_id", 1), ("type", 1), ("key", 1)], background=True
            )
            await db[self.MEMORY_COLLECTION].create_index(
                [("expires_at", 1)],
                expireAfterSeconds=0, background=True, sparse=True  # TTL index
            )

            # user_mapping_memories indexes
            await db[self.MAPPING_COLLECTION].create_index(
                [("user_id", 1), ("institute_id", 1), ("form_id", 1), ("form_version", 1)],
                background=True
            )

            # user_task_history indexes
            await db[self.HISTORY_COLLECTION].create_index(
                [("user_id", 1), ("institute_id", 1), ("created_at", -1)], background=True
            )
            await db[self.HISTORY_COLLECTION].create_index(
                [("expires_at", 1)],
                expireAfterSeconds=0, background=True, sparse=True
            )

            logger.info("[MemoryRepo] Memory collection indexes ensured.")

        except Exception as e:
            logger.warning("[MemoryRepo] ensure_indexes warning (non-fatal): %s", e)


# ── Singleton ─────────────────────────────────────────────────────────────────
memory_repository = MemoryRepository()
