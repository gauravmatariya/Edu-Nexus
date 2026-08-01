"""
CrossReferenceStage — Cross-Module Relationship Detector
=========================================================
Phase 3: Scans all generated modules for fields sharing the same
institutional standardKey (AliasEngine-resolved). These relationships
are stored as metadata for:
  - Future analytics and reporting
  - Intelligent autofill (avoid duplicate data entry)
  - Institutional intelligence graph

This stage reads context.global_metadata["generated_modules"] and
writes context.global_metadata["crossModuleRelationships"].
"""

from typing import Dict, Any, List
from collections import defaultdict
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, StageResult
from app.services.knowledge.alias_engine import AliasEngine

logger = logging.getLogger("ai_backend.pipeline.stages.cross_ref")

# Institutional "linking" fields — these form relationships when shared
ANCHOR_KEYS: set = {
    "faculty_name", "employee_code", "employee_id", "faculty_id",
    "department", "academic_year", "enrollment_number", "roll_no",
    "student_name", "research_project_id", "project_code",
    "funding_agency", "principal_investigator", "guide",
    "batch_year", "semester", "class", "section",
}


class CrossReferenceStage(PipelineStage):
    """
    Stage: Cross-Module Relationship Detector.

    Reads:
      context.global_metadata["generated_modules"]  (list of module dicts)

    Writes:
      context.global_metadata["crossModuleRelationships"]
        List of {fieldKey, canonicalKey, modules: [{id, name}], type}
    """

    @property
    def stage_name(self) -> str:
        return "CrossReference"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        modules = context.global_metadata.get("generated_modules", [])

        if len(modules) < 2:
            context.global_metadata["crossModuleRelationships"] = []
            return context

        # Build: standardKey → [(moduleId, moduleName)]
        key_to_modules: Dict[str, List[Dict[str, str]]] = defaultdict(list)

        for mod in modules:
            mod_id = mod.get("id", "")
            mod_name = mod.get("name", "")
            for field in mod.get("fields", []):
                raw_label = field.get("label") or field.get("name", "")
                std_key = AliasEngine.resolve(raw_label.lower().strip())
                norm_key = _normalize(std_key)

                key_to_modules[norm_key].append({
                    "moduleId": mod_id,
                    "moduleName": mod_name,
                    "fieldName": field.get("name", ""),
                    "fieldLabel": field.get("label", ""),
                })

        # Emit relationships only for keys appearing in ≥2 modules
        relationships: List[Dict[str, Any]] = []
        seen_pairs: set = set()

        for norm_key, occurrences in key_to_modules.items():
            # Deduplicate: same module appearing twice (different fields) doesn't count
            unique_modules = {o["moduleId"]: o for o in occurrences}
            if len(unique_modules) < 2:
                continue

            # Determine relationship type
            rel_type = "shared_entity" if norm_key in ANCHOR_KEYS else "shared_field"

            # Dedup the relationship set: sort module IDs to form a canonical pair key
            mod_ids = sorted(unique_modules.keys())
            pair_key = norm_key + "||" + "||".join(mod_ids)
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)

            relationships.append({
                "fieldKey": norm_key,
                "type": rel_type,
                "modules": [
                    {
                        "id": m["moduleId"],
                        "name": m["moduleName"],
                        "fieldName": m["fieldName"],
                        "fieldLabel": m["fieldLabel"],
                    }
                    for m in unique_modules.values()
                ],
            })

        # Sort: anchor relationships first, then alphabetical by fieldKey
        relationships.sort(
            key=lambda r: (0 if r["type"] == "shared_entity" else 1, r["fieldKey"])
        )

        context.global_metadata["crossModuleRelationships"] = relationships

        logger.info(
            f"CrossReference: detected {len(relationships)} cross-module relationships "
            f"across {len(modules)} modules."
        )

        return context


def _normalize(text: str) -> str:
    """Convert any text to a minimal snake_case key for comparison."""
    import re
    cleaned = re.sub(r"[^a-z0-9]", "_", text.lower().strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return cleaned[:60]
