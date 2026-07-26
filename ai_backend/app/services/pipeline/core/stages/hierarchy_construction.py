from typing import List, Optional
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.hierarchy")


class HierarchyConstructionStage(PipelineStage):
    """
    Stage 5-8: Translates the geometric layout tree into a logical hierarchy tree:
    Collection -> Module -> Form -> Section -> Sub Section

    For spreadsheets with multiple detected TABLE sections, each section
    becomes its own Module -> Form -> Section subtree.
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

        if context.document_type == "spreadsheet":
            self._construct_spreadsheet_hierarchy(
                context.root_node, logical_root, result
            )
        else:
            # Non-spreadsheet: single module (legacy behavior)
            module_node = DocumentNode(
                node_type="MODULE", text="Primary Module", metadata={"confidence": 100.0}
            )
            logical_root.add_child(module_node)
            self._construct_document_hierarchy(context.root_node, module_node, result)

        # Replace physical tree with logical tree
        context.root_node = logical_root
        return context

    def _construct_spreadsheet_hierarchy(
        self, root: DocumentNode, collection_node: DocumentNode, result: StageResult
    ):
        """
        Multi-section spreadsheet mapping:
        - Each detected TABLE section -> its own Module -> Form -> Section
        - If no TABLE sections exist, falls back to legacy 1-module-per-sheet behavior
        """
        module_counter = 0

        for sheet in root.children:
            if sheet.node_type != "PAGE":
                continue

            # Check if the parser detected structured TABLE sections
            table_sections = [
                child for child in sheet.children if child.node_type == "TABLE"
            ]

            if table_sections:
                # ── Multi-section mode: each TABLE → Module ──
                for table_node in table_sections:
                    module_counter += 1
                    section_title = table_node.metadata.get(
                        "sectionTitle", f"Section {module_counter}"
                    )

                    module_node = DocumentNode(
                        node_type="MODULE",
                        text=section_title,
                        metadata={
                            "confidence": 95.0,
                            "sourceSheet": sheet.text,
                            "sectionIndex": table_node.metadata.get("sectionIndex", 0),
                        },
                    )

                    form_node = DocumentNode(
                        node_type="FORM",
                        text=section_title,
                        metadata={"confidence": 95.0},
                    )

                    # Build section from table rows
                    current_section = DocumentNode(
                        node_type="SECTION",
                        text="Data",
                        metadata={"confidence": 90.0},
                    )
                    form_node.add_child(current_section)

                    for row in table_node.children:
                        if row.node_type == "TABLE_ROW":
                            # Convert header row cells to LABEL nodes for field detection
                            if row.metadata.get("isHeader"):
                                for cell in row.children:
                                    if cell.node_type == "CELL" and cell.text.strip():
                                        label_node = DocumentNode(
                                            node_type="LABEL",
                                            text=cell.text.strip() + ":",
                                            layout=cell.layout,
                                            metadata={
                                                "confidence": 90.0,
                                                "fromHeader": True,
                                                "colIndex": cell.metadata.get("colIndex"),
                                            },
                                        )
                                        current_section.add_child(label_node)
                            else:
                                current_section.add_child(row)

                    module_node.add_child(form_node)
                    collection_node.add_child(module_node)

            else:
                # ── Legacy fallback: no TABLE sections detected, 1 module per sheet ──
                module_counter += 1
                module_node = DocumentNode(
                    node_type="MODULE",
                    text=sheet.text or f"Sheet {module_counter}",
                    metadata={"confidence": 85.0, "sourceSheet": sheet.text},
                )

                form_node = DocumentNode(
                    node_type="FORM",
                    text=sheet.text,
                    metadata={"confidence": 85.0},
                )
                current_section = DocumentNode(
                    node_type="SECTION",
                    text="Section 1",
                    metadata={"confidence": 80.0},
                )
                form_node.add_child(current_section)

                section_counter = 1
                last_row_idx = -1

                for row in sheet.children:
                    if row.node_type != "TABLE_ROW":
                        continue

                    row_idx = row.metadata.get("rowIndex", -1)

                    # Gap of more than 1 empty row → new section
                    if last_row_idx != -1 and (row_idx - last_row_idx) > 2:
                        section_counter += 1
                        current_section = DocumentNode(
                            node_type="SECTION",
                            text=f"Section {section_counter}",
                            metadata={"confidence": 80.0},
                        )
                        form_node.add_child(current_section)

                    current_section.add_child(row)
                    last_row_idx = row_idx

                module_node.add_child(form_node)
                collection_node.add_child(module_node)

        # If no modules were created at all, create a placeholder
        if not collection_node.children:
            module_node = DocumentNode(
                node_type="MODULE",
                text="Empty Document",
                metadata={"confidence": 50.0},
            )
            collection_node.add_child(module_node)
            result.warnings.append(
                "No worksheets produced any modules. The document may be empty or "
                "contain only decorative content."
            )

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
