"""
ModuleGenerationStage — Phase 3: Enterprise 1:1 Section→Module Mapper
======================================================================
This stage is the authoritative module builder. It converts the
DocumentNode hierarchy into a list of complete, self-contained
module dicts stored in context.global_metadata["generated_modules"].

Phase 3 contracts:
  - One MODULE node → exactly one module dict. Never collapsed, never merged.
  - Every field carries: name, label, type, required, options, standardKey,
    semanticRole, inferredOptions, sourceRef, confidence.
  - Module enrichment via SemanticClassifier: category, icon, roleAccess,
    semanticTags.
  - Field ordering: preserved by source_ref.colIndex from original document.
  - context.fields / context.modules retain their previous meaning for
    backward-compat. "generated_modules" is the Phase 3 authoritative output.
"""

import re
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult
from app.services.knowledge.alias_engine import AliasEngine
from app.services.intelligence.semantic_classifier import SemanticClassifier

logger = logging.getLogger("ai_backend.pipeline.stages.module_gen")

AUTO_LEARN_CONFIDENCE_THRESHOLD = 0.80  # Use 0–1 scale (node.confidence)

ALLOWED_FIELD_TYPES = {
    "text", "number", "date", "time", "month", "url", "textarea",
    "select", "email", "file", "checklist", "year", "phone", "checkbox",
    "radio", "signature", "table", "section", "richtext",
}


