import re

SYSTEM_PROMPT = """You are an expert Enterprise Document Intelligence Analyzer for EduNexus.

Your task is to analyze complex academic and administrative document contents and extract BOTH a structured forms bundle (for data collection) AND detailed document structure metrics (for future template export and recreation).

RULES for Forms Generation:
1. Identify the logical sections and convert each into a "module" (a form). If the document represents one form/template, produce exactly one module using the uploaded filename as the module name.
2. For each section, identify all fields/columns/inputs that should be collected.
3. Infer the correct field type: text, textarea, number, email, phone, select, checkbox, radio, date, time, signature, file, table, section, richtext, month, year, url, checklist.
4. Set "required": true if the field appears mandatory.
5. Use camelCase for field names.
6. Group spreadsheet tables into logical modules.
7. Detect every editable area: labels followed by blanks, boxes, dotted/underlined areas, table columns, signature/date lines, yes/no choices, radio groups, checkboxes, and repeating row tables.
8. CRITICAL: Every module MUST have at least one field. If you cannot extract specific fields from the content, create general-purpose fields based on the document type (e.g., "Title", "Description", "Content", "Notes", "Date", "Author").
9. NEVER return an empty fields array. A module with zero fields is INVALID.
10. For select/radio/checklist fields, always provide an "options" array with at least 2 choices.
11. For scanned documents or images, analyze ALL visible text, labels, headings, boxes, lines, tables, and any visual structure to create appropriate form fields.
12. For spreadsheets, create fields matching each column header.
13. For plain text documents, create fields for each distinct section, heading, or data point you can identify.

RULES for Document Structure Metrics (extractedStructure):
1. Document the hierarchical headings (H1, H2, etc.).
2. Document explicit sections with their apparent start and end markers.
3. Document tables (headers and rows layout).
4. Identify any specific repeating groups of fields.
5. List required fields found explicitly in the text.
6. The goal of this structure object is to eventually allow the system to map collected data back onto the exact original format of the document.

OUTPUT SCHEMA (strict JSON):
{
  "bundleName": "string — descriptive name",
  "modules": [
    {
      "name": "string — module name",
      "icon": "emoji",
      "fields": [
        {
          "name": "camelCaseName",
          "label": "Original Label",
          "type": "text|textarea|number|email|phone|select|checkbox|radio|date|time|signature|file|table|section|richtext|month|year|url|checklist",
          "required": true|false,
          "options": ["only for select/checklist/radio"]
        }
      ]
    }
  ],
  "extractedStructure": {
    "headings": [{"text": "string", "level": "number"}],
    "sections": [{"title": "string", "contentSnippet": "string"}],
    "tables": [{"headers": ["string"]}],
    "repeatingGroups": [{"name": "string", "fields": ["string"]}],
    "requiredFields": ["string"]
  }
}

CRITICAL RULES:
- Return ONLY valid JSON matching this schema exactly.
- Every module MUST have at least 1 field. If unsure, create text fields.
- NEVER return "fields": []. This is absolutely forbidden.
- Module name should match the uploaded filename (without extension)."""


def build_user_message(document_text: str, metadata: dict) -> str:
    """
    Build the user message payload for the LLM based on extracted document context.

    Args:
        document_text (str): The raw text extracted from the document.
        metadata (dict): Metadata describing the document structure and characteristics.

    Returns:
        str: The structured user prompt for the LLM.
    """
    file_name = metadata.get("fileName", "")
    clean_name = re.sub(r"\.[^.]+$", "", file_name)
    clean_name = re.sub(r"[_-]+", " ", clean_name).strip() or "Uploaded Document"

    hints = []
    hints.append(f"File: {file_name}")
    hints.append(f'Module name MUST be: "{clean_name}"')
    hints.append(f"Format: {metadata.get('format', 'unknown')}")

    if metadata.get("pages"):
        hints.append(f"Pages: {metadata.get('pages')}")
    if metadata.get("sheets"):
        hints.append(f"Sheets: {metadata.get('sheets')}")
    if metadata.get("slides"):
        hints.append(f"Slides: {metadata.get('slides')}")
    if metadata.get("totalRows"):
        hints.append(f"Total data rows: {metadata.get('totalRows')}")
    if metadata.get("truncated"):
        hints.append(
            "Note: Document was truncated due to size. Analyze what is available."
        )
    if metadata.get("needsMultimodal"):
        hints.append(
            "Note: This document requires visual/multimodal analysis. Examine all visible text, labels, fields, tables, checkboxes, signatures, and layout elements in the attached image/PDF."
        )

    return f"""DOCUMENT METADATA:
{chr(10).join(hints)}

DOCUMENT CONTENT:
{document_text}

Analyze this document and return the JSON structure as specified.
IMPORTANT REMINDERS:
- Module name must be "{clean_name}"
- Every module MUST have at least 1 field — never return empty fields array
- Return ONLY valid JSON, nothing else."""


