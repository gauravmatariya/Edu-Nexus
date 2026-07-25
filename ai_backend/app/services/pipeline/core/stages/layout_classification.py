from typing import List, Tuple
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.layout")

class LayoutClassificationStage(PipelineStage):
    """
    Stage 4: Analyzes geometric & typographic properties to assign structural roles
    to paragraphs and tables (e.g., HEADING_1, HEADING_2, INPUT_AREA).
    """

    @property
    def stage_name(self) -> str:
        return "LayoutClassification"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.success = False
            result.errors.append("No root node found in context.")
            return context

        # 1. Compute Document Baseline Font Metrics
        baseline_size, is_bold_dominant = self._compute_baseline(context.root_node)
        result.metadata["baseline_font_size"] = baseline_size
        
        # 2. Classify Nodes
        self._classify_nodes_recursive(context.root_node, baseline_size, result)

        return context

    def _compute_baseline(self, root: DocumentNode) -> Tuple[float, bool]:
        """Calculates the median font size to determine what constitutes a heading."""
        sizes = []
        bold_count = 0
        
        def traverse(node: DocumentNode):
            if node.layout and node.layout.font_size:
                sizes.append(node.layout.font_size)
                if node.layout.is_bold:
                    bold_count += 1
            for child in node.children:
                traverse(child)
                
        traverse(root)
        
        if not sizes:
            return 11.0, False  # Fallback standard
            
        sizes.sort()
        median_size = sizes[len(sizes) // 2]
        is_bold_dominant = (bold_count / len(sizes)) > 0.5 if sizes else False
        
        return median_size, is_bold_dominant

    def _classify_nodes_recursive(self, node: DocumentNode, baseline_size: float, result: StageResult):
        # We only classify PARAGRAPH and HEADING (which might have been loosely set by parser)
        if node.node_type in ["PARAGRAPH", "HEADING"]:
            text_len = len(node.text.strip())
            
            # Use deterministic layout logic
            if node.layout and node.layout.font_size:
                size_diff = node.layout.font_size - baseline_size
                is_bold = node.layout.is_bold
                
                # Rule 1: HEADING_1 (Large, Bold, Short)
                if size_diff >= 4.0 and text_len < 100:
                    node.node_type = "HEADING_1"
                    node.metadata["confidence"] = 98.0
                    
                # Rule 2: HEADING_2 (Slightly larger, or bold, Short)
                elif (size_diff >= 1.5 or is_bold) and text_len < 120 and text_len > 2:
                    # Exclude things that look like form labels (e.g., "Name: ")
                    if ":" in node.text:
                        node.node_type = "LABEL"
                        node.metadata["confidence"] = 95.0
                    else:
                        node.node_type = "HEADING_2"
                        node.metadata["confidence"] = 92.0
                        
                # Rule 3: LABEL or FIELD
                elif ":" in node.text and text_len < 50:
                    node.node_type = "LABEL"
                    node.metadata["confidence"] = 85.0
                    
                # Rule 4: Standard PARAGRAPH
                else:
                    node.node_type = "PARAGRAPH"
                    node.metadata["confidence"] = 100.0
            
            # Check for input area cues
            if "___" in node.text or "..." in node.text:
                node.node_type = "INPUT_AREA"
                node.metadata["confidence"] = 95.0

        elif node.node_type == "TABLE":
            # For now, tables are fully preserved. We could classify LAYOUT vs DATA table here.
            node.metadata["confidence"] = 100.0

        for child in node.children:
            self._classify_nodes_recursive(child, baseline_size, result)