class ModuleGenerationStage(PipelineStage):
    """
    Stage 13: Converts COLLECTION→MODULE→FORM→SECTION→FIELD tree into
    the Phase 3 authoritative module list.

    Each MODULE node produces exactly one entry in generated_modules[].
    """

    @property
    def stage_name(self) -> str:
        return "ModuleGeneration"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.success = False
            result.errors.append("No root node available for module generation.")
            return context

        # ── Clear legacy arrays (still populated for backward compat) ────────
        context.collections = []
        context.modules = []
        context.forms = []
        context.sections = []
        context.fields = []

        # ── Phase 3: Build authoritative generated_modules list ───────────────
        generated_modules = []

        root = context.root_node
        if root.node_type != "COLLECTION":
            result.errors.append(
                f"Expected COLLECTION at root, got: {root.node_type}. "
                "Run HierarchyConstruction before ModuleGeneration."
            )
            result.success = False
            return context

        # Rename collection if it's still the generic default
        if root.text == "Main Collection" and context.file_name:
            root.text = context.file_name.rsplit(".", 1)[0].replace("_", " ").title()

        # ── Backward-compat flat arrays ────────────────────────────────────
        self._flatten_hierarchy(root, context)

        # ── Phase 3: Walk MODULE nodes and build self-contained dicts ─────────
        for module_node in root.children:
            if module_node.node_type != "MODULE":
                continue

            module_dict = self._build_module_dict(module_node, context)
            generated_modules.append(module_dict)

        # ── Dynamic collection naming fallback ────────────────────────────────
        if context.collections and context.collections[0]["name"] == "Main Collection":
            context.collections[0]["name"] = (
                context.file_name.split(".")[0].replace("_", " ").title()
            )

        # ── Validate overall output ────────────────────────────────────────────
        if not generated_modules:
            result.errors.append("ModuleGeneration produced 0 modules.")
            result.success = False

        if not context.fields:
            result.warnings.append("Module generated but contains 0 fields total.")

        # ── Auto-learn high-confidence fields ────────────────────────────────
        auto_learn_candidates = []
        for mod in generated_modules:
            for field in mod.get("fields", []):
                conf = field.get("confidence", 0)
                if isinstance(conf, (int, float)) and conf >= (AUTO_LEARN_CONFIDENCE_THRESHOLD * 100):
                    if field.get("name"):
                        auto_learn_candidates.append({
                            **field,
                            "standardKey": field.get("standardKey") or AliasEngine.resolve(
                                field.get("label", field.get("name", ""))
                            ),
                            "moduleName": mod.get("name", ""),
                        })

        if auto_learn_candidates:
            context.global_metadata["auto_learn_candidates"] = auto_learn_candidates

        # ── Store authoritative output ─────────────────────────────────────────
        context.global_metadata["generated_modules"] = generated_modules

        logger.info(
            f"ModuleGeneration: {len(generated_modules)} modules produced. "
            f"Fields: {len(context.fields)}. "
            f"Auto-learn candidates: {len(auto_learn_candidates)}."
        )

        result.metadata["generated_counts"] = {
            "modules": len(generated_modules),
            "fields": len(context.fields),
            "autoLearnCandidates": len(auto_learn_candidates),
        }

        return context

    def _build_module_dict(
        self, module_node: DocumentNode, context: PipelineContext
    ) -> dict:
        """
        Convert a MODULE DocumentNode subtree into a complete module dict.
        Enforces: one MODULE → one dict. All fields from FORM→SECTION→FIELD
        are collected and semantically enriched.
        """
        # ── Collect all FIELD nodes from the subtree ─────────────────────────
        raw_fields = []
        self._collect_fields(module_node, raw_fields)

        # ── Semantic enrichment per field ────────────────────────────────────
        enriched_fields = []
        seen_names: set = set()

        for f in raw_fields:
            label = (f.get("label") or f.get("name", "")).strip()
            name = (f.get("name") or "").strip()
            current_type = (f.get("type") or "text").strip()
            source_ref = f.get("sourceRef", {})
            sample_values = f.get("sampleValues", [])

            # Resolve standardKey via AliasEngine
            std_key = AliasEngine.resolve(label.lower()) if label else name

            # Semantic tagging — now passes data values for smarter type inference
            tagging = SemanticClassifier.tag_field(
                label=label,
                name=name,
                current_type=current_type,
                data_values=sample_values,
            )

            # Merge type: use AI-detected if field_type is generic
            final_type = tagging["fieldType"] if current_type in ("text", "") else current_type
            if final_type not in ALLOWED_FIELD_TYPES:
                final_type = "text"

            # Build unique name
            safe_name = _to_snake_case(label or name) or "field"
            original_safe_name = safe_name
            counter = 1
            while safe_name in seen_names:
                safe_name = f"{original_safe_name}_{counter}"
                counter += 1
            seen_names.add(safe_name)

            enriched_fields.append({
                "name": safe_name,
                "label": label or name,
                "type": final_type,
                "required": bool(f.get("required", False) or ("*" in label)),
                "options": f.get("options") or tagging.get("inferredOptions") or [],
                "standardKey": tagging["standardKey"] or std_key,
                "semanticRole": tagging["semanticRole"],
                "inferredOptions": tagging.get("inferredOptions", []),
                "sourceRef": source_ref,
                "confidence": round(f.get("confidence", 80.0), 1),
                # Smart Data Preservation: actual cell values from the imported file
                "sampleValues": sample_values,
            })

        # ── Semantic module classification ────────────────────────────────────
        module_meta = SemanticClassifier.classify_module(
            module_name=module_node.text,
            fields=enriched_fields,
        )

        # ── Build module source_ref ────────────────────────────────────────────
        module_source_ref = module_node.source_ref or {}

        return {
            "id": module_node.node_id,
            "name": module_node.text.strip() or "Unnamed Module",
            "icon": module_meta["icon"],
            "category": module_meta["category"],
            "roleAccess": module_meta["roleAccess"],
            "semanticTags": module_meta["semanticTags"],
            "fields": enriched_fields,
            "sourceRef": module_source_ref,
            "confidence": round(module_node.confidence, 3),
            # Smart Data Preservation: full imported record rows
            "importedRecords": module_node.metadata.get("importedRecords", []),
            "hasImportedData": len(module_node.metadata.get("importedRecords", [])) > 0,
            "metadata": {
                "sourceSheet": module_node.metadata.get("sourceSheet", ""),
                "originalTitle": module_node.metadata.get("originalTitle", module_node.text),
                "sectionIndex": module_node.metadata.get("sectionIndex", 0),
                "generatedByPipeline": "enterprise_p3",
            },
            "qualityIssues": [],  # Populated by QAValidatorStage
            "qualityScore": 100,  # Overwritten by QAValidatorStage
        }

    def _collect_fields(self, node: DocumentNode, fields: list):
        """DFS to collect all FIELD nodes in subtree order (preserves document order)."""
        if node.node_type == "FIELD":
            fields.append({
                "name": _to_snake_case(node.text.replace(":", "").strip()),
                "label": node.text.replace(":", "").strip(),
                "type": node.metadata.get("fieldType", "text"),
                "required": node.metadata.get("required", False),
                "options": [],
                "sampleValues": node.metadata.get("sampleValues", []),
                "sourceRef": node.source_ref or {},
                "confidence": round(node.confidence * 100, 1),
            })
        for child in node.children:
            self._collect_fields(child, fields)

    def _flatten_hierarchy(self, node: DocumentNode, context: PipelineContext, order: int = 1):
        """Populate legacy context arrays for backward compatibility."""
        entity = {
            "id": node.node_id,
            "name": node.text.strip(),
            "order": order,
            "metadata": node.metadata,
            "confidence": round(node.confidence, 3),
        }
        if node.source_ref:
            entity["sourceRef"] = node.source_ref

        parent_id = node.metadata.get("parent_id")
        if parent_id:
            entity["parent_id"] = parent_id

        if node.node_type == "COLLECTION":
            context.collections.append(entity)
        elif node.node_type == "MODULE":
            context.modules.append(entity)
        elif node.node_type == "FORM":
            context.forms.append(entity)
        elif node.node_type == "SECTION":
            context.sections.append(entity)
        elif node.node_type == "FIELD":
            entity["type"] = node.metadata.get("fieldType", "text")
            entity["required"] = node.metadata.get("required", False)
            context.fields.append(entity)

        for i, child in enumerate(node.children):
            self._flatten_hierarchy(child, context, order=i + 1)


def _to_snake_case(text: str) -> str:
    """Convert any label to safe snake_case field name."""
    if not text:
        return "field"
    cleaned = re.sub(r"[^a-zA-Z0-9\s]", " ", text.strip().lower())
    cleaned = re.sub(r"\s+", "_", cleaned.strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")[:40]
    return cleaned or "field"