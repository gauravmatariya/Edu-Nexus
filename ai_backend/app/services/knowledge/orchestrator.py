"""
IntelligenceOrchestrator — Central Coordination Engine
=======================================================
Phase 5: Single entry point for all AI intelligence events.
Every document analysis, form submission, module approval, and field
correction flows through this orchestrator, which coordinates all
Phase 5 subsystems transparently.

Responsibilities:
  • on_document_analyzed     — runs proactive pipeline, logs quality, seeds graph
  • on_module_approved       — records approval, updates graph edges, seeds ontology
  • on_field_corrected       — captures correction, checks confidence gate, logs governance
  • on_record_submitted      — feeds knowledge base, duplicate check, quality log
  • on_semantic_feedback     — updates ontology, logs governance
  • on_recommendation_acted  — logs recommendation outcome, updates quality metrics

All methods are async-safe and designed to be called from FastAPI route handlers.
Errors are caught and logged — orchestrator failures never propagate to the user.
"""

import logging
import time
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional

from app.db.connection import get_db
from app.services.knowledge.graph_engine import graph_engine, ENTITY_TYPES
from app.services.knowledge.learning_engine import learning_engine
from app.services.knowledge.ontology_service import ontology_service
from app.services.knowledge.explainability_engine import explainability_engine, ExplainedDecision
from app.services.knowledge.proactive_pipeline import proactive_pipeline
from app.services.knowledge.quality_monitor import quality_monitor
from app.services.knowledge.governance_service import governance_service

logger = logging.getLogger("ai_backend.intelligence.orchestrator")


