import uuid
from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional


@dataclass
class LayoutMetadata:
    """Spatial and typographic properties of a document element."""

    page_number: int = 1
    x: Optional[float] = None
    y: Optional[float] = None
    width: Optional[float] = None
    height: Optional[float] = None
    font_size: Optional[float] = None
    is_bold: bool = False
    is_italic: bool = False
    font_family: Optional[str] = None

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
        }


@dataclass
class DocumentNode:
    """
    Rich intermediate representation replacing flattened strings.
    Forms a tree structure mapping out the entire document.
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
        if include_children:
            data["children"] = [c.to_dict() for c in self.children]
        return data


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
    The main state object passed through the 15-stage pipeline.
    It carries the original file, the structural node tree, and the
    evolving extracted entities (forms, fields).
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

    # Tracking
    stage_results: List[StageResult] = field(default_factory=list)
    global_metadata: Dict[str, Any] = field(default_factory=dict)

    def add_result(self, result: StageResult):
        self.stage_results.append(result)
