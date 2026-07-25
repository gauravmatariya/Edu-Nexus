"""
Phase 1 — Document Parsing (Code Only)
========================================
No LLM calls permitted in this phase.

Orchestrates format-specific parsers and produces a raw document tree
with block-level classification. Pure library extraction.

Output: structured JSON tree of the raw document — no interpretation yet.
"""

import re
import uuid
import time
import logging
from typing import Dict, Any, List, BinaryIO, Optional
from dataclasses import dataclass, field

from app.services.pipeline.pipeline_logger import StageLog, create_stage_timer, finish_stage

logger = logging.getLogger("ai_backend.pipeline.phase1")


# ═══════════════════════════════════════════════════════════════════
# Block Types
# ═══════════════════════════════════════════════════════════════════

BLOCK_HEADING = "heading"
BLOCK_PARAGRAPH = "paragraph"
BLOCK_TABLE = "table"
BLOCK_FIELD_LABEL = "field_label"
BLOCK_FIELD_INPUT = "field_input"
BLOCK_CHECKBOX = "checkbox"
BLOCK_LIST = "list"
BLOCK_IMAGE = "image"
BLOCK_FORM_MARKER = "form_marker"
BLOCK_EMPTY = "empty"


@dataclass
class DocumentBlock:
    """A single classified block from the parsed document."""
    block_type: str
    content: str
    level: int = 0  # heading level (1-3), 0 for non-headings
    position: Dict[str, Any] = field(default_factory=dict)
    children: List[Dict] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "type": self.block_type,
            "content": self.content,
            "level": self.level,
            "position": self.position,
            "children": self.children,
            "metadata": self.metadata,
        }


@dataclass
class ParsedDocument:
    """Complete parsed output from Phase 1."""
    document_id: str = field(default_factory=lambda: str(uuid.uuid4())[:12])
    file_name: str = ""
    file_format: str = ""
    blocks: List[DocumentBlock] = field(default_factory=list)
    tables: List[Dict[str, Any]] = field(default_factory=list)
    form_widgets: List[Dict[str, Any]] = field(default_factory=list)
    parser_used: str = ""
    raw_text: str = ""
    metadata: Dict[str, Any] = field(default_factory=dict)
    stage_log: Optional[StageLog] = None


# ═══════════════════════════════════════════════════════════════════
# Block Classification Rules
# ═══════════════════════════════════════════════════════════════════

# Form markers from enhanced parsers
_FORM_MARKER_RE = re.compile(r'^=== FORM:\s*(.+?)\s*===$')
_END_FORM_MARKER_RE = re.compile(r'^=== END FORM:\s*(.+?)\s*===$')

# Table markers
_TABLE_START_RE = re.compile(r'^\[TABLE \d+\]$')
_TABLE_END_RE = re.compile(r'^\[/TABLE \d+\]$')

# Form field marker from PDF parser
_FORM_FIELD_RE = re.compile(r'^\[FORM_FIELD\]\s*(.+?):\s*(.+)$')

# Section marker from DOCX parser
_SECTION_MARKER_RE = re.compile(r'^---\s*Section:\s*(.+?)\s*---$')

# Heading patterns
_NUMBERED_H1_RE = re.compile(r'^(\d+)\.\s+([A-Z].*)')
_NUMBERED_H2_RE = re.compile(r'^(\d+\.\d+)\.?\s+(.*)')
_NUMBERED_H3_RE = re.compile(r'^(\d+\.\d+\.\d+)\.?\s+(.*)')
_ROMAN_H1_RE = re.compile(r'^([IVX]+)\.\s+(.*)')
_LETTER_H2_RE = re.compile(r'^([A-Z])\.\s+(.*)')

# Key-value field patterns — broadened to capture more document field labels
_FIELD_KV_RE = re.compile(r'^([A-Za-z][A-Za-z0-9\s\.\(\)\/\&\-_,]{1,60}?)\s*[:–—]\s*(.*)$')

# Standalone label patterns (no colon, but looks like a field name)
_STANDALONE_LABEL_RE = re.compile(r'^[A-Za-z][A-Za-z0-9\s\.\(\)\/\&\-_,]{2,55}$')

# Column header line from SpreadsheetParser
_COLUMNS_LINE_RE = re.compile(r'^Columns:\s*(.+)$', re.I)

