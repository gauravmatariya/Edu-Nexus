"""
ModuleDetectionEngine — Phase 2: Targeted LLM Intelligence
============================================================
The LLM is no longer the primary extractor. It acts as a validator and
resolver for sections that the code parser flagged as low-confidence.

In Phase 2:
  - High-confidence sections (>= 0.75): code parser result used directly.
  - Low-confidence sections (< 0.75): sent to LLM with full context and reason.
  - The LLM corrects or confirms the parser's interpretation for those sections only.

This reduces LLM cost, eliminates non-determinism for well-structured documents,
and allows the system to fall back to code results when the LLM is unavailable.
"""

import json
import time
from typing import Dict, Any, List, Optional
from app.services.ai.manager import ai_manager
from app.schemas.module_schemas import (
    ModuleSchema,
    ModuleDetectRequest,
    ModuleDetectResponse,
)
from app.core.exceptions import AIException
from app.core.logger import logger


class ModuleDetectionEngine:
    """
    Phase 2 Enterprise Document Intelligence Engine.

    Semantically analyzes document structures to reconstruct the logical
    hierarchy representing the original author's intent.
    Used for targeted escalation of low-confidence sections only.
    """

    # Phase 2: Enhanced system prompt with NAAC/IQAC context and anti-hallucination rules
    SYSTEM_PROMPT = """\
You are an Enterprise Document Intelligence Engine specializing in Indian university, \
college, and institutional documents — specifically NAAC, IQAC, NBA, and accreditation \
templates used by universities, autonomous colleges, and research institutions.

Your task: Given one or more LOW-CONFIDENCE document sections that a code parser \
could not confidently analyze, reconstruct their true logical structure.

CRITICAL RULES — follow exactly:
1. SERIAL COLUMN EXCLUSION: Never create fields for columns named Sr.No, S.No, Sl.No, \
   #, No., Index, Item, Seq, or any variant. These are row counters, not data fields.
2. TITLE EXCLUSION: Merged cell titles (e.g. "Research Grants 2023-24") are section \
   names, NOT fields. Never create a field whose name matches the section title.
3. DATA ROW DETECTION: If a row contains actual data values (names, dates, numbers, \
   organization names), it is a DATA row, not a header row. The previous row is likely \
   the header.
4. FORMULA ARTIFACTS: Ignore any cells containing #REF!, #N/A, #DIV/0!, #VALUE!.
5. INDEPENDENT TABLES: If multiple unrelated tables exist, create separate modules.
6. FIELD GROUPING: Group semantically related fields (Name, DOB, Gender → "Personal Info").
7. CONFIDENCE: Assign a realistic confidence score (0.0–1.0) for each level. \
   Do not assign 1.0 unless you are completely certain.
8. TRACEABILITY: If the section provides sourceRef data, preserve it in the field metadata.

FOCUS: You are only resolving the sections listed in "sections_to_resolve". \
Do not invent modules for data not present in the input.

OUTPUT: Strict JSON object with root key "modules" containing a list of Module objects.
Schema: Module → forms → sections → groups → fields → confidence

Example:
{
  "modules": [
    {
      "name": "Research Grant",
      "icon": "💰",
      "forms": [
        {
          "name": "Grant Application",
          "sections": [
            {
              "name": "Principal Investigator",
              "groups": [
                {
                  "name": "Basic Details",
                  "fields": [
                    {"name": "pi_name", "label": "Name of PI", "type": "text", "required": true, "confidence": 0.95}
                  ],
                  "confidence": 0.95
                }
              ],
              "confidence": 0.92
            }
          ],
          "confidence": 0.90
        }
      ],
      "relationships": [],
      "confidence": 0.93
    }
  ]
}
"""

    # Prompt for when there are no low-confidence escalations
    # (LLM validates the full high-confidence tree instead)
    VALIDATION_PROMPT = """\
You are an Enterprise Document Intelligence Engine. A code parser has already analyzed \
a document and produced a high-confidence module structure. Your role is to validate \
and minimally correct the structure if needed.

Rules:
1. If the structure looks correct for an institutional/academic document, return it \
   mostly as-is with adjusted confidence scores if needed.
2. Only rename modules/fields if the original names are clearly wrong.
3. Follow all serial-column and title-exclusion rules from your base instructions.
4. Return the same JSON schema as your base instructions.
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
        """Standard entry point — full document LLM analysis (legacy compatibility)."""
        start_time = time.time()

        try:
            input_data = {}
            if request.document_text:
                input_data["document_text"] = request.document_text[:8000]
            if request.structured_nodes:
                input_data["structured_nodes"] = request.structured_nodes
            if request.headers:
                input_data["headers"] = request.headers
            if request.rows:
                input_data["sample_rows"] = request.rows[:5]
            if request.metadata:
                input_data["metadata"] = request.metadata

            user_message = (
                f"Analyze the following document data and extract the module structure. "
                f"Focus on identifying correct column headers and excluding serial number columns.\n\n"
                f"{json.dumps(input_data, indent=2)}"
            )

            logger.info("ModuleDetectionEngine: Full document LLM analysis started.")
            response_text = await ai_manager.chat_completion(
                cls.SYSTEM_PROMPT,
                user_message,
                {"response_format": {"type": "json_object"}},
            )

            clean_text = cls._clean_json_response(response_text)

            try:
                result_json = json.loads(clean_text)
            except json.JSONDecodeError as e:
                logger.error(f"LLM returned invalid JSON: {e}")
                raise AIException("AI returned invalid JSON. Please retry.", status_code=502)

            modules_data = result_json.get("modules", [])
            parsed_modules = []
            for mod_data in modules_data:
                try:
                    parsed_modules.append(ModuleSchema(**mod_data))
                except Exception as e:
                    logger.warning(f"Could not parse module schema: {e}")

            processing_time = int((time.time() - start_time) * 1000)
            logger.info(
                f"ModuleDetectionEngine: Completed in {processing_time}ms, "
                f"found {len(parsed_modules)} module(s)."
            )

            return ModuleDetectResponse(
                success=True,
                modules=parsed_modules,
                warnings=[],
                processing_time_ms=processing_time,
            )

        except Exception as e:
            logger.error(f"ModuleDetectionEngine.process failed: {e}")
            processing_time = int((time.time() - start_time) * 1000)
            if isinstance(e, AIException):
                raise
            raise AIException(f"Module detection failed: {str(e)}", status_code=500)

    @classmethod
    async def resolve_low_confidence_sections(
        cls,
        escalation_queue: List[Dict[str, Any]],
        file_name: str,
    ) -> List[Dict[str, Any]]:
        """
        Phase 2: Targeted LLM escalation for low-confidence sections.

        Only sections flagged by ConfidenceValidatorStage are sent to the LLM.
        Returns a list of corrected module dicts (matching the flat field format
        used by the /analyze endpoint).
        """
        if not escalation_queue:
            return []

        start_time = time.time()
        logger.info(
            f"ModuleDetectionEngine: Escalating {len(escalation_queue)} "
            f"low-confidence section(s) to LLM for '{file_name}'."
        )

        # Build focused context — only low-confidence sections
        escalation_context = {
            "file_name": file_name,
            "sections_to_resolve": escalation_queue,
            "instruction": (
                "The code parser was uncertain about these sections. "
                "Determine the correct field structure for each. "
                "Use the provided headerCells, sampleRows, and reason to guide your interpretation."
            ),
        }

        user_message = (
            f"Resolve the following low-confidence sections from document '{file_name}':\n\n"
            f"{json.dumps(escalation_context, indent=2)}"
        )

        try:
            response_text = await ai_manager.chat_completion(
                cls.SYSTEM_PROMPT,
                user_message,
                {"response_format": {"type": "json_object"}},
            )

            clean_text = cls._clean_json_response(response_text)
            result_json = json.loads(clean_text)
            modules_data = result_json.get("modules", [])

            # Convert to flat field format for /analyze endpoint
            corrected = []
            for mod_data in modules_data:
                flat_fields = []
                seen_names = set()

                forms = mod_data.get("forms", [])
                for form in forms:
                    for section in form.get("sections", []):
                        for group in section.get("groups", []):
                            for field in group.get("fields", []):
                                norm_key = field.get("name", "").lower().strip()
                                if norm_key in seen_names:
                                    continue
                                seen_names.add(norm_key)

                                flat_fields.append({
                                    "id": f"llm_field_{len(flat_fields)}",
                                    "name": _sanitize_field_name(field.get("name", "")),
                                    "label": field.get("label") or field.get("name", ""),
                                    "type": field.get("type", "text"),
                                    "required": field.get("required", False),
                                    "confidence": field.get("confidence", 0.7) * 100,
                                    "resolvedByLLM": True,
                                    "metadata": {
                                        "form": form.get("name", ""),
                                        "section": section.get("name", ""),
                                        "group": group.get("name", ""),
                                    },
                                })

                corrected.append({
                    "id": f"llm_mod_{len(corrected)}",
                    "name": mod_data.get("name", "Resolved Module"),
                    "icon": mod_data.get("icon", "📋"),
                    "fields": flat_fields,
                    "confidence": mod_data.get("confidence", 0.7) * 100,
                    "resolvedByLLM": True,
                    "metadata": {},
                })

            processing_time = int((time.time() - start_time) * 1000)
            logger.info(
                f"ModuleDetectionEngine: LLM escalation resolved "
                f"{len(corrected)} module(s) in {processing_time}ms."
            )
            return corrected

        except Exception as e:
            logger.error(f"ModuleDetectionEngine escalation failed: {e}")
            return []  # Gracefully return empty — code parser result is used as-is


def _sanitize_field_name(text: str) -> str:
    """Convert a label to a snake_case field name."""
    import re as _re
    cleaned = text.lower().strip()
    cleaned = _re.sub(r"[^a-z0-9]+", "_", cleaned)
    cleaned = cleaned.strip("_")[:40]
    return cleaned or "field"
