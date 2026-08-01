"""
GovernanceService — Knowledge Versioning, Audit, and Promotion Workflow
========================================================================
Phase 5: Provides an immutable audit trail for every change made to any
piece of institutional knowledge. Supports versioned rollback and a formal
promotion approval workflow.

Collection: inst_governance_log
  Every document is immutable (insert-only). No records are deleted.

Entity types tracked:
  learned_pattern | ontology_mapping | graph_entity | graph_edge |
  module_template | field_definition | validation_rule
"""

import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional

from app.services.knowledge.learning_engine import learning_engine

logger = logging.getLogger("ai_backend.knowledge.governance")

VALID_ENTITY_TYPES = {
    "learned_pattern", "ontology_mapping", "graph_entity",
    "graph_edge", "module_template", "field_definition", "validation_rule",
}

VALID_CHANGE_TYPES = {
    "created", "updated", "promoted", "retracted", "approved",
    "rejected", "rolled_back", "deprecated", "restored",
}


# ── Index Bootstrap ────────────────────────────────────────────────────────────

async def ensure_governance_indexes(db) -> None:
    await db.inst_governance_log.create_index(
        [("instituteId", 1), ("entityId", 1), ("version", -1)],
        background=True,
    )
    await db.inst_governance_log.create_index(
        [("instituteId", 1), ("entityType", 1), ("timestamp", -1)],
        background=True,
    )
    await db.inst_governance_log.create_index(
        [("instituteId", 1), ("actorId", 1)], background=True
    )
    logger.info("Governance indexes ensured.")


# ── GovernanceService ─────────────────────────────────────────────────────────