# Total rows line from SpreadsheetParser
_TOTAL_ROWS_RE = re.compile(r'^Total\s+rows:\s*\d+$', re.I)

# Merged cells info from SpreadsheetParser
_MERGED_CELLS_RE = re.compile(r'^Merged\s+cells\s+detected:', re.I)

# Checkbox patterns
_CHECKBOX_RE = re.compile(r'[☐☑✓✗□■◻◼\u2610\u2611\u2612]')


def classify_line(line: str, line_num: int) -> DocumentBlock:
    """Classify a single text line into a DocumentBlock."""
    stripped = line.strip()

    if not stripped:
        return DocumentBlock(BLOCK_EMPTY, "", position={"line": line_num})

    # Form markers from parsers
    m = _FORM_MARKER_RE.match(stripped)
    if m:
        return DocumentBlock(BLOCK_FORM_MARKER, m.group(1), level=1,
                             position={"line": line_num})

    if _END_FORM_MARKER_RE.match(stripped):
        return DocumentBlock(BLOCK_EMPTY, stripped, position={"line": line_num})

    # Table markers
    if _TABLE_START_RE.match(stripped) or _TABLE_END_RE.match(stripped):
        return DocumentBlock(BLOCK_TABLE, stripped, position={"line": line_num},
                             metadata={"marker": True})

    # Section markers from DOCX
    m = _SECTION_MARKER_RE.match(stripped)
    if m:
        return DocumentBlock(BLOCK_HEADING, m.group(1), level=3,
                             position={"line": line_num})

    # Form field markers from PDF
    m = _FORM_FIELD_RE.match(stripped)
    if m:
        return DocumentBlock(BLOCK_FIELD_INPUT, m.group(1), position={"line": line_num},
                             metadata={"widgetType": m.group(2)})

    # Heading detection (numbered)
    if _NUMBERED_H3_RE.match(stripped) and len(stripped) < 80:
        return DocumentBlock(BLOCK_HEADING, stripped, level=3, position={"line": line_num})
    if _NUMBERED_H2_RE.match(stripped) and len(stripped) < 80:
        return DocumentBlock(BLOCK_HEADING, stripped, level=2, position={"line": line_num})
    if _NUMBERED_H1_RE.match(stripped) and len(stripped) < 80:
        return DocumentBlock(BLOCK_HEADING, stripped, level=1, position={"line": line_num})
    if _ROMAN_H1_RE.match(stripped) and len(stripped) < 80:
        return DocumentBlock(BLOCK_HEADING, stripped, level=1, position={"line": line_num})
    if _LETTER_H2_RE.match(stripped) and len(stripped) < 80:
        return DocumentBlock(BLOCK_HEADING, stripped, level=2, position={"line": line_num})

    # ALL CAPS short lines = heading
    if stripped.isupper() and 3 < len(stripped) < 60:
        return DocumentBlock(BLOCK_HEADING, stripped, level=1, position={"line": line_num})

    # Checkbox content
    if _CHECKBOX_RE.search(stripped):
        return DocumentBlock(BLOCK_CHECKBOX, stripped, position={"line": line_num})

    # Column header lines from SpreadsheetParser (e.g. "Columns: Name | Age | DOB")
    m = _COLUMNS_LINE_RE.match(stripped)
    if m:
        cols = [c.strip() for c in m.group(1).split("|") if c.strip()]
        return DocumentBlock(BLOCK_TABLE, stripped, position={"line": line_num},
                             metadata={"columnHeaders": cols})

    # Total rows / merged cells metadata lines — skip as empty
    if _TOTAL_ROWS_RE.match(stripped) or _MERGED_CELLS_RE.match(stripped):
        return DocumentBlock(BLOCK_EMPTY, stripped, position={"line": line_num})

    # Key-value field pattern (e.g. "Name: John", "Date of Birth: 01/01/2000")
    m = _FIELD_KV_RE.match(stripped)
    if m:
        key, val = m.group(1).strip(), m.group(2).strip()
        if 2 <= len(key) <= 60 and len(val) < 300:
            return DocumentBlock(BLOCK_FIELD_LABEL, stripped, position={"line": line_num},
                                 metadata={"key": key, "value": val})

    # Table row (pipe-separated or tab-separated) — lowered threshold to catch
    # spreadsheet data rows like "value1 | value2"
    if stripped.count("|") >= 1 or stripped.count("\t") >= 2:
        return DocumentBlock(BLOCK_TABLE, stripped, position={"line": line_num})

    # List items
    if re.match(r'^[\s]*[•\-\*\u2022]\s+', stripped):
        return DocumentBlock(BLOCK_LIST, stripped, position={"line": line_num})

    # Standalone label — short text that looks like a field name
    # (not a sentence, not ending in period, not too short)
    if _STANDALONE_LABEL_RE.match(stripped) and not stripped.endswith(".") and len(stripped) < 56:
        return DocumentBlock(BLOCK_FIELD_LABEL, stripped, position={"line": line_num},
                             metadata={"key": stripped, "value": ""})

    # Default: paragraph
    return DocumentBlock(BLOCK_PARAGRAPH, stripped, position={"line": line_num})