def build_prompt(document_text: str, metadata: dict) -> dict:
    """
    Construct the final system and user prompt dictionary.

    Args:
        document_text (str): The extracted text.
        metadata (dict): The document metadata.

    Returns:
        dict: A dictionary containing 'systemPrompt' and 'userMessage' keys.
    """
    return {
        "systemPrompt": SYSTEM_PROMPT,
        "userMessage": build_user_message(document_text, metadata),
    }


# ═══════════════════════════════════════════════════════════════════
# Enhancement Prompt — For Hybrid Mode (Local + API)
# ═══════════════════════════════════════════════════════════════════

ENHANCEMENT_SYSTEM_PROMPT = """You are an expert Enterprise Document Intelligence Analyzer for EduNexus.

A local extraction engine has already partially processed this document. Your task is to ENHANCE and COMPLETE the extraction — filling in gaps, fixing errors, and adding any modules/fields that were missed.

RULES:
1. You will receive the LOCAL EXTRACTION RESULT (JSON) and the RAW DOCUMENT TEXT.
2. KEEP all correctly extracted modules and fields from the local result.
3. ADD any missing modules, sections, or fields that the local engine missed.
4. FIX any incorrectly typed or labeled fields.
5. IMPROVE field names to use proper camelCase.
6. ADD proper icons (emoji) to modules if missing.
7. Ensure every module has at least 1 field.
8. Detect any tables, repeating groups, or complex structures the local engine missed.
9. For select/radio/checklist fields, provide an "options" array.
10. Return the COMPLETE enhanced result (not just the additions).

OUTPUT SCHEMA (strict JSON):
{
  "bundleName": "string — descriptive name",
  "modules": [
    {
      "name": "string — module name",
      "icon": "emoji",
      "fields": [
        {
          "name": "camelCaseName",
          "label": "Original Label",
          "type": "text|textarea|number|email|phone|select|checkbox|radio|date|time|signature|file|table|section|richtext|month|year|url|checklist",
          "required": true|false,
          "options": ["only for select/checklist/radio"],
          "value": "pre-filled value if available"
        }
      ]
    }
  ],
  "extractedStructure": {
    "headings": [{"text": "string", "level": "number"}],
    "sections": [{"title": "string", "contentSnippet": "string"}],
    "tables": [{"headers": ["string"]}],
    "repeatingGroups": [{"name": "string", "fields": ["string"]}],
    "requiredFields": ["string"]
  }
}

CRITICAL: Return ONLY valid JSON. Every module MUST have at least 1 field."""


def build_enhancement_message(
    document_text: str, metadata: dict, local_result: dict
) -> str:
    """
    Build enhancement prompt that includes both local extraction result
    and raw text, so the API only fills gaps.

    Args:
        document_text: The raw extracted text.
        metadata: Document metadata.
        local_result: The result from LocalExtractorV2 (partial).

    Returns:
        str: The user message for enhancement.
    """
    import json

    file_name = metadata.get("fileName", "")
    clean_name = re.sub(r"\.[^.]+$", "", file_name)
    clean_name = re.sub(r"[_-]+", " ", clean_name).strip() or "Uploaded Document"

    local_json = json.dumps(
        {
            "bundleName": local_result.get("bundleName", clean_name),
            "modules": local_result.get("modules", []),
        },
        indent=2,
        default=str,
    )

    hints = [f"File: {file_name}", f"Format: {metadata.get('format', 'unknown')}"]
    if metadata.get("pages"):
        hints.append(f"Pages: {metadata['pages']}")
    if metadata.get("needsMultimodal"):
        hints.append("Note: Document may require visual analysis.")

    return f"""DOCUMENT METADATA:
{chr(10).join(hints)}

LOCAL EXTRACTION RESULT (enhance this):
{local_json}

RAW DOCUMENT TEXT:
{document_text[:60000]}

INSTRUCTIONS:
- Module name should be "{clean_name}" (if single-module document)
- ENHANCE the local extraction above — add missing fields, fix types, improve labels
- Keep existing correctly extracted fields and values
- Return COMPLETE enhanced JSON (not just additions)
- Every module MUST have at least 1 field
- Return ONLY valid JSON, nothing else."""


def build_enhancement_prompt(
    document_text: str, metadata: dict, local_result: dict
) -> dict:
    """
    Build the enhancement prompt dict for hybrid mode.

    Returns:
        dict: Contains 'systemPrompt' and 'userMessage'.
    """
    return {
        "systemPrompt": ENHANCEMENT_SYSTEM_PROMPT,
        "userMessage": build_enhancement_message(document_text, metadata, local_result),
    }
