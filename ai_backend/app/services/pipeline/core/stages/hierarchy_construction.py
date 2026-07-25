from typing import List, Optional
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.hierarchy")


class HierarchyConstructionStage(PipelineStage):
    """
    Stage 5-8: Translates the geometric layout tree into a logical hierarchy tree:
    Collection -> Module -> Form -> Section -> Sub Section
    """

    @property
    def stage_name(self) -> str:
        return "HierarchyConstruction"

    def process(self, context: PipelineContext, result: StageResult) -> PipelineContext:
        if not context.root_node:
            result.success = False
            result.errors.append("No root node found.")
            return context

        # Create a new root for the logical hierarchy
        logical_root = DocumentNode(
            node_type="COLLECTION",
            text="Main Collection",
            metadata={"confidence": 100.0},
        )

        # Assumption: 1 Collection -> 1 Module -> N Forms
        module_node = DocumentNode(
            node_type="MODULE", text="Primary Module", metadata={"confidence": 100.0}
        )
        logical_root.add_child(module_node)

        if context.document_type == "spreadsheet":
            self._construct_spreadsheet_hierarchy(
                context.root_node, module_node, result
            )
        else:
            self._construct_document_hierarchy(context.root_node, module_node, result)

        # Replace physical tree with logical tree
        context.root_node = logical_root
        return context

    def _construct_spreadsheet_hierarchy(
        self, root: DocumentNode, module_node: DocumentNode, result: StageResult
    ):
        """Excel mapping: Sheet -> Form, Gap -> Section"""
        for sheet in root.children:
            if sheet.node_type != "PAGE":
                continue

            form_node = DocumentNode(
                node_type="FORM", text=sheet.text, metadata={"confidence": 100.0}
            )
            current_section = DocumentNode(
                node_type="SECTION", text="Section 1", metadata={"confidence": 95.0}
            )
            form_node.add_child(current_section)

            section_counter = 1
            last_row_idx = -1

            for row in sheet.children:
                if row.node_type != "TABLE_ROW":
                    continue

                row_idx = row.metadata.get("rowIndex", -1)

                # If there's a gap of more than 1 empty row, we create a new section
                if last_row_idx != -1 and (row_idx - last_row_idx) > 2:
                    section_counter += 1
                    current_section = DocumentNode(
                        node_type="SECTION",
                        text=f"Section {section_counter}",
                        metadata={"confidence": 90.0},
                    )
                    form_node.add_child(current_section)

                current_section.add_child(row)
                last_row_idx = row_idx

            module_node.add_child(form_node)

    def _construct_document_hierarchy(
        self, root: DocumentNode, module_node: DocumentNode, result: StageResult
    ):
        """Stack-based construction for PDFs/Word docs based on layout classifications."""

        current_form = DocumentNode(
            node_type="FORM", text="Form 1", metadata={"confidence": 90.0}
        )
        current_section = DocumentNode(
            node_type="SECTION", text="General", metadata={"confidence": 90.0}
        )
        current_form.add_child(current_section)
        module_node.add_child(current_form)

        form_counter = 1

        def traverse_and_reparent(node: DocumentNode):
            nonlocal current_form, current_section, form_counter

            if node.node_type == "HEADING_1":
                # Start new form
                form_counter += 1
                current_form = DocumentNode(
                    node_type="FORM", text=node.text, metadata={"confidence": 98.0}
                )
                current_section = DocumentNode(
                    node_type="SECTION", text="General", metadata={"confidence": 90.0}
                )
                current_form.add_child(current_section)
                module_node.add_child(current_form)
                # Don't append the heading itself to the tree, it became the Form's name
                return

            elif node.node_type == "HEADING_2":
                # Start new section
                current_section = DocumentNode(
                    node_type="SECTION", text=node.text, metadata={"confidence": 92.0}
                )
                current_form.add_child(current_section)
                return

            elif node.node_type in [
                "PARAGRAPH",
                "TABLE",
                "LABEL",
                "INPUT_AREA",
                "CHECKBOX",
            ]:
                # Preserve geometric structure inside the current section
                current_section.add_child(node)
                # Note: We stop traversal here because tables/paragraphs should keep their child cells/words intact
                return

            # If it's a PAGE node or unknown wrapper, keep digging
            for child in list(node.children):
                traverse_and_reparent(child)

        traverse_and_reparent(root)
