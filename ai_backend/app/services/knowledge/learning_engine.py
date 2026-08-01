"""
LearningEngine — Production-Grade Safe Incremental Learning Pipeline
=====================================================================
Phase 5: Replaces the in-memory prototype with full MongoDB persistence.

Design Principles:
  • No learned pattern ever affects production behaviour unless it is:
      (a) promoted automatically after count>=PROMOTION_THRESHOLD and
          avg_confidence>=CONFIDENCE_THRESHOLD, OR
      (b) explicitly approved by an administrator via the Governance API.
  • Promotions can be rolled back. All events are immutable in the DB.
  • Bayesian-style confidence update: each positive feedback increases
    confidence, each negative feedback decreases it.

Collection: inst_learning_events
  Fields: instituteId, patternKey, patternType, original, corrected,
          context, userId, confidence, feedbackCount, promoted,
          promotedAt, retractedAt, createdAt, updatedAt
"""

import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional

logger = logging.getLogger("ai_backend.knowledge.learning")

# ── Configurable Thresholds ────────────────────────────────────────────────────
PROMOTION_THRESHOLD_COUNT = 3         # Minimum feedback events before auto-promotion
PROMOTION_THRESHOLD_CONFIDENCE = 0.75 # Minimum avg_confidence before auto-promotion
BAYESIAN_ALPHA = 0.3                  # Learning rate for confidence updates


# ── Index Bootstrap ────────────────────────────────────────────────────────────

async def ensure_learning_indexes(db) -> None:
    await db.inst_learning_events.create_index(
        [("instituteId", 1), ("patternKey", 1)], background=True
    )
    await db.inst_learning_events.create_index(
        [("instituteId", 1), ("promoted", 1), ("patternType", 1)], background=True
    )
    await db.inst_learning_events.create_index(
        [("instituteId", 1), ("createdAt", -1)], background=True
    )
    logger.info("Learning engine indexes ensured.")


# ── LearningEngine ─────────────────────────────────────────────────────────────

