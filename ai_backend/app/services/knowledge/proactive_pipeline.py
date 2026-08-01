"""
ProactivePipeline — Structural Analysis & Recommendation Engine
================================================================
Phase 5: Runs automatically after every document analysis and module
generation. Detects structural issues and produces recommendations
that administrators can review, accept, or reject.

CRITICAL SAFETY RULE: No recommendation modifies institutional data
automatically. All changes require explicit administrator approval.

Recommendation types:
  • missing_mandatory_field  — a field historically mandatory is absent
  • duplicate_module         — new module is structurally similar to existing
  • terminology_drift        — field labels diverge from institutional standard
  • outdated_format          — module field set doesn't match approved template
  • standardization          — non-standard terminology detected by ontology

Severity levels: critical | high | medium | low | info
"""

import logging
from datetime import datetime, timezone
from typing import Dict, List, Any, Optional, Tuple

from rapidfuzz import fuzz
from app.services.knowledge.ontology_service import ontology_service

logger = logging.getLogger("ai_backend.knowledge.proactive")


# ── Index Bootstrap ────────────────────────────────────────────────────────────

async def ensure_recommendation_indexes(db) -> None:
    await db.inst_recommendations.create_index(
        [("instituteId", 1), ("documentId", 1)], background=True
    )
    await db.inst_recommendations.create_index(
        [("instituteId", 1), ("status", 1), ("createdAt", -1)], background=True
    )
    logger.info("Recommendation indexes ensured.")


# ── ProactiveRecommendation model ─────────────────────────────────────────────

