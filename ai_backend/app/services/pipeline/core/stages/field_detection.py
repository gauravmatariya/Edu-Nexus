import re
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.fields")


class FieldDetectionStage(PipelineStage):
    """
    Stage 9: Converts generic structure nodes (LABEL, INPUT_AREA, TABLE) into
    semantic FIELD nodes (Text, Number, Date, Checkbox, Table Input).

    Phase 2: Propagates source_ref and is_serial_number from source LABEL nodes
    to the generated FIELD nodes for full traceability. Also skips serial-number
    labeled columns so they never produce fields.
    """

    @property
    def stage_name(self) -> str:
        return "FieldDetection"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.success = False
            result.errors.append("No root node found.")
            return context

        self._detect_fields_recursive(context.root_node, result)
        return context

    def _detect_fields_recursive(self, node: DocumentNode, result: StageResult):
        # We only append fields to SECTIONs.
        if node.node_type == "SECTION":
            new_children = []
            skip_next = False

            for i, child in enumerate(node.children):
                if skip_next:
                    skip_next = False
                    continue

                if child.node_type == "TABLE":
                    field_node = self._create_field_node(
                        field_name=f"Table Input {i+1}",
                        field_type="table",
                        source_node=child,
                        confidence=95.0,
                    )
                    new_children.append(field_node)

                elif child.node_type == "LABEL":
                    # Phase 2: Skip serial number labels entirely
                    if child.is_serial_number:
                        continue

                    field_type, conf = self._infer_field_type(child.text)

                    if (
                        i + 1 < len(node.children)
                        and node.children[i + 1].node_type == "INPUT_AREA"
                    ):
                        # Geometric pair detected
                        field_node = self._create_field_node(
                            field_name=child.text.replace(":", "").strip(),
                            field_type=field_type,
                            source_node=child,
                            confidence=max(90.0, conf),
                        )
                        new_children.append(field_node)
                        skip_next = True
                    else:
                        # Orphan label — still infer as field
                        field_node = self._create_field_node(
                            field_name=child.text.replace(":", "").strip(),
                            field_type=field_type,
                            source_node=child,
                            confidence=conf,
                        )
                        new_children.append(field_node)

                elif (
                    child.node_type == "CHECKBOX"
                    or "[ ]" in child.text
                    or "( )" in child.text
                ):
                    field_node = self._create_field_node(
                        field_name=child.text.replace("[ ]", "")
                        .replace("( )", "")
                        .strip(),
                        field_type="checkbox",
                        source_node=child,
                        confidence=98.0,
                    )
                    new_children.append(field_node)
                else:
                    new_children.append(child)

            node.children = new_children

        # Continue traversal for nested sections
        for child in node.children:
            self._detect_fields_recursive(child, result)

    def _infer_field_type(self, label: str) -> tuple[str, float]:
        """Infers the EduNexus field type based on label keywords."""
        label_lower = label.lower()
        if re.search(r"\b(date|dob|year|month)\b", label_lower):
            return "date", 85.0
        elif re.search(r"\b(email|e-mail)\b", label_lower):
            return "email", 90.0
        elif re.search(r"\b(phone|mobile|tel)\b", label_lower):
            return "phone", 90.0
        elif re.search(r"\b(amount|price|cost|age|qty|quantity|salary)\b", label_lower):
            return "number", 80.0
        elif re.search(r"\b(signature|sign)\b", label_lower):
            return "signature", 95.0
        elif re.search(r"\b(url|link|website|portal)\b", label_lower):
            return "url", 85.0
        elif re.search(r"\b(file|document|attachment|proof|upload)\b", label_lower):
            return "file", 80.0
        else:
            return "text", 70.0  # Default fallback

    def _create_field_node(
        self,
        field_name: str,
        field_type: str,
        source_node: DocumentNode,
        confidence: float,
    ) -> DocumentNode:
        """
        Create a FIELD node from a source LABEL/TABLE node.
        Phase 2: Inherits source_ref and is_serial_number for full traceability.
        Smart Data: Inherits sampleValues from LABEL metadata for AI knowledge.
        """
        return DocumentNode(
            node_type="FIELD",
            text=field_name,
            layout=source_node.layout,
            metadata={
                "fieldType": field_type,
                "confidence": confidence,
                "required": "*" in field_name,
                # Smart Data Preservation: carry over captured cell values
                "sampleValues": source_node.metadata.get("sampleValues", []),
            },
            # Phase 2: Propagate traceability from source node
            source_ref=source_node.source_ref,
            confidence=confidence / 100.0,
            is_serial_number=source_node.is_serial_number,
        )