class LearningEngine:
    """
    Captures human feedback (corrections, approvals, rejections) and
    incrementally builds institutional knowledge while enforcing a
    safety gate before any learned rule enters production.
    """

    # ── Capture Events ─────────────────────────────────────────────────────

    async def record_correction(
        self,
        db,
        institute_id: str,
        original_value: str,
        corrected_value: str,
        context: str,
        user_id: str,
        pattern_type: str = "field_rename",
    ) -> str:
        """
        Record a field/value correction by an administrator.
        initial confidence = 0.5 (single correction is uncertain)
        Returns the pattern_key for future reference.
        """
        pattern_key = _make_pattern_key(pattern_type, original_value, corrected_value)
        now = datetime.now(timezone.utc)

        existing = await db.inst_learning_events.find_one(
            {"instituteId": institute_id, "patternKey": pattern_key}
        )

        if existing:
            # Update: Bayesian confidence bump + increment count
            new_confidence = _bayesian_update(existing["confidence"], positive=True)
            new_count = existing.get("feedbackCount", 1) + 1
            await db.inst_learning_events.update_one(
                {"_id": existing["_id"]},
                {
                    "$set": {
                        "confidence": new_confidence,
                        "feedbackCount": new_count,
                        "updatedAt": now,
                        "lastUserId": user_id,
                    }
                },
            )
            await self._check_promotion(db, institute_id, pattern_key, new_confidence, new_count)
            logger.info(f"LearningEngine: Updated correction '{pattern_key}' conf={new_confidence:.2f} count={new_count}")
            return pattern_key
        else:
            doc = {
                "instituteId": institute_id,
                "patternKey": pattern_key,
                "patternType": pattern_type,
                "original": original_value,
                "corrected": corrected_value,
                "context": context,
                "userId": user_id,
                "confidence": 0.5,
                "feedbackCount": 1,
                "promoted": False,
                "retracted": False,
                "createdAt": now,
                "updatedAt": now,
            }
            await db.inst_learning_events.insert_one(doc)
            logger.info(f"LearningEngine: Recorded new correction '{pattern_key}' for {institute_id}")
            return pattern_key

    async def record_approval(
        self,
        db,
        institute_id: str,
        module_name: str,
        structure: Dict[str, Any],
        user_id: str,
    ) -> str:
        """
        Record an explicit module approval. Carries confidence=1.0.
        Immediately marks pattern as promoted (explicit admin approval).
        """
        pattern_key = _make_pattern_key("module_approval", module_name, "approved")
        now = datetime.now(timezone.utc)

        await db.inst_learning_events.update_one(
            {"instituteId": institute_id, "patternKey": pattern_key},
            {
                "$set": {
                    "instituteId": institute_id,
                    "patternKey": pattern_key,
                    "patternType": "module_approval",
                    "original": module_name,
                    "corrected": "approved",
                    "context": "explicit_admin_approval",
                    "userId": user_id,
                    "confidence": 1.0,
                    "feedbackCount": 1,
                    "promoted": True,
                    "promotedAt": now,
                    "retracted": False,
                    "structure": structure,
                    "updatedAt": now,
                },
                "$setOnInsert": {"createdAt": now},
            },
            upsert=True,
        )
        logger.info(f"LearningEngine: Recorded module approval '{module_name}' for {institute_id}")
        return pattern_key

    async def record_rejection(
        self,
        db,
        institute_id: str,
        original_value: str,
        rejected_value: str,
        context: str,
        user_id: str,
        pattern_type: str = "field_rename",
    ) -> str:
        """
        Record a rejection. Reduces confidence and retracts any prior promotion.
        """
        pattern_key = _make_pattern_key(pattern_type, original_value, rejected_value)
        now = datetime.now(timezone.utc)

        existing = await db.inst_learning_events.find_one(
            {"instituteId": institute_id, "patternKey": pattern_key}
        )

        if existing:
            new_confidence = _bayesian_update(existing["confidence"], positive=False)
            new_count = existing.get("feedbackCount", 1) + 1
            update: Dict[str, Any] = {
                "confidence": new_confidence,
                "feedbackCount": new_count,
                "updatedAt": now,
                "lastUserId": user_id,
            }
            # If previously promoted, retract it
            if existing.get("promoted"):
                update["promoted"] = False
                update["retracted"] = True
                update["retractedAt"] = now
                logger.warning(f"LearningEngine: Retracting previously promoted pattern '{pattern_key}'")

            await db.inst_learning_events.update_one(
                {"_id": existing["_id"]}, {"$set": update}
            )
        else:
            await db.inst_learning_events.insert_one({
                "instituteId": institute_id,
                "patternKey": pattern_key,
                "patternType": pattern_type,
                "original": original_value,
                "corrected": rejected_value,
                "context": context,
                "userId": user_id,
                "confidence": 0.1,
                "feedbackCount": 1,
                "promoted": False,
                "retracted": True,
                "createdAt": now,
                "updatedAt": now,
            })

        return pattern_key

    # ── Rule Retrieval (Production-Safe) ───────────────────────────────────

    async def get_applicable_rules(
        self,
        db,
        institute_id: str,
        pattern_type: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Returns ONLY promoted (production-safe) patterns for an institution.
        Never returns pending or retracted patterns.
        """
        filt: Dict[str, Any] = {
            "instituteId": institute_id,
            "promoted": True,
            "retracted": {"$ne": True},
        }
        if pattern_type:
            filt["patternType"] = pattern_type

        cursor = db.inst_learning_events.find(filt, {"_id": 0}).sort("confidence", -1)
        rules = await cursor.to_list(length=500)
        return rules

    async def get_pending_patterns(
        self, db, institute_id: str
    ) -> List[Dict[str, Any]]:
        """Returns patterns that are not yet promoted — for governance review."""
        cursor = db.inst_learning_events.find(
            {
                "instituteId": institute_id,
                "promoted": False,
                "retracted": {"$ne": True},
                "confidence": {"$gt": 0.3},  # Filter out very low-confidence noise
            },
            {"_id": 1, "patternKey": 1, "patternType": 1, "original": 1,
             "corrected": 1, "confidence": 1, "feedbackCount": 1, "createdAt": 1},
        ).sort("feedbackCount", -1)
        return await cursor.to_list(length=200)

    async def manually_promote(
        self, db, institute_id: str, pattern_key: str, actor_id: str
    ) -> bool:
        """Admin explicitly promotes a pending pattern to production."""
        now = datetime.now(timezone.utc)
        result = await db.inst_learning_events.update_one(
            {"instituteId": institute_id, "patternKey": pattern_key, "retracted": {"$ne": True}},
            {"$set": {"promoted": True, "promotedAt": now, "promotedBy": actor_id, "updatedAt": now}},
        )
        return result.modified_count > 0

    async def manually_retract(
        self, db, institute_id: str, pattern_key: str, actor_id: str
    ) -> bool:
        """Admin explicitly retracts a promoted pattern."""
        now = datetime.now(timezone.utc)
        result = await db.inst_learning_events.update_one(
            {"instituteId": institute_id, "patternKey": pattern_key},
            {"$set": {"promoted": False, "retracted": True, "retractedAt": now,
                      "retractedBy": actor_id, "updatedAt": now}},
        )
        return result.modified_count > 0

    # ── Confidence Evolution ────────────────────────────────────────────────

    async def evolve_confidence(
        self,
        db,
        institute_id: str,
        pattern_key: str,
        feedback_polarity: float,  # +1.0 = positive, -1.0 = negative, fractional ok
    ) -> Optional[float]:
        """
        Bayesian-style confidence update on feedback.
        feedback_polarity: +1.0 full positive, -1.0 full negative.
        Returns new confidence or None if pattern not found.
        """
        existing = await db.inst_learning_events.find_one(
            {"instituteId": institute_id, "patternKey": pattern_key}
        )
        if not existing:
            return None

        is_positive = feedback_polarity > 0
        new_confidence = _bayesian_update(existing["confidence"], positive=is_positive, strength=abs(feedback_polarity))
        new_count = existing.get("feedbackCount", 1) + 1
        await db.inst_learning_events.update_one(
            {"_id": existing["_id"]},
            {"$set": {"confidence": new_confidence, "feedbackCount": new_count,
                      "updatedAt": datetime.now(timezone.utc)}},
        )
        await self._check_promotion(db, institute_id, pattern_key, new_confidence, new_count)
        return new_confidence

    # ── Statistics ─────────────────────────────────────────────────────────

    async def get_learning_stats(self, db, institute_id: str) -> Dict[str, Any]:
        total = await db.inst_learning_events.count_documents({"instituteId": institute_id})
        promoted = await db.inst_learning_events.count_documents(
            {"instituteId": institute_id, "promoted": True}
        )
        pending = await db.inst_learning_events.count_documents(
            {"instituteId": institute_id, "promoted": False, "retracted": {"$ne": True}}
        )
        retracted = await db.inst_learning_events.count_documents(
            {"instituteId": institute_id, "retracted": True}
        )
        return {
            "total_events": total,
            "promoted_rules": promoted,
            "pending_patterns": pending,
            "retracted_patterns": retracted,
        }

    # ── Internal: Promotion Check ──────────────────────────────────────────

    async def _check_promotion(
        self, db, institute_id: str, pattern_key: str,
        confidence: float, count: int
    ):
        """Auto-promote if both thresholds are met."""
        if confidence >= PROMOTION_THRESHOLD_CONFIDENCE and count >= PROMOTION_THRESHOLD_COUNT:
            now = datetime.now(timezone.utc)
            result = await db.inst_learning_events.update_one(
                {
                    "instituteId": institute_id,
                    "patternKey": pattern_key,
                    "promoted": False,
                    "retracted": {"$ne": True},
                },
                {"$set": {"promoted": True, "promotedAt": now, "promotedBy": "system_auto"}},
            )
            if result.modified_count:
                logger.info(
                    f"LearningEngine: Auto-promoted '{pattern_key}' "
                    f"(conf={confidence:.2f}, count={count})"
                )


# ── Helpers ────────────────────────────────────────────────────────────────────

def _make_pattern_key(pattern_type: str, original: str, corrected: str) -> str:
    """Deterministic, consistent key for a learning pattern."""
    o = original.lower().strip().replace(" ", "_")[:60]
    c = corrected.lower().strip().replace(" ", "_")[:60]
    return f"{pattern_type}::{o}::{c}"


def _bayesian_update(
    current: float, positive: bool, strength: float = 1.0
) -> float:
    """Simple Bayesian-style confidence update. Clamps to [0.05, 0.99]."""
    delta = BAYESIAN_ALPHA * strength
    if positive:
        new = current + delta * (1.0 - current)
    else:
        new = current - delta * current
    return round(max(0.05, min(0.99, new)), 4)


# ── Singleton ──────────────────────────────────────────────────────────────────
learning_engine = LearningEngine()
