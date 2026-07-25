"""
ChunkedAnalyzer — Multi-Pass Document Analysis Engine
======================================================
Solves the critical problem: LLM output token limits prevent extracting
21+ forms in a single API call. This engine splits the work:

  Pass 1 (Map):    Identify all forms/sections → small JSON output
  Pass 2 (Extract): Extract fields for each form individually → N calls
  Pass 3 (Merge):   Validate & merge all results into final structure

This ensures a 21-form document produces exactly 21 modules.
"""

import re
import json
import time
import asyncio
import logging
from typing import Dict, Any, List, Tuple, Optional
from dataclasses import dataclass, field

from app.services.ai.openrouter import openrouter
from app.core.config import settings
from app.core.exceptions import AIException

logger = logging.getLogger("ai_backend.chunked_analyzer")


# ═══════════════════════════════════════════════════════════════════
# Stats
# ═══════════════════════════════════════════════════════════════════

@dataclass
class ChunkedAnalysisStats:
    """Statistics from the multi-pass analysis."""
    total_passes: int = 0
    forms_detected: int = 0
    forms_extracted: int = 0
    total_fields: int = 0
    failed_forms: List[str] = field(default_factory=list)
    retried_forms: List[str] = field(default_factory=list)
    map_latency_ms: float = 0.0
    extract_latency_ms: float = 0.0
    total_latency_ms: float = 0.0
    model_used: str = "unknown"


# ═══════════════════════════════════════════════════════════════════
# Prompts
# ═══════════════════════════════════════════════════════════════════

MAP_SYSTEM_PROMPT = """You are an expert Document Structure Analyzer for EduNexus.

Your task is to read the ENTIRE document and identify ALL distinct forms, sections, or templates within it.

RULES:
1. Read the COMPLETE document text carefully from start to end.
2. Identify EVERY distinct form, section, or logical group.
3. For each form/section, note its exact name/title and the text markers around it.
4. Look for patterns: numbered sections (1., 2., ...), headings, sheet names, "=== FORM: ... ===" markers.
5. Do NOT merge separate forms into one.
6. Do NOT skip any forms — completeness is critical.
7. If the document has 21 forms, return exactly 21 entries.
8. A spreadsheet with 5 sheets should return 5 forms.

OUTPUT (strict JSON):
{
  "documentType": "academic_template|spreadsheet|report|form|other",
  "totalFormsDetected": <number>,
  "forms": [
    {
      "index": 1,
      "name": "Form/Section Name",
      "startMarker": "exact text that marks the start of this form",
      "endMarker": "exact text that marks the end (or start of next form)",
      "estimatedFields": <number>,
      "description": "brief description"
    }
  ]
}

CRITICAL: Return ONLY valid JSON. Do NOT return field details — only form names and markers."""


def build_map_user_message(document_text: str, metadata: dict) -> str:
    """Build the user prompt for Pass 1 (document mapping)."""
    file_name = metadata.get("fileName", "")
    hints = [f"File: {file_name}"]
    hints.append(f"Format: {metadata.get('format', 'unknown')}")

    if metadata.get("pages"):
        hints.append(f"Pages: {metadata['pages']}")
    if metadata.get("sheetsCount"):
        hints.append(f"Sheets: {metadata['sheetsCount']}")
    if metadata.get("headingsDetected"):
        hints.append(f"Headings detected by parser: {metadata['headingsDetected']}")
    if metadata.get("tablesDetected"):
        hints.append(f"Tables detected: {metadata['tablesDetected']}")

    return f"""DOCUMENT METADATA:
{chr(10).join(hints)}

DOCUMENT TEXT (analyze the COMPLETE text below):
{document_text}

INSTRUCTIONS:
- Identify EVERY distinct form, section, or template in this document
- Look for "=== FORM: ... ===" markers, numbered headings, sheet names
- Return ALL forms — do not skip any
- Return ONLY JSON"""


EXTRACT_SYSTEM_PROMPT = """You are an expert Form Field Extractor for EduNexus.

Your task is to extract ALL editable fields from ONE specific form/section of a document.

RULES:
1. Extract EVERY field you can identify: labels, inputs, blanks, columns, checkboxes, dropdowns, dates, signatures.
2. Use the correct field type: text, textarea, number, email, phone, select, checkbox, radio, date, time, signature, file, table, section, richtext, month, year, url, checklist.
3. Use camelCase for field names.
4. Set "required": true if the field appears mandatory.
5. For select/radio/checklist fields, provide "options" array with at least 2 choices.
6. NEVER return an empty fields array. If unsure, create general text fields.
7. Be thorough — extract as many fields as possible.

OUTPUT (strict JSON):
{
  "name": "Form Name",
  "icon": "emoji",
  "fields": [
    {
      "name": "camelCaseName",
      "label": "Human Readable Label",
      "type": "text|textarea|number|...",
      "required": true|false,
      "options": ["only for select/checklist/radio"]
    }
  ]
}

CRITICAL: Return ONLY valid JSON. Every form MUST have at least 1 field."""


