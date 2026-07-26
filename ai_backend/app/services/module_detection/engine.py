import json
import time
from typing import Dict, Any, List
from app.services.ai.openrouter import openrouter
from app.schemas.module_schemas import (
    ModuleSchema,
    ModuleDetectRequest,
    ModuleDetectResponse,
)
from app.core.exceptions import AIException
from app.core.logger import logger


class ModuleDetectionEngine:
    """
    Intelligent Module Detection Engine.
    Analyzes document text and tabular data to identify modules, forms, sections, groups, and relationships.
    """

    SYSTEM_PROMPT = """
You are an advanced Enterprise Document Intelligence Engine. Your task is to semantically analyze document structures (provided as hierarchical nodes, text, and metadata) and automatically reconstruct the logical structure representing the original author's intent.

You must output a strict JSON object that matches the requested schema exactly.

The hierarchical schema is:
- Module -> Forms -> Sections -> Groups -> Fields -> Relationships -> Confidence

Identify standard modules like: Faculty, Student, Research, Publication, Patent, Project, Department, Course, Laboratory, Infrastructure, Placement, Finance, Library, Accreditation, Examination, Attendance, Hostel, Scholarship, Alumni, Event, etc., or create custom modules if needed.

INSTRUCTIONS:
1. SEMANTIC SECTIONING: Reconstruct the document hierarchically. Use titles, merged headers, and structured_nodes to define independent sections and modules. Do not treat spreadsheets as flat tables.
2. INDEPENDENT TABLES = INDEPENDENT MODULES: If multiple unrelated tables exist in the data, separate them into distinct modules, even if they share a sheet.
3. FIELD GROUPING: Automatically group related fields. Example: Name, DOB, Gender -> 'Personal Information'
4. INTELLIGENT DEDUPLICATION: If multiple sections contain identical field names (e.g. "Department"), keep them independent if they belong to different logical modules. Eliminate true duplicate fields caused by parser artifacts.
5. TRACEABILITY: Every generated Field MUST map back to the original document. If a field comes from a Node, include its `node_id` or `id` in the field metadata if possible.
6. CONFIDENCE: Include a confidence score (0.0 to 1.0) for every level (Module, Form, Section, Group, Field). If you are uncertain about a section, assign a low confidence score (< 0.70).

Your response MUST be a JSON object with a single root key 'modules', containing a list of Module objects.
Example format:
{
  "modules": [
    {
      "name": "Research",
      "icon": "🔬",
      "forms": [
        {
          "name": "Grant Application",
          "sections": [
            {
              "name": "Principal Investigator",
              "groups": [
                {
                  "name": "Personal Details",
                  "fields": [
                    {"name": "pi_name", "label": "Name", "type": "text", "required": true, "confidence": 0.95}
                  ],
                  "confidence": 0.95
                }
              ],
              "confidence": 0.92
            }
          ],
          "confidence": 0.9
        }
      ],
      "relationships": [],
      "confidence": 0.95
    }
  ]
}
"""

    @staticmethod
    def _clean_json_response(text: str) -> str:
        text = text.strip()
        if text.startswith("```json"):
            text = text[7:]
        elif text.startswith("```"):
            text = text[3:]

        if text.endswith("```"):
            text = text[:-3]
        return text.strip()

    @classmethod
    async def process(cls, request: ModuleDetectRequest) -> ModuleDetectResponse:
        start_time = time.time()

        try:
            # Build the user prompt with the available data
            input_data = {}
            if request.document_text:
                input_data["document_text"] = request.document_text[:10000]
            if request.structured_nodes:
                input_data["structured_nodes"] = request.structured_nodes
            if request.headers:
                input_data["headers"] = request.headers
            if request.rows:
                input_data["sample_rows"] = request.rows[:5]
            if request.metadata:
                input_data["metadata"] = request.metadata

            user_message = f"Please analyze the following data and extract the modules structure:\n\n{json.dumps(input_data, indent=2)}"

            logger.info("Calling OpenRouter for module detection")
            response_text = await openrouter.chat_completion(
                cls.SYSTEM_PROMPT,
                user_message,
                {"response_format": {"type": "json_object"}},
            )

            clean_text = cls._clean_json_response(response_text)

            try:
                result_json = json.loads(clean_text)
            except json.JSONDecodeError as e:
                logger.error(f"Failed to parse LLM response as JSON: {e}")
                raise AIException(
                    "AI returned invalid JSON. Please retry.", status_code=502
                )

            modules_data = result_json.get("modules", [])

            # Validate against schema
            parsed_modules = []
            for mod_data in modules_data:
                parsed_modules.append(ModuleSchema(**mod_data))

            processing_time = int((time.time() - start_time) * 1000)

            logger.info(
                f"Module detection completed in {processing_time}ms, found {len(parsed_modules)} modules"
            )

            return ModuleDetectResponse(
                success=True,
                modules=parsed_modules,
                warnings=[],
                processing_time_ms=processing_time,
            )

        except Exception as e:
            logger.error(f"Module detection failed: {e}")
            processing_time = int((time.time() - start_time) * 1000)

            if isinstance(e, AIException):
                raise

            raise AIException(
                f"Failed to process module detection: {str(e)}", status_code=500
            )
