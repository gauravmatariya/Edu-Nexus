import logging
from typing import Any, Dict, List
from io import BytesIO

from app.services.agents.base_agent import BaseAgent
from app.services.agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType
from app.services.ai.provider_registry import ModelCapability

from app.schemas.form_schema import FormSchema, FormFieldSchema
from app.schemas.autofill_schemas import AutofillDecision
from app.services.autofill.field_mapping import FieldMappingEngine
from app.services.autofill.transformation import FieldTransformationEngine
from app.services.autofill.decision_engine import AutofillDecisionEngine
from app.services.autofill.artifact_generator import ArtifactGenerator

logger = logging.getLogger("ai_backend.agents.autofill")


class AutofillAgent(BaseAgent):
    """
    Step 7 Autofill Agent.
    Orchestrates the end-to-end form autofill process.
    """
    name = "AutofillAgent"
    version = "1.0"
    task_types = ["form_autofill", "document_generation"]
    required_model_capabilities = {
        ModelCapability.GENERAL_CHAT,
    }
    preferred_complexity = "complex"
    prefers_structured_output = True
    prefers_reasoning = True

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": message.purpose})
        
        input_data = message.input_data
        
        form_schema_data = input_data.get("form_schema")
        available_data = input_data.get("available_data", {})
        user_id = input_data.get("user_id", "default_user")
        
        # In a real scenario, this would be passed in or fetched from a document store
        # For testing, we mock an empty Excel file if none is provided
        template_stream = input_data.get("template_stream")
        if not template_stream:
            import openpyxl
            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = "Mock Form"
            # Add some dummy cells based on schema
            if form_schema_data:
                schema = FormSchema(**form_schema_data)
                for i, field in enumerate(schema.fields, start=1):
                    ws.cell(row=i, column=1, value=field.name)
            
            mock_stream = BytesIO()
            wb.save(mock_stream)
            mock_stream.seek(0)
            template_stream = mock_stream

        template_filename = input_data.get("template_filename", "form.xlsx")

        if not form_schema_data:
            return AgentOutput.failure(self.name, ctx.task_id, "Missing form_schema")

        form_schema = FormSchema(**form_schema_data)
        
        # 1. Initialize Engines
        mapping_engine = FieldMappingEngine(available_data)
        
        # 2. Process Fields
        filled_fields = []
        stats = {
            "total": len(form_schema.fields),
            "filled": 0,
            "blank": 0,
            "needs_review": 0,
            "invalid": 0
        }
        
        field_results = []
        
        for field in form_schema.fields:
            # Map
            matched_key, conf, method = mapping_engine.map_field(field)
            
            raw_value = available_data.get(matched_key) if matched_key else None
            
            # Transform
            transform_rule = field.validation.get("transform") if field.validation else None
            transformed_value = FieldTransformationEngine.apply_transform(raw_value, transform_rule) if transform_rule else raw_value
            
            # Decide
            decision, status, reasoning = AutofillDecisionEngine.decide(field, transformed_value, conf, method)
            
            field_results.append({
                "field_name": field.name,
                "field_key": field.key,
                "matched_key": matched_key,
                "value": transformed_value,
                "decision": decision.value,
                "status": status.value,
                "confidence": conf,
                "method": method,
                "reasoning": reasoning
            })
            
            if decision == AutofillDecision.FILL:
                filled_fields.append({
                    "name": field.name,
                    "suggested_value": transformed_value
                })
                stats["filled"] += 1
            elif decision == AutofillDecision.NEEDS_REVIEW:
                stats["needs_review"] += 1
            elif decision == AutofillDecision.INVALID:
                stats["invalid"] += 1
            else:
                stats["blank"] += 1

        # 3. Generate Artifact
        ctx.emit(AgentEventType.TOOL_CALLED, self.name, {"tool": "ArtifactGenerator"})
        
        generated_stream, generated_filename, ext = ArtifactGenerator.generate(
            template_stream=template_stream,
            template_filename=template_filename,
            fields_to_inject=filled_fields,
            module_name=form_schema.name,
            user_id=user_id
        )
        
        if generated_stream:
            # Save to disk for testing/verification
            filepath = ArtifactGenerator.save_to_disk(generated_stream, generated_filename)
            artifact_url = filepath
        else:
            artifact_url = None
            
        # 4. Return Output
        result_data = {
            "stats": stats,
            "fields": field_results,
            "artifact_url": artifact_url,
            "artifact_filename": generated_filename
        }
        
        summary = f"Autofill complete. Filled {stats['filled']}/{stats['total']} fields. Artifact: {generated_filename}"
        
        return AgentOutput.success_result(
            agent=self.name,
            task_id=ctx.task_id,
            summary=summary,
            data=result_data,
            findings=[summary],
        )