class IntelligenceOrchestrator:
    """
    Coordinates all Phase 5 intelligence subsystems.
    Designed to be used as a singleton and injected into route handlers.
    """

    # ─────────────────────────────────────────────────────────────────────────
    # Document Lifecycle Events
    # ─────────────────────────────────────────────────────────────────────────

    async def on_document_analyzed(
        self,
        db,
        institute_id: str,
        document_id: str,
        sections: List[Dict[str, Any]],
        generated_modules: List[Dict[str, Any]],
        parsing_accuracy: Optional[float] = None,
        processing_time_ms: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        Called after every document analysis completes.

        Actions:
          1. Seeds the knowledge graph with document and module entities
          2. Runs the full proactive pipeline (structural analysis + recommendations)
          3. Logs quality metrics
          4. Returns enriched metadata (recommendations + graph stats)
        """
        result: Dict[str, Any] = {
            "document_id": document_id,
            "recommendations": [],
            "graph_entities_added": 0,
            "quality_logged": False,
        }

        try:
            t0 = time.monotonic()

            # 1. Seed graph: upsert document entity
            await graph_engine.upsert_entity(
                db=db,
                institute_id=institute_id,
                entity_type="document",
                entity_id=document_id,
                metadata={
                    "sections_count": len(sections),
                    "modules_count": len(generated_modules),
                    "analyzed_at": datetime.now(timezone.utc).isoformat(),
                },
            )
            result["graph_entities_added"] += 1

            # 2. Seed graph: upsert each generated module and link to document
            for mod in generated_modules:
                module_id = mod.get("moduleId") or mod.get("name", "unknown")
                await graph_engine.upsert_entity(
                    db=db,
                    institute_id=institute_id,
                    entity_type="module",
                    entity_id=module_id,
                    metadata={
                        "name": mod.get("name"),
                        "field_count": len(mod.get("fields", [])),
                        "category": mod.get("category"),
                        "source_document": document_id,
                    },
                )
                await graph_engine.add_edge(
                    db=db,
                    institute_id=institute_id,
                    source_id=module_id,
                    target_id=document_id,
                    relationship_type="generated_from",
                    weight=1.0,
                    evidence=f"Module generated from document {document_id}",
                )
                result["graph_entities_added"] += 1

                # Seed field entities
                for field in mod.get("fields", []):
                    field_id = f"{module_id}::{field.get('name', '')}"
                    await graph_engine.upsert_entity(
                        db=db,
                        institute_id=institute_id,
                        entity_type="field",
                        entity_id=field_id,
                        metadata={
                            "name": field.get("name"),
                            "label": field.get("label"),
                            "type": field.get("type"),
                            "required": field.get("required", False),
                            "parent_module": module_id,
                        },
                    )
                    await graph_engine.add_edge(
                        db=db,
                        institute_id=institute_id,
                        source_id=field_id,
                        target_id=module_id,
                        relationship_type="belongs_to",
                        weight=1.0,
                    )
                    result["graph_entities_added"] += 1

            # 3. Run proactive pipeline
            recommendations = await proactive_pipeline.run_full_pipeline(
                db=db,
                institute_id=institute_id,
                document_id=document_id,
                sections=sections,
                generated_modules=generated_modules,
            )
            result["recommendations"] = recommendations

            # 4. Log quality metrics
            if parsing_accuracy is not None:
                await quality_monitor.log_parsing_accuracy(
                    db, institute_id, parsing_accuracy, document_id
                )
                result["quality_logged"] = True

            if processing_time_ms is not None:
                await quality_monitor.log_processing_time(
                    db, institute_id, "document_analysis", processing_time_ms
                )

            elapsed = (time.monotonic() - t0) * 1000
            logger.info(
                f"Orchestrator: on_document_analyzed completed for '{document_id}' "
                f"in {elapsed:.1f}ms — {result['graph_entities_added']} entities, "
                f"{len(recommendations)} recommendations"
            )

        except Exception as e:
            logger.error(
                f"Orchestrator.on_document_analyzed error for '{document_id}': {e}",
                exc_info=True,
            )

        return result

    # ─────────────────────────────────────────────────────────────────────────
    # Module Lifecycle Events
    # ─────────────────────────────────────────────────────────────────────────

    async def on_module_approved(
        self,
        db,
        institute_id: str,
        module: Dict[str, Any],
        actor_id: str,
        comment: str = "",
    ) -> Dict[str, Any]:
        """
        Called when an administrator approves a generated module.

        Actions:
          1. Records approval in learning engine (confidence = 1.0, auto-promoted)
          2. Marks module entity in graph as 'approved'
          3. Creates governance audit entry
          4. Logs quality metric
        """
        result: Dict[str, Any] = {"pattern_key": None, "graph_updated": False}

        try:
            module_name = module.get("name", "Unknown")

            # 1. Record approval in learning engine
            pattern_key = await learning_engine.record_approval(
                db=db,
                institute_id=institute_id,
                module_name=module_name,
                structure=module,
                user_id=actor_id,
            )
            result["pattern_key"] = pattern_key

            # 2. Update graph entity
            module_id = module.get("moduleId") or module_name
            await graph_engine.upsert_entity(
                db=db,
                institute_id=institute_id,
                entity_type="module",
                entity_id=module_id,
                metadata={
                    **module.get("metadata", {}),
                    "approved": True,
                    "approvedBy": actor_id,
                    "approvedAt": datetime.now(timezone.utc).isoformat(),
                },
                actor_id=actor_id,
            )
            result["graph_updated"] = True

            # 3. Governance audit
            await governance_service.record_change(
                db=db,
                institute_id=institute_id,
                entity_type="module_template",
                entity_id=module_id,
                change_type="approved",
                before=None,
                after=module,
                actor_id=actor_id,
                comment=comment or "Module approved by administrator",
            )

            # 4. Quality metric
            await quality_monitor.log_event(
                db, institute_id, "module_generation_accuracy", 1.0,
                {"module_name": module_name, "approved_by": actor_id}
            )

            logger.info(f"Orchestrator: Module '{module_name}' approved by '{actor_id}' in {institute_id}")

        except Exception as e:
            logger.error(f"Orchestrator.on_module_approved error: {e}", exc_info=True)

        return result

    # ─────────────────────────────────────────────────────────────────────────
    # Field Correction Events
    # ─────────────────────────────────────────────────────────────────────────

    async def on_field_corrected(
        self,
        db,
        institute_id: str,
        module_id: str,
        original_field: str,
        corrected_field: str,
        field_type_change: Optional[str] = None,
        actor_id: str = "admin",
    ) -> Dict[str, Any]:
        """
        Called when an administrator renames or modifies a field.

        Actions:
          1. Records correction in learning engine
          2. Checks if confidence gate triggers promotion
          3. Adds graph edge: original field → corrected field (supersedes)
          4. Logs governance audit entry
          5. Logs admin_corrections quality metric
        """
        result: Dict[str, Any] = {
            "pattern_key": None,
            "promoted": False,
            "explanation": None,
        }

        try:
            # 1. Record correction
            pattern_key = await learning_engine.record_correction(
                db=db,
                institute_id=institute_id,
                original_value=original_field,
                corrected_value=corrected_field,
                context=f"module:{module_id}",
                user_id=actor_id,
                pattern_type="field_rename",
            )
            result["pattern_key"] = pattern_key

            # 2. Check if now promoted
            pattern = await db.inst_learning_events.find_one(
                {"instituteId": institute_id, "patternKey": pattern_key},
                {"promoted": 1, "_id": 0},
            )
            result["promoted"] = bool(pattern and pattern.get("promoted"))

            # 3. Graph: add supersedes edge
            orig_entity_id = f"{module_id}::{original_field}"
            corr_entity_id = f"{module_id}::{corrected_field}"

            await graph_engine.upsert_entity(
                db=db,
                institute_id=institute_id,
                entity_type="field",
                entity_id=corr_entity_id,
                metadata={"name": corrected_field, "parent_module": module_id, "corrected_from": original_field},
                actor_id=actor_id,
            )
            await graph_engine.add_edge(
                db=db,
                institute_id=institute_id,
                source_id=corr_entity_id,
                target_id=orig_entity_id,
                relationship_type="supersedes",
                weight=1.0,
                evidence=f"Admin correction by {actor_id}",
                actor_id=actor_id,
            )

            # 4. Governance audit
            await governance_service.record_change(
                db=db,
                institute_id=institute_id,
                entity_type="field_definition",
                entity_id=orig_entity_id,
                change_type="updated",
                before={"name": original_field, "module": module_id},
                after={"name": corrected_field, "module": module_id, "type_change": field_type_change},
                actor_id=actor_id,
                comment=f"Field renamed from '{original_field}' to '{corrected_field}'",
            )

            # 5. Quality metric
            await quality_monitor.log_admin_correction(db, institute_id, original_field)

            # 6. Generate explanation
            explanation = explainability_engine.explain_field_inference(
                field_name=corrected_field,
                inferred_type="admin_corrected",
                matching_patterns=[pattern_key],
                historical_count=1,
            )
            result["explanation"] = explanation.to_dict()

            logger.info(
                f"Orchestrator: Field correction '{original_field}'→'{corrected_field}' "
                f"recorded in {institute_id} (promoted={result['promoted']})"
            )

        except Exception as e:
            logger.error(f"Orchestrator.on_field_corrected error: {e}", exc_info=True)

        return result

    # ─────────────────────────────────────────────────────────────────────────
    # Record Submission Events
    # ─────────────────────────────────────────────────────────────────────────

    async def on_record_submitted(
        self,
        db,
        institute_id: str,
        module_id: str,
        field_values: Dict[str, Any],
        actor_id: str,
        check_duplicates: bool = True,
    ) -> Dict[str, Any]:
        """
        Called when a user submits a data record.

        Actions:
          1. Resolves field labels through ontology (enriched response)
          2. Checks for duplicate values in knowledge base
          3. Seeds knowledge graph with submitted field values
          4. Returns enriched metadata with ontology resolutions + duplicate flags
        """
        result: Dict[str, Any] = {
            "ontology_resolutions": {},
            "duplicate_flags": [],
            "graph_updated": False,
        }

        try:
            # 1. Ontology resolution for each field label
            for field_name in field_values:
                resolved = await ontology_service.resolve(db, field_name, institute_id)
                if resolved["confidence"] >= 0.80:
                    result["ontology_resolutions"][field_name] = resolved

            # 2. Duplicate detection (only for text fields, non-sensitive)
            if check_duplicates:
                from app.services.knowledge.engine import DuplicateDetectionEngine
                for field_name, value in field_values.items():
                    if not isinstance(value, str) or len(str(value).strip()) < 3:
                        continue
                    user_id = actor_id  # Use actor as user scope for deduplication
                    duplicates = await DuplicateDetectionEngine.find_duplicates(
                        db=db,
                        user_id=user_id,
                        institute_id=institute_id,
                        standard_key=field_name,
                        value=value,
                    )
                    if duplicates:
                        explanation = explainability_engine.explain_duplicate_detection(
                            value=str(value),
                            matched_record_id=str(duplicates[0].get("_id", "unknown")),
                            match_type="fuzzy",
                            similarity=0.90,
                        )
                        result["duplicate_flags"].append({
                            "field": field_name,
                            "value": value,
                            "duplicate_count": len(duplicates),
                            "explanation": explanation.to_dict(),
                        })

            # 3. Update graph: link submitted record to module
            record_entity_id = f"record::{module_id}::{actor_id}::{datetime.now(timezone.utc).timestamp():.0f}"
            await graph_engine.upsert_entity(
                db=db,
                institute_id=institute_id,
                entity_type="field",
                entity_id=record_entity_id,
                metadata={
                    "type": "submitted_record",
                    "module_id": module_id,
                    "submitted_by": actor_id,
                    "field_count": len(field_values),
                },
                actor_id=actor_id,
            )
            await graph_engine.add_edge(
                db=db,
                institute_id=institute_id,
                source_id=record_entity_id,
                target_id=module_id,
                relationship_type="belongs_to",
                weight=1.0,
            )
            result["graph_updated"] = True

        except Exception as e:
            logger.error(f"Orchestrator.on_record_submitted error: {e}", exc_info=True)

        return result

    # ─────────────────────────────────────────────────────────────────────────
    # Semantic Feedback Events
    # ─────────────────────────────────────────────────────────────────────────

    async def on_semantic_feedback(
        self,
        db,
        institute_id: str,
        original_term: str,
        canonical_term: str,
        approved: bool,
        actor_id: str,
        comment: str = "",
    ) -> Dict[str, Any]:
        """
        Called when an admin confirms or rejects a term → canonical mapping.
        Updates the institution-specific ontology override and records governance entry.
        """
        result: Dict[str, Any] = {"ontology_updated": False, "governance_logged": False}

        try:
            if approved:
                # Add institution-specific override
                await ontology_service.add_mapping(
                    db=db,
                    institute_id=institute_id,
                    variant=original_term,
                    canonical=canonical_term,
                    approved_by=actor_id,
                    confidence=1.0,
                )
                result["ontology_updated"] = True

                # Record learning correction
                await learning_engine.record_approval(
                    db=db,
                    institute_id=institute_id,
                    module_name=f"ontology::{original_term}",
                    structure={"variant": original_term, "canonical": canonical_term},
                    user_id=actor_id,
                )
            else:
                # Record rejection so this mapping is not re-suggested
                await learning_engine.record_rejection(
                    db=db,
                    institute_id=institute_id,
                    original_value=original_term,
                    rejected_value=canonical_term,
                    context="ontology_feedback",
                    user_id=actor_id,
                    pattern_type="ontology_rejection",
                )

            # Governance audit
            await governance_service.record_change(
                db=db,
                institute_id=institute_id,
                entity_type="ontology_mapping",
                entity_id=f"ontology::{original_term}",
                change_type="approved" if approved else "rejected",
                before={"variant": original_term, "canonical": None},
                after={"variant": original_term, "canonical": canonical_term, "approved": approved},
                actor_id=actor_id,
                comment=comment or ("Ontology mapping approved" if approved else "Ontology mapping rejected"),
            )
            result["governance_logged"] = True

            logger.info(
                f"Orchestrator: Semantic feedback '{original_term}'→'{canonical_term}' "
                f"{'approved' if approved else 'rejected'} by '{actor_id}'"
            )

        except Exception as e:
            logger.error(f"Orchestrator.on_semantic_feedback error: {e}", exc_info=True)

        return result

    # ─────────────────────────────────────────────────────────────────────────
    # Recommendation Feedback Events
    # ─────────────────────────────────────────────────────────────────────────

    async def on_recommendation_acted(
        self,
        db,
        institute_id: str,
        recommendation_id: str,
        accepted: bool,
        actor_id: str,
        recommendation_type: str = "general",
    ) -> Dict[str, Any]:
        """
        Called when an admin accepts or rejects a proactive recommendation.
        Logs outcome to quality monitor and updates recommendation status.
        """
        result: Dict[str, Any] = {"status_updated": False, "quality_logged": False}

        try:
            new_status = "accepted" if accepted else "rejected"
            updated = await proactive_pipeline.update_recommendation_status(
                db=db,
                institute_id=institute_id,
                recommendation_id=recommendation_id,
                new_status=new_status,
                actor_id=actor_id,
            )
            result["status_updated"] = updated

            await quality_monitor.log_recommendation_outcome(
                db=db,
                institute_id=institute_id,
                recommendation_type=recommendation_type,
                accepted=accepted,
            )
            result["quality_logged"] = True

        except Exception as e:
            logger.error(f"Orchestrator.on_recommendation_acted error: {e}", exc_info=True)

        return result

    # ─────────────────────────────────────────────────────────────────────────
    # Startup: Bootstrap Indexes
    # ─────────────────────────────────────────────────────────────────────────

    async def bootstrap_indexes(self, db) -> None:
        """
        Ensures all Phase 5 MongoDB indexes exist.
        Call this during application startup after connect_to_mongo().
        """
        from app.services.knowledge.graph_engine import ensure_graph_indexes
        from app.services.knowledge.learning_engine import ensure_learning_indexes
        from app.services.knowledge.ontology_service import ensure_ontology_indexes
        from app.services.knowledge.quality_monitor import ensure_quality_indexes
        from app.services.knowledge.governance_service import ensure_governance_indexes
        from app.services.knowledge.proactive_pipeline import ensure_recommendation_indexes

        await ensure_graph_indexes(db)
        await ensure_learning_indexes(db)
        await ensure_ontology_indexes(db)
        await ensure_quality_indexes(db)
        await ensure_governance_indexes(db)
        await ensure_recommendation_indexes(db)
        logger.info("IntelligenceOrchestrator: All Phase 5 indexes bootstrapped.")


# ── Singleton ──────────────────────────────────────────────────────────────────
intelligence_orchestrator = IntelligenceOrchestrator()
