"""
app/services/agents/form_agent.py — Form Analysis Agent (Read-Only)

Analyzes form schemas to understand structure, required fields,
and what data sources are needed to populate them.

NO WRITES in Step 6. This is a pure analysis/planning agent.
Actual form filling will be implemented in Step 7 (AutofillAgent).
"""

from __future__ import annotations

import json
import logging
from typing import Any, Dict, List, Set

from app.services.agents.base_agent import BaseAgent
from app.services.agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType
from app.services.ai.provider_registry import ModelCapability

logger = logging.getLogger("ai_backend.agents.form")


class FormAgent(BaseAgent):
    """
    Form Analysis Agent.
    
    Task: Analyze a form schema to identify:
      - Required vs optional fields
      - Fields already populated vs empty
      - Data sources needed to fill missing fields
      - Calculation fields that depend on other fields
    
    Step 6: READ-ONLY. Analysis and planning only.
    Step 7: Will add actual form filling capability.
    """
    
    name = "FormAgent"
    version = "1.0"
    task_types = ["form", "form_analysis", "form_planning"]
    required_model_capabilities = {
        ModelCapability.GENERAL_CHAT,
        ModelCapability.STRUCTURED_OUTPUT,
    }
    preferred_complexity = "moderate"
    prefers_structured_output = True
    prefers_reasoning = True

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": message.purpose})
        
        input_data = message.input_data
        form_schema = input_data.get("form_schema") or input_data.get("schema")
        form_data = input_data.get("form_data") or input_data.get("current_data") or {}
        
        if not form_schema:
            return AgentOutput.failure(
                self.name, ctx.task_id,
                "No form schema provided. Expected 'form_schema' or 'schema' in input_data."
            )
        
        # 1. Analyze schema programmatically (no model needed)
        structural_analysis = self._analyze_schema(form_schema, form_data)
        
        # 2. Use model to understand complex field semantics (budget permitting)
        semantic_insights = {}
        if ctx.budget.can_model_call() and structural_analysis["total_fields"] > 0:
            try:
                semantic_insights = await self._model_analysis(
                    form_schema, form_data, structural_analysis, ctx
                )
            except Exception as e:
                logger.warning(f"[FormAgent] Model analysis skipped: {e}")
        
        # 3. Build output
        findings = self._build_findings(structural_analysis, semantic_insights)
        warnings = self._build_warnings(structural_analysis)
        confidence = self._compute_confidence(structural_analysis)
        
        result_data = {
            **structural_analysis,
            "semantic_insights": semantic_insights,
            "data_sources_needed": self._identify_data_sources(structural_analysis, ctx.agent_context),
        }
        
        ctx.cache_set(f"form_analysis:{message.purpose[:40]}", result_data)
        
        return AgentOutput.success_result(
            agent=self.name,
            task_id=ctx.task_id,
            summary=(
                f"Form analysis complete: {structural_analysis['total_fields']} fields, "
                f"{structural_analysis['empty_required_count']} required fields empty, "
                f"{structural_analysis['populated_count']} populated."
            ),
            data=result_data,
            findings=findings,
            warnings=warnings,
            confidence=confidence,
        )

    def _analyze_schema(self, schema: Any, current_data: Dict) -> Dict[str, Any]:
        """Pure structural analysis — no model needed."""
        if isinstance(schema, str):
            try:
                schema = json.loads(schema)
            except Exception:
                return {"error": "Could not parse schema JSON", "total_fields": 0}
        
        fields = []
        
        if isinstance(schema, dict):
            # Handle JSON Schema style
            if "properties" in schema:
                required_set = set(schema.get("required", []))
                for field_name, field_def in schema.get("properties", {}).items():
                    fields.append({
                        "name": field_name,
                        "type": field_def.get("type", "unknown"),
                        "required": field_name in required_set,
                        "description": field_def.get("description", ""),
                        "enum": field_def.get("enum"),
                        "current_value": current_data.get(field_name),
                        "is_populated": bool(current_data.get(field_name)),
                        "is_calculation": "formula" in field_def or "calculated" in field_def,
                    })
            else:
                # Flat dict schema: each key is a field
                for field_name, field_def in schema.items():
                    if isinstance(field_def, dict):
                        fields.append({
                            "name": field_name,
                            "type": field_def.get("type", "unknown"),
                            "required": field_def.get("required", False),
                            "description": field_def.get("description", ""),
                            "current_value": current_data.get(field_name),
                            "is_populated": bool(current_data.get(field_name)),
                            "is_calculation": field_def.get("calculated", False),
                        })
        elif isinstance(schema, list):
            # List of field defs
            for field_def in schema:
                if isinstance(field_def, dict):
                    name = field_def.get("name") or field_def.get("field") or "unknown"
                    fields.append({
                        "name": name,
                        "type": field_def.get("type", "unknown"),
                        "required": field_def.get("required", False),
                        "description": field_def.get("description", ""),
                        "current_value": current_data.get(name),
                        "is_populated": bool(current_data.get(name)),
                        "is_calculation": field_def.get("calculated", False),
                    })
        
        required_fields = [f for f in fields if f["required"]]
        optional_fields = [f for f in fields if not f["required"]]
        populated_fields = [f for f in fields if f["is_populated"]]
        empty_required = [f for f in required_fields if not f["is_populated"]]
        calculation_fields = [f for f in fields if f.get("is_calculation")]
        
        return {
            "total_fields": len(fields),
            "required_count": len(required_fields),
            "optional_count": len(optional_fields),
            "populated_count": len(populated_fields),
            "empty_required_count": len(empty_required),
            "calculation_field_count": len(calculation_fields),
            "completion_pct": round(len(populated_fields) / max(len(fields), 1) * 100, 1),
            "required_completion_pct": round(
                (len(required_fields) - len(empty_required)) / max(len(required_fields), 1) * 100, 1
            ),
            "all_fields": fields,
            "empty_required_fields": [f["name"] for f in empty_required],
            "calculation_fields": [f["name"] for f in calculation_fields],
        }

    async def _model_analysis(
        self, schema: Any, current_data: Dict, structural: Dict, ctx: TaskContext
    ) -> Dict:
        """Use model to identify semantic meaning of complex fields."""
        system = (
            "You are a form analysis assistant. Analyze the provided form schema and current data. "
            "Return a JSON object with keys: "
            "'suggested_sources' (field → likely data source string), "
            "'dependencies' (field → list of fields it depends on), "
            "'notes' (list of important observations). "
            "Be concise and factual."
        )
        user = (
            f"Form schema: {json.dumps(schema, default=str)[:2000]}\n\n"
            f"Current data (populated): {json.dumps({k: v for k, v in current_data.items() if v}, default=str)[:500]}\n\n"
            f"Empty required fields: {structural.get('empty_required_fields', [])}"
        )
        
        response = await self.call_model(system, user, ctx, force_structured=True)
        
        try:
            clean = response.strip()
            if clean.startswith("```"):
                clean = clean.split("```")[1]
                if clean.startswith("json"):
                    clean = clean[4:]
            return json.loads(clean.strip())
        except Exception:
            return {"notes": ["Semantic analysis could not be parsed"]}

    def _identify_data_sources(self, structural: Dict, agent_context: Dict) -> Dict[str, str]:
        """Map empty required fields to likely data sources based on field names."""
        source_map = {}
        for field_name in structural.get("empty_required_fields", []):
            name_lower = field_name.lower()
            if any(k in name_lower for k in ("faculty", "teacher", "staff")):
                source_map[field_name] = "faculty.get / faculty.list"
            elif any(k in name_lower for k in ("student", "learner")):
                source_map[field_name] = "student.list"
            elif any(k in name_lower for k in ("department", "dept")):
                source_map[field_name] = "institute.departments"
            elif any(k in name_lower for k in ("module", "course", "subject")):
                source_map[field_name] = "module.list"
            elif any(k in name_lower for k in ("submission", "assignment")):
                source_map[field_name] = "submission.list"
            elif any(k in name_lower for k in ("publication", "research", "paper")):
                source_map[field_name] = "knowledge.search / faculty.profile"
            elif any(k in name_lower for k in ("total", "count", "sum", "average")):
                source_map[field_name] = "AnalyticsAgent (computed)"
            else:
                source_map[field_name] = "unknown — manual input may be required"
        return source_map

    def _build_findings(self, structural: Dict, semantic: Dict) -> List[str]:
        findings = [
            f"Total fields: {structural['total_fields']}",
            f"Required: {structural['required_count']}, Optional: {structural['optional_count']}",
            f"Populated: {structural['populated_count']} ({structural['completion_pct']}%)",
        ]
        if structural["empty_required_count"] > 0:
            findings.append(
                f"{structural['empty_required_count']} required fields are empty: "
                f"{structural['empty_required_fields'][:5]}"
            )
        if structural["calculation_field_count"] > 0:
            findings.append(f"{structural['calculation_field_count']} calculated/formula fields detected")
        notes = semantic.get("notes", [])
        findings.extend(notes[:3])
        return findings

    def _build_warnings(self, structural: Dict) -> List[str]:
        warnings = []
        if structural["empty_required_count"] > 0:
            warnings.append(
                f"WARNING (Step 6): Form filling is read-only analysis. "
                f"{structural['empty_required_count']} fields need filling — use AutofillAgent (Step 7) to write."
            )
        if structural["total_fields"] == 0:
            warnings.append("No fields found in schema — verify schema format is correct")
        return warnings

    def _compute_confidence(self, structural: Dict) -> float:
        if structural["total_fields"] == 0:
            return 0.0
        # High confidence if schema was parseable and fields were found
        base = 0.9
        if structural.get("empty_required_count", 0) > structural.get("required_count", 0) * 0.8:
            base -= 0.2  # Mostly empty required fields → lower confidence we can help
        return max(0.3, round(base, 2))