# ═══════════════════════════════════════════════════════════════════
# Phase 1 Parser
# ═══════════════════════════════════════════════════════════════════

class Phase1Parser:
    """
    Parse raw extracted text into a classified block tree.
    No LLM calls — pure code.
    """

    def parse(self, text: str, metadata: dict) -> ParsedDocument:
        """
        Parse document text into classified blocks.

        Args:
            text: Raw extracted text from document parsers
            metadata: Document metadata from DocumentProcessingOrchestrator

        Returns:
            ParsedDocument with classified blocks
        """
        stage = create_stage_timer("parse")
        file_name = metadata.get("fileName", "")
        file_format = metadata.get("documentType", "unknown")

        doc = ParsedDocument(
            file_name=file_name,
            file_format=file_format,
            raw_text=text,
            metadata=metadata,
            parser_used=metadata.get("documentType", "unknown"),
        )

        if not text or not text.strip():
            stage = finish_stage(stage)
            doc.stage_log = stage
            return doc

        lines = text.split("\n")
        blocks: List[DocumentBlock] = []
        tables: List[Dict[str, Any]] = []
        current_table_rows: List[str] = []
        in_table = False
        table_idx = 0

        for line_num, line in enumerate(lines, 1):
            block = classify_line(line, line_num)

            # Accumulate table rows
            if block.block_type == BLOCK_TABLE:
                if block.metadata.get("marker"):
                    if "[TABLE" in block.content and not in_table:
                        in_table = True
                        current_table_rows = []
                        table_idx += 1
                    elif "[/TABLE" in block.content and in_table:
                        in_table = False
                        if current_table_rows:
                            tables.append({
                                "index": table_idx,
                                "rows": current_table_rows,
                                "position": {"lineStart": block.position.get("line", 0) - len(current_table_rows)},
                            })
                        current_table_rows = []
                elif in_table:
                    current_table_rows.append(block.content)
                else:
                    blocks.append(block)
            elif block.block_type != BLOCK_EMPTY:
                blocks.append(block)

        # Handle unclosed table
        if current_table_rows:
            tables.append({"index": table_idx + 1, "rows": current_table_rows, "position": {}})

        # Extract form widgets from metadata
        form_widgets = []
        detected = metadata.get("detected_structure", {}) if isinstance(metadata.get("detected_structure"), dict) else {}
        if detected.get("form_widgets_count", 0) > 0:
            for block in blocks:
                if block.block_type == BLOCK_FIELD_INPUT:
                    form_widgets.append({
                        "name": block.content,
                        "widgetType": block.metadata.get("widgetType", "text"),
                    })

        doc.blocks = blocks
        doc.tables = tables
        doc.form_widgets = form_widgets

        stage.items_out = len(blocks)
        stage.details = {
            "totalLines": len(lines),
            "totalBlocks": len(blocks),
            "headings": sum(1 for b in blocks if b.block_type == BLOCK_HEADING),
            "fieldLabels": sum(1 for b in blocks if b.block_type == BLOCK_FIELD_LABEL),
            "tables": len(tables),
            "formWidgets": len(form_widgets),
            "formMarkers": sum(1 for b in blocks if b.block_type == BLOCK_FORM_MARKER),
        }

        stage = finish_stage(stage)
        doc.stage_log = stage

        logger.info(
            f"Phase1: {len(blocks)} blocks, {stage.details['headings']} headings, "
            f"{stage.details['fieldLabels']} field labels, {len(tables)} tables, "
            f"{stage.details['formMarkers']} form markers ({stage.duration_ms:.0f}ms)"
        )

        return doc


# Singleton
phase1_parser = Phase1Parser()