class GovernanceService:
    """
    Immutable audit log for all institutional knowledge changes.
    Supports full version history retrieval and rollback to any past version.
    """

    # ── Record Change ──────────────────────────────────────────────────────

    async def record_change(
        self,
        db,
        institute_id: str,
        entity_type: str,
        entity_id: str,
        change_type: str,
        before: Optional[Dict[str, Any]],
        after: Optional[Dict[str, Any]],
        actor_id: str,
        comment: str = "",
    ) -> str:
        """
        Record an immutable audit entry for a knowledge change.
        Returns the governance log entry ID.
        """
        if entity_type not in VALID_ENTITY_TYPES:
            raise ValueError(f"Invalid entity_type '{entity_type}'. Valid: {VALID_ENTITY_TYPES}")
        if change_type not in VALID_CHANGE_TYPES:
            raise ValueError(f"Invalid change_type '{change_type}'. Valid: {VALID_CHANGE_TYPES}")

        # Compute next version number
        last_entry = await db.inst_governance_log.find_one(
            {"instituteId": institute_id, "entityId": entity_id},
            sort=[("version", -1)],
        )
        next_version = (last_entry["version"] + 1) if last_entry else 1

        doc = {
            "instituteId": institute_id,
            "entityType": entity_type,
            "entityId": entity_id,
            "changeType": change_type,
            "before": before,
            "after": after,
            "version": next_version,
            "actorId": actor_id,
            "comment": comment,
            "timestamp": datetime.now(timezone.utc),
        }
        result = await db.inst_governance_log.insert_one(doc)
        logger.info(
            f"Governance: [{change_type}] {entity_type} '{entity_id}' "
            f"v{next_version} by '{actor_id}' in {institute_id}"
        )
        return str(result.inserted_id)

    # ── History Retrieval ──────────────────────────────────────────────────

    async def get_history(
        self,
        db,
        institute_id: str,
        entity_type: str,
        entity_id: str,
        limit: int = 50,
    ) -> List[Dict[str, Any]]:
        """Returns the complete version history for an entity, newest first."""
        cursor = db.inst_governance_log.find(
            {"instituteId": institute_id, "entityId": entity_id, "entityType": entity_type},
            {"_id": 0},
        ).sort("version", -1).limit(limit)
        entries = await cursor.to_list(length=limit)
        return [_serialize_entry(e) for e in entries]

    async def get_version(
        self,
        db,
        institute_id: str,
        entity_id: str,
        version: int,
    ) -> Optional[Dict[str, Any]]:
        """Retrieves a specific version of an entity."""
        entry = await db.inst_governance_log.find_one(
            {"instituteId": institute_id, "entityId": entity_id, "version": version},
            {"_id": 0},
        )
        return _serialize_entry(entry) if entry else None

    # ── Rollback ───────────────────────────────────────────────────────────

    async def rollback_to_version(
        self,
        db,
        institute_id: str,
        entity_type: str,
        entity_id: str,
        target_version: int,
        actor_id: str,
        comment: str = "",
    ) -> Dict[str, Any]:
        """
        Restores the entity state to a previous version.
        The rollback itself is recorded as a new immutable governance entry.
        Returns the restored 'after' state.
        """
        target_entry = await self.get_version(db, institute_id, entity_id, target_version)
        if not target_entry:
            raise ValueError(
                f"Version {target_version} not found for entity '{entity_id}'"
            )

        current_entry = await db.inst_governance_log.find_one(
            {"instituteId": institute_id, "entityId": entity_id},
            sort=[("version", -1)],
        )

        restored_state = target_entry.get("after") or target_entry.get("before")

        await self.record_change(
            db=db,
            institute_id=institute_id,
            entity_type=entity_type,
            entity_id=entity_id,
            change_type="rolled_back",
            before=current_entry.get("after") if current_entry else None,
            after=restored_state,
            actor_id=actor_id,
            comment=comment or f"Rolled back to version {target_version}",
        )

        logger.info(
            f"Governance: Rolled back '{entity_id}' to v{target_version} by '{actor_id}'"
        )
        return restored_state or {}

    # ── Promotion Workflow ─────────────────────────────────────────────────

    async def list_pending_promotions(
        self, db, institute_id: str, limit: int = 100
    ) -> List[Dict[str, Any]]:
        """
        Returns all learned patterns awaiting administrator approval.
        These are patterns that met auto-promotion thresholds but have
        not been explicitly confirmed by an admin.
        """
        return await learning_engine.get_pending_patterns(db, institute_id)

    async def approve_promotion(
        self,
        db,
        institute_id: str,
        pattern_key: str,
        actor_id: str,
        comment: str = "",
    ) -> bool:
        """Admin explicitly promotes a learned pattern to production."""
        # Get pattern before
        before = await db.inst_learning_events.find_one(
            {"instituteId": institute_id, "patternKey": pattern_key},
            {"_id": 0},
        )
        if not before:
            return False

        success = await learning_engine.manually_promote(db, institute_id, pattern_key, actor_id)
        if success:
            after = {**before, "promoted": True, "promotedAt": datetime.now(timezone.utc).isoformat()}
            await self.record_change(
                db=db,
                institute_id=institute_id,
                entity_type="learned_pattern",
                entity_id=pattern_key,
                change_type="approved",
                before=before,
                after=after,
                actor_id=actor_id,
                comment=comment or "Manual admin approval",
            )
        return success

    async def reject_promotion(
        self,
        db,
        institute_id: str,
        pattern_key: str,
        actor_id: str,
        comment: str = "",
    ) -> bool:
        """Admin explicitly rejects a learned pattern."""
        before = await db.inst_learning_events.find_one(
            {"instituteId": institute_id, "patternKey": pattern_key},
            {"_id": 0},
        )
        success = await learning_engine.manually_retract(db, institute_id, pattern_key, actor_id)
        if success and before:
            after = {**before, "retracted": True}
            await self.record_change(
                db=db,
                institute_id=institute_id,
                entity_type="learned_pattern",
                entity_id=pattern_key,
                change_type="rejected",
                before=before,
                after=after,
                actor_id=actor_id,
                comment=comment or "Rejected by administrator",
            )
        return success

    # ── Audit Log Queries ──────────────────────────────────────────────────

    async def get_recent_activity(
        self,
        db,
        institute_id: str,
        limit: int = 50,
        entity_type: Optional[str] = None,
        actor_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Returns recent governance activity across all entity types."""
        filt: Dict[str, Any] = {"instituteId": institute_id}
        if entity_type:
            filt["entityType"] = entity_type
        if actor_id:
            filt["actorId"] = actor_id

        cursor = db.inst_governance_log.find(
            filt, {"_id": 0}
        ).sort("timestamp", -1).limit(limit)
        entries = await cursor.to_list(length=limit)
        return [_serialize_entry(e) for e in entries]

    async def get_governance_stats(
        self, db, institute_id: str
    ) -> Dict[str, Any]:
        total = await db.inst_governance_log.count_documents({"instituteId": institute_id})

        pipeline = [
            {"$match": {"instituteId": institute_id}},
            {"$group": {"_id": "$changeType", "count": {"$sum": 1}}},
        ]
        change_counts_raw = await db.inst_governance_log.aggregate(pipeline).to_list(length=20)
        change_counts = {r["_id"]: r["count"] for r in change_counts_raw}

        return {
            "total_governance_events": total,
            "by_change_type": change_counts,
        }


# ── Helpers ────────────────────────────────────────────────────────────────────

def _serialize_entry(entry: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not entry:
        return None
    if "timestamp" in entry and hasattr(entry["timestamp"], "isoformat"):
        entry = {**entry, "timestamp": entry["timestamp"].isoformat()}
    return entry


# ── Singleton ──────────────────────────────────────────────────────────────────
governance_service = GovernanceService()