def build_extract_user_message(form_text: str, form_name: str, form_index: int, total_forms: int) -> str:
    """Build the user prompt for Pass 2 (per-form extraction)."""
    return f"""FORM {form_index}/{total_forms}: "{form_name}"

Extract ALL editable fields from the following form content:

{form_text}

INSTRUCTIONS:
- Module name must be: "{form_name}"
- Extract EVERY field, column, input, checkbox, signature, date
- Return ONLY valid JSON with "name", "icon", and "fields" array
- Every field needs: name (camelCase), label, type, required"""


# ═══════════════════════════════════════════════════════════════════
# Text Chunking Utilities
# ═══════════════════════════════════════════════════════════════════

def split_document_by_forms(text: str, form_map: List[Dict]) -> List[Tuple[str, str]]:
    """
    Split document text into chunks based on form markers from Pass 1.
    Returns list of (form_name, form_text) tuples.
    """
    chunks: List[Tuple[str, str]] = []

    for i, form in enumerate(form_map):
        form_name = form.get("name", f"Form {i+1}")
        start_marker = form.get("startMarker", "")
        end_marker = form.get("endMarker", "")

        chunk_text = _extract_form_chunk(text, start_marker, end_marker, i, len(form_map))
        if chunk_text and len(chunk_text.strip()) > 10:
            chunks.append((form_name, chunk_text))
        else:
            # Fallback: use a generous context window
            chunks.append((form_name, _fallback_chunk(text, form_name, i, len(form_map))))

    return chunks


def _extract_form_chunk(text: str, start_marker: str, end_marker: str,
                         index: int, total: int) -> str:
    """Extract text between start and end markers."""
    if not start_marker:
        return ""

    # Try exact match first
    start_pos = text.find(start_marker)
    if start_pos == -1:
        # Try fuzzy: first 40 chars of the marker
        short_marker = start_marker[:40].strip()
        if short_marker:
            start_pos = text.find(short_marker)

    if start_pos == -1:
        return ""

    # Find end
    end_pos = len(text)
    if end_marker:
        ep = text.find(end_marker, start_pos + len(start_marker))
        if ep != -1:
            end_pos = ep
    elif index < total - 1:
        # No end marker: take a reasonable chunk (max 8000 chars)
        end_pos = min(start_pos + 8000, len(text))

    return text[start_pos:end_pos]


def _fallback_chunk(text: str, form_name: str, index: int, total: int) -> str:
    """Fallback: try to find form name in text and extract surrounding context."""
    # Try to find the form name in the text
    pos = text.lower().find(form_name.lower())
    if pos != -1:
        start = max(0, pos - 200)
        end = min(len(text), pos + 6000)
        return text[start:end]

    # Last resort: split text equally among forms
    chunk_size = len(text) // max(total, 1)
    start = index * chunk_size
    end = min(start + chunk_size + 500, len(text))
    return text[start:end]


def clean_json_response(text: str) -> str:
    """Strip markdown code fences from LLM response."""
    text = text.strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    return text.strip()


# ═══════════════════════════════════════════════════════════════════
# ChunkedAnalyzer — The Main Engine
# ═══════════════════════════════════════════════════════════════════