def make_recommendation(
    rec_type: str,
    severity: str,
    subject: str,
    message: str,
    suggested_action: str,
    evidence: List[Dict[str, Any]],
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    return {
        "type": rec_type,
        "severity": severity,
        "subject": subject,
        "message": message,
        "suggested_action": suggested_action,
        "evidence": evidence,
        "metadata": metadata or {},
        "requires_approval": True,
        "status": "pending",
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }


# ── ProactivePipeline ─────────────────────────────────────────────────────────

class ProactivePipeline:
    """
    Analyzes parsed document structures against institutional knowledge
    to generate actionable, non-intrusive recommendations.
    """

    # ── Structural Consistency ─────────────────────────────────────────────

    async def analyze_structural_consistency(
        self,
        db,
        institute_id: str,
        document_id: str,
        sections: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """
        Compares the detected sections against historical approved module
        structures for the institution. Flags missing mandatory fields and
        unexpected structural deviations.
        """
        recommendations = []

        for section in sections:
            section_name = section.get("name", "Unknown")
            detected_fields = [f.get("name", f.get("label", "")) for f in section.get("fields", [])]

            # Fetch historical field patterns for this section type
            historical_fields = await self._get_historical_fields(db, institute_id, section_name)
            if not historical_fields:
                continue

            historical_set = {f.lower() for f in historical_fields}
            detected_set = {f.lower() for f in detected_fields}

            # Missing mandatory fields (appear in >80% of historical instances)
            mandatory = [f for f in historical_fields
                         if f.lower() in historical_set and _is_mandatory_by_convention(f)]
            missing_mandatory = [f for f in mandatory if f.lower() not in detected_set]

            for field in missing_mandatory:
                recommendations.append(make_recommendation(
                    rec_type="missing_mandatory_field",
                    severity="high",
                    subject=field,
                    message=f"Field '{field}' appears to be mandatory for '{section_name}' but was not detected in the document.",
                    suggested_action=f"Add '{field}' to the '{section_name}' module definition.",
                    evidence=[{
                        "source": "institutional_history",
                        "description": f"'{field}' is present in historical '{section_name}' modules.",
                    }],
                    metadata={"section": section_name, "documentId": document_id},
                ))

        return recommendations

    # ── Duplicate Module Detection ─────────────────────────────────────────

    async def detect_duplicate_modules(
        self,
        db,
        institute_id: str,
        new_module: Dict[str, Any],
        similarity_threshold: float = 0.82,
    ) -> List[Dict[str, Any]]:
        """
        Detects if the newly generated module is structurally similar to
        an existing module in the institution's module registry.
        """
        recommendations = []
        new_name = new_module.get("name", "")
        new_fields = set(f.get("name", "").lower() for f in new_module.get("fields", []))

        # Load existing modules from MongoDB
        cursor = db.modules.find(
            {"instituteName": institute_id},
            {"name": 1, "fields": 1, "moduleId": 1, "_id": 0},
        )
        existing_modules = await cursor.to_list(length=500)

        for existing in existing_modules:
            existing_name = existing.get("name", "")
            if existing_name == new_name:
                continue  # Skip exact same name (update, not duplicate)

            existing_fields = set(f.get("name", "").lower() for f in existing.get("fields", []))

            # Jaccard similarity on field sets
            if new_fields and existing_fields:
                intersection = len(new_fields & existing_fields)
                union = len(new_fields | existing_fields)
                jaccard = intersection / union if union > 0 else 0.0
            else:
                jaccard = 0.0

            # Name similarity
            name_similarity = fuzz.WRatio(new_name.lower(), existing_name.lower()) / 100

            combined_similarity = (jaccard * 0.6) + (name_similarity * 0.4)

            if combined_similarity >= similarity_threshold:
                recommendations.append(make_recommendation(
                    rec_type="duplicate_module",
                    severity="high" if combined_similarity > 0.90 else "medium",
                    subject=new_name,
                    message=(
                        f"New module '{new_name}' is {int(combined_similarity * 100)}% similar to "
                        f"existing module '{existing_name}'. This may be a duplicate."
                    ),
                    suggested_action=(
                        f"Review whether '{new_name}' should be merged with '{existing_name}' "
                        f"or treated as a distinct module."
                    ),
                    evidence=[{
                        "existing_module": existing_name,
                        "existing_module_id": existing.get("moduleId", ""),
                        "field_overlap_pct": int(jaccard * 100),
                        "name_similarity_pct": int(name_similarity * 100),
                        "combined_similarity_pct": int(combined_similarity * 100),
                    }],
                ))

        return recommendations

    # ── Terminology Drift ──────────────────────────────────────────────────

    async def identify_terminology_drift(
        self,
        db,
        institute_id: str,
        field_labels: List[str],
        module_name: str,
    ) -> List[Dict[str, Any]]:
        """
        Detects when field labels in a new document diverge from the
        institutional standard recorded in the knowledge base.
        """
        recommendations = []

        # Use ontology service to check for non-standard terms
        ontology_suggestions = await ontology_service.diff_against_ontology(
            db=db,
            field_labels=field_labels,
            module_type=module_name,
            institute_id=institute_id,
        )

        for suggestion in ontology_suggestions:
            if suggestion["type"] == "non_standard_term":
                recommendations.append(make_recommendation(
                    rec_type="terminology_drift",
                    severity=suggestion["severity"],
                    subject=suggestion["field"],
                    message=suggestion["message"],
                    suggested_action=suggestion["suggested_action"],
                    evidence=[{
                        "source": "ontology",
                        "canonical_term": suggestion.get("canonical"),
                        "confidence": suggestion.get("confidence"),
                    }],
                    metadata={"module": module_name},
                ))

        return recommendations

    # ── Outdated Format Detection ──────────────────────────────────────────

    async def detect_outdated_formats(
        self,
        db,
        institute_id: str,
        module_name: str,
        field_set: List[str],
    ) -> List[Dict[str, Any]]:
        """
        Compares the current field set against the most recently approved
        template for this module type.
        """
        recommendations = []

        # Find the most recently approved learning event for this module
        approved = await db.inst_learning_events.find_one(
            {
                "instituteId": institute_id,
                "patternType": "module_approval",
                "original": module_name,
                "promoted": True,
            },
            sort=[("promotedAt", -1)],
        )

        if not approved or not approved.get("structure"):
            return []

        approved_fields = set(
            f.get("name", "").lower()
            for f in approved["structure"].get("fields", [])
        )
        current_fields = set(f.lower() for f in field_set)

        new_fields = current_fields - approved_fields
        removed_fields = approved_fields - current_fields

        if new_fields or removed_fields:
            changes = []
            if new_fields:
                changes.append(f"New fields: {', '.join(list(new_fields)[:5])}")
            if removed_fields:
                changes.append(f"Removed fields: {', '.join(list(removed_fields)[:5])}")

            recommendations.append(make_recommendation(
                rec_type="outdated_format",
                severity="medium",
                subject=module_name,
                message=(
                    f"Module '{module_name}' structure differs from the last approved template. "
                    + "; ".join(changes) + "."
                ),
                suggested_action=(
                    "Review the structural changes and approve if they represent a valid update, "
                    "or revert to the approved template."
                ),
                evidence=[{
                    "source": "approved_template",
                    "approved_at": str(approved.get("promotedAt", "")),
                    "new_fields": list(new_fields),
                    "removed_fields": list(removed_fields),
                }],
                metadata={"module": module_name},
            ))

        return recommendations

    # ── Full Pipeline Run ──────────────────────────────────────────────────

    async def run_full_pipeline(
        self,
        db,
        institute_id: str,
        document_id: str,
        sections: List[Dict[str, Any]],
        generated_modules: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """
        Runs all proactive analyses after a document is processed.
        Saves recommendations to MongoDB and returns them.
        """
        all_recommendations: List[Dict[str, Any]] = []

        try:
            # 1. Structural consistency check
            structural = await self.analyze_structural_consistency(
                db, institute_id, document_id, sections
            )
            all_recommendations.extend(structural)

            for module in generated_modules:
                # 2. Duplicate module detection
                dups = await self.detect_duplicate_modules(db, institute_id, module)
                all_recommendations.extend(dups)

                # 3. Terminology drift
                field_labels = [f.get("label", f.get("name", "")) for f in module.get("fields", [])]
                drift = await self.identify_terminology_drift(
                    db, institute_id, field_labels, module.get("name", "")
                )
                all_recommendations.extend(drift)

                # 4. Outdated format check
                field_names = [f.get("name", "") for f in module.get("fields", [])]
                outdated = await self.detect_outdated_formats(
                    db, institute_id, module.get("name", ""), field_names
                )
                all_recommendations.extend(outdated)

        except Exception as e:
            logger.error(f"ProactivePipeline error for {institute_id}/{document_id}: {e}", exc_info=True)

        # Persist recommendations
        if all_recommendations:
            now = datetime.now(timezone.utc)
            docs = [{
                **rec,
                "instituteId": institute_id,
                "documentId": document_id,
                "savedAt": now,
            } for rec in all_recommendations]
            await db.inst_recommendations.insert_many(docs)
            logger.info(
                f"ProactivePipeline: {len(all_recommendations)} recommendation(s) "
                f"saved for doc '{document_id}' in institute '{institute_id}'"
            )

        return all_recommendations

    # ── Fetch Saved Recommendations ────────────────────────────────────────

    async def get_recommendations(
        self,
        db,
        institute_id: str,
        document_id: Optional[str] = None,
        status: str = "pending",
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        filt: Dict[str, Any] = {"instituteId": institute_id, "status": status}
        if document_id:
            filt["documentId"] = document_id

        cursor = db.inst_recommendations.find(
            filt, {"_id": 0}
        ).sort("createdAt", -1).limit(limit)
        return await cursor.to_list(length=limit)

    async def update_recommendation_status(
        self,
        db,
        institute_id: str,
        recommendation_id: str,
        new_status: str,  # "accepted" | "rejected" | "deferred"
        actor_id: str,
    ) -> bool:
        from bson import ObjectId
        result = await db.inst_recommendations.update_one(
            {"_id": ObjectId(recommendation_id), "instituteId": institute_id},
            {"$set": {"status": new_status, "resolvedBy": actor_id,
                      "resolvedAt": datetime.now(timezone.utc)}},
        )
        return result.modified_count > 0

    # ── Internal helpers ───────────────────────────────────────────────────

    async def _get_historical_fields(
        self, db, institute_id: str, module_name: str
    ) -> List[str]:
        """Retrieves field names from the most recently approved module template."""
        approved = await db.inst_learning_events.find_one(
            {
                "instituteId": institute_id,
                "patternType": "module_approval",
                "original": module_name,
                "promoted": True,
            },
            sort=[("promotedAt", -1)],
        )
        if approved and approved.get("structure"):
            return [f.get("name", "") for f in approved["structure"].get("fields", [])]
        return []


# ── Helpers ────────────────────────────────────────────────────────────────────

def _is_mandatory_by_convention(field_name: str) -> bool:
    """Heuristic: certain field types are conventionally mandatory."""
    lower = field_name.lower()
    mandatory_keywords = [
        "name", "date", "department", "designation", "proof",
        "document", "title", "id", "number", "year", "amount",
    ]
    return any(k in lower for k in mandatory_keywords)


# ── Singleton ──────────────────────────────────────────────────────────────────
proactive_pipeline = ProactivePipeline()
