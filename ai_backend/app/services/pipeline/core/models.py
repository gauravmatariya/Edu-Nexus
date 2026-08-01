import uuid
from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional


@dataclass
class LayoutMetadata:
    """
    Spatial and typographic properties of a document element.

    Phase 2 additions: background_color, border_style, indent_level, alignment
    give the spreadsheet parser the signals it needs to detect section boundaries
    from formatting changes (color break, border reset, indentation change).
    """

    page_number: int = 1
    x: Optional[float] = None
    y: Optional[float] = None
    width: Optional[float] = None
    height: Optional[float] = None
    font_size: Optional[float] = None
    is_bold: bool = False
    is_italic: bool = False
    font_family: Optional[str] = None

    # Phase 2: Additional formatting signals for section boundary detection
    background_color: Optional[str] = None   # hex string e.g. "FF5733" or None
    border_style: Optional[str] = None       # 'thin' | 'medium' | 'thick' | None
    indent_level: int = 0                    # 0=none, 1+ = indented
    alignment: Optional[str] = None          # 'left' | 'center' | 'right' | 'general'

    def to_dict(self) -> Dict[str, Any]:
        return {
            "page": self.page_number,
            "x": self.x,
            "y": self.y,
            "w": self.width,
            "h": self.height,
            "fontSize": self.font_size,
            "bold": self.is_bold,
            "italic": self.is_italic,
            "fontFamily": self.font_family,
            "backgroundColor": self.background_color,
            "borderStyle": self.border_style,
            "indentLevel": self.indent_level,
            "alignment": self.alignment,
        }


@dataclass
class DocumentNode:
    """
    Rich intermediate representation replacing flattened strings.
    Forms a tree structure mapping out the entire document.

    Phase 2 additions:
      - source_ref: Full traceability chain carried from parser to final field output.
        Shape: { "sheet": str, "headerRow": int, "rowIndex": int,
                 "colIndex": int, "coordinate": str, "sectionTitle": str,
                 "sectionIndex": int, "page": int }
      - confidence: Per-node confidence 0.0–1.0 for bottom-up aggregation.
      - is_decorative: Parser hint — do not generate a field from this node.
      - is_serial_number: Parser hint — this is a Sr.No/S.No column, skip entirely.
    """

    node_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    node_type: str = (
        "UNKNOWN"  # ROOT, PAGE, HEADING, PARAGRAPH, TABLE, ROW, CELL, IMAGE, etc.
    )
    text: str = ""

    layout: Optional[LayoutMetadata] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    parent: Optional["DocumentNode"] = None
    children: List["DocumentNode"] = field(default_factory=list)

    # Phase 2: Intermediate Document Model fields
    source_ref: Dict[str, Any] = field(default_factory=dict)
    confidence: float = 1.0
    is_decorative: bool = False
    is_serial_number: bool = False

    def add_child(self, child: "DocumentNode"):
        child.parent = self
        self.children.append(child)

    def to_dict(self, include_children: bool = True) -> Dict[str, Any]:
        data = {
            "id": self.node_id,
            "type": self.node_type,
            "text": self.text,
            "metadata": self.metadata,
        }
        if self.layout:
            data["layout"] = self.layout.to_dict()
        if self.source_ref:
            data["sourceRef"] = self.source_ref
        if include_children:
            data["children"] = [c.to_dict() for c in self.children]
        return data


@dataclass
class IDMSection:
    """Unified representation of a document section."""
    section_id: str
    title: str
    nodes: List[DocumentNode] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class StageResult:
    """Result returned by a single pipeline stage."""

    stage_name: str
    success: bool = True
    duration_ms: float = 0.0
    errors: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class PipelineContext:
    """
    The main state object passed through the pipeline.
    It carries the original file, the structural node tree, and the
    evolving extracted entities (forms, fields).

    Phase 2 additions:
      - review_flags: Structured flags from ConfidenceValidatorStage.
        Each flag carries level, name, confidence, reason, and suggestions.
    """

    file_name: str
    mime_type: str
    file_size_bytes: int

    # Evolving data structures
    document_type: str = "unknown"
    root_node: Optional[DocumentNode] = None

    # Detected entities (populated in later stages)
    collections: List[Dict[str, Any]] = field(default_factory=list)
    modules: List[Dict[str, Any]] = field(default_factory=list)
    forms: List[Dict[str, Any]] = field(default_factory=list)
    sections: List[Dict[str, Any]] = field(default_factory=list)
    fields: List[Dict[str, Any]] = field(default_factory=list)
    relationships: List[Dict[str, Any]] = field(default_factory=list)

    # Phase 2: Review flags from ConfidenceValidatorStage
    review_flags: List[Dict[str, Any]] = field(default_factory=list)

    # Tracking
    stage_results: List[StageResult] = field(default_factory=list)
    global_metadata: Dict[str, Any] = field(default_factory=dict)

    def add_result(self, result: StageResult):
        self.stage_results.append(result)