class ChunkedAnalyzer:
    """
    Multi-pass document analysis engine.
    Handles documents with 3-500+ forms by chunking the analysis.
    """

    async def analyze(
        self, text: str, metadata: dict, attachments: list = None
    ) -> Tuple[Dict[str, Any], ChunkedAnalysisStats]:
        """
        Run the full multi-pass analysis pipeline.

        Args:
            text: Full document text
            metadata: Document metadata
            attachments: Multimodal attachments (images/PDFs)

        Returns:
            Tuple of (result_dict, stats)
        """
        stats = ChunkedAnalysisStats()
        pipeline_start = time.time()
        attachments = attachments or []

        logger.info("ChunkedAnalyzer: Starting multi-pass analysis pipeline")

        # ═══ PASS 1: Document Mapping ═══
        logger.info("ChunkedAnalyzer: Pass 1 — Mapping document structure")
        map_start = time.time()

        form_map = await self._pass1_map_document(text, metadata, attachments)
        stats.map_latency_ms = (time.time() - map_start) * 1000
        stats.forms_detected = len(form_map)
        stats.total_passes = 1

        logger.info(f"ChunkedAnalyzer: Pass 1 complete — {len(form_map)} forms detected")

        if not form_map:
            # Fallback: treat entire document as one form
            logger.warning("ChunkedAnalyzer: No forms detected, falling back to single-form")
            form_map = [{"index": 1, "name": self._derive_name(metadata), "startMarker": "", "endMarker": ""}]

        # ═══ PASS 2: Per-Form Field Extraction ═══
        logger.info(f"ChunkedAnalyzer: Pass 2 — Extracting fields for {len(form_map)} forms")
        extract_start = time.time()

        # Split text into chunks
        form_chunks = split_document_by_forms(text, form_map)

        # Extract fields for each form (with concurrency limit)
        modules = await self._pass2_extract_forms(form_chunks, stats)
        stats.extract_latency_ms = (time.time() - extract_start) * 1000

        # ═══ PASS 3: Validate & Merge ═══
        logger.info("ChunkedAnalyzer: Pass 3 — Validating and merging results")

        # Retry failed forms once
        if stats.failed_forms:
            logger.info(f"ChunkedAnalyzer: Retrying {len(stats.failed_forms)} failed forms")
            retry_chunks = [(name, chunk) for name, chunk in form_chunks if name in stats.failed_forms]
            retry_modules = await self._pass2_extract_forms(retry_chunks, stats, is_retry=True)
            modules.extend(retry_modules)

        # Validate: ensure every module has at least 1 field
        validated_modules = self._validate_modules(modules)

        stats.forms_extracted = len(validated_modules)
        stats.total_fields = sum(len(m.get("fields", [])) for m in validated_modules)
        stats.total_passes = 2 + (1 if stats.retried_forms else 0)
        stats.total_latency_ms = (time.time() - pipeline_start) * 1000

        logger.info(
            f"ChunkedAnalyzer: Complete — {stats.forms_extracted} forms, "
            f"{stats.total_fields} fields, {stats.total_latency_ms:.0f}ms total"
        )

        # Build final result
        file_name = metadata.get("fileName", "")
        clean_name = re.sub(r'\.[^.]+$', '', file_name)
        clean_name = re.sub(r'[_-]+', ' ', clean_name).strip() or "Parsed Document"

        result = {
            "bundleName": clean_name,
            "modules": validated_modules,
            "extractedStructure": {
                "documentType": "multi_form",
                "totalFormsDetected": stats.forms_detected,
                "totalFormsExtracted": stats.forms_extracted,
                "totalFields": stats.total_fields,
            }
        }

        return result, stats

    # ─── Pass 1: Map Document Structure ─────────────────────────

    async def _pass1_map_document(
        self, text: str, metadata: dict, attachments: list
    ) -> List[Dict]:
        """Pass 1: Ask LLM to identify all forms/sections in the document."""
        # First, check for explicit FORM markers from parsers
        marker_forms = self._detect_parser_markers(text)
        if len(marker_forms) >= 2:
            logger.info(f"ChunkedAnalyzer: Found {len(marker_forms)} parser markers, using those")
            return marker_forms

        # Otherwise, ask the LLM
        try:
            user_message = build_map_user_message(text, metadata)

            options = {
                "temperature": 0.05,
                "maxTokens": settings.AI_CHUNK_MAX_TOKENS,
                "response_format": {"type": "json_object"},
                "attachments": attachments
            }

            response = await openrouter.chat_completion(
                MAP_SYSTEM_PROMPT, user_message, options
            )

            clean = clean_json_response(response)
            parsed = json.loads(clean)

            forms = parsed.get("forms", [])
            if not forms:
                raise ValueError("No forms in mapping response")

            return forms

        except Exception as e:
            logger.error(f"ChunkedAnalyzer Pass 1 failed: {e}")
            # Fallback: try to detect from headings
            return self._detect_parser_markers(text) or []

    def _detect_parser_markers(self, text: str) -> List[Dict]:
        """Detect === FORM: xxx === markers inserted by enhanced parsers."""
        forms = []
        pattern = r'=== FORM:\s*(.+?)\s*==='
        matches = list(re.finditer(pattern, text))

        for i, match in enumerate(matches):
            end_marker = matches[i + 1].group(0) if i + 1 < len(matches) else ""
            forms.append({
                "index": i + 1,
                "name": match.group(1).strip(),
                "startMarker": match.group(0),
                "endMarker": end_marker,
            })

        return forms

    # ─── Pass 2: Extract Fields Per Form ────────────────────────

    async def _pass2_extract_forms(
        self, form_chunks: List[Tuple[str, str]],
        stats: ChunkedAnalysisStats,
        is_retry: bool = False
    ) -> List[Dict[str, Any]]:
        """Extract fields for each form chunk, with concurrency limit."""
        modules = []
        semaphore = asyncio.Semaphore(3)  # Max 3 concurrent LLM calls

        async def extract_one(index: int, name: str, chunk_text: str):
            async with semaphore:
                return await self._extract_single_form(
                    chunk_text, name, index + 1, len(form_chunks)
                )

        tasks = []
        for i, (name, chunk_text) in enumerate(form_chunks):
            tasks.append(extract_one(i, name, chunk_text))

        results = await asyncio.gather(*tasks, return_exceptions=True)

        for i, result in enumerate(results):
            form_name = form_chunks[i][0]
            if isinstance(result, Exception):
                logger.warning(f"ChunkedAnalyzer: Form '{form_name}' extraction failed: {result}")
                if not is_retry:
                    stats.failed_forms.append(form_name)
                else:
                    stats.retried_forms.append(form_name)
            elif result:
                modules.append(result)

        return modules

    async def _extract_single_form(
        self, form_text: str, form_name: str, form_index: int, total_forms: int
    ) -> Optional[Dict[str, Any]]:
        """Extract fields for a single form by calling the LLM."""
        try:
            user_message = build_extract_user_message(
                form_text, form_name, form_index, total_forms
            )

            options = {
                "temperature": 0.1,
                "maxTokens": settings.AI_CHUNK_MAX_TOKENS,
                "response_format": {"type": "json_object"},
            }

            response = await openrouter.chat_completion(
                EXTRACT_SYSTEM_PROMPT, user_message, options
            )

            clean = clean_json_response(response)
            parsed = json.loads(clean)

            # Normalize the result
            module = {
                "name": parsed.get("name", form_name),
                "icon": parsed.get("icon", "📋"),
                "fields": parsed.get("fields", []),
            }

            if not module["fields"]:
                logger.warning(f"ChunkedAnalyzer: Form '{form_name}' returned no fields, adding defaults")
                module["fields"] = self._create_default_fields(form_name)

            logger.info(f"ChunkedAnalyzer: Extracted {len(module['fields'])} fields for '{form_name}'")
            return module

        except Exception as e:
            logger.error(f"ChunkedAnalyzer: Form '{form_name}' extraction error: {e}")
            raise

    # ─── Pass 3: Validation ─────────────────────────────────────

    def _validate_modules(self, modules: List[Dict]) -> List[Dict]:
        """Validate and clean up extracted modules."""
        seen_names = set()
        validated = []

        for mod in modules:
            name = mod.get("name", "Unnamed Form")

            # Deduplicate names
            if name in seen_names:
                counter = 2
                while f"{name} ({counter})" in seen_names:
                    counter += 1
                name = f"{name} ({counter})"
            seen_names.add(name)
            mod["name"] = name

            # Ensure fields exist
            if not mod.get("fields"):
                mod["fields"] = self._create_default_fields(name)

            # Clean up each field
            clean_fields = []
            field_names_seen = set()
            for f in mod["fields"]:
                field_name = f.get("name", "")
                if not field_name:
                    continue
                if field_name in field_names_seen:
                    continue
                field_names_seen.add(field_name)

                clean_fields.append({
                    "name": f.get("name", "field"),
                    "label": f.get("label", f.get("name", "Field")),
                    "type": f.get("type", "text"),
                    "required": f.get("required", False),
                    **({"options": f["options"]} if "options" in f and f["options"] else {}),
                })
            mod["fields"] = clean_fields

            validated.append(mod)

        return validated

    def _create_default_fields(self, form_name: str) -> List[Dict]:
        """Create default fields when extraction fails."""
        return [
            {"name": "title", "label": "Title", "type": "text", "required": True},
            {"name": "description", "label": "Description", "type": "textarea", "required": False},
            {"name": "date", "label": "Date", "type": "date", "required": False},
            {"name": "remarks", "label": "Remarks", "type": "textarea", "required": False},
        ]

    def _derive_name(self, metadata: dict) -> str:
        """Derive a form name from metadata."""
        file_name = metadata.get("fileName", "")
        clean = re.sub(r'\.[^.]+$', '', file_name)
        clean = re.sub(r'[_-]+', ' ', clean).strip()
        return clean or "Document"


# Singleton
chunked_analyzer = ChunkedAnalyzer()
