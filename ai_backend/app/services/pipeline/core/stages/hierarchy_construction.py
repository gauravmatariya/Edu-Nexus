import re
from typing import List, Optional
from app.core.logger import logging
from app.services.pipeline.core.stage import PipelineStage
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult

logger = logging.getLogger("ai_backend.pipeline.stages.hierarchy")


def _is_generic_name(name: str) -> bool:
    """Check if a module name is generic and should be replaced."""
    if not name:
        return True
    cleaned = name.strip()
    # Pure number
    try:
        float(cleaned.replace(",", ""))
        return True
    except ValueError:
        pass
    # "Table N" pattern
    if re.match(r"^Table\s+\d+$", cleaned, re.IGNORECASE):
        return True
    # Very short (1-2 chars)
    if len(cleaned) <= 2:
        return True
    return False


def _derive_name_from_headers(header_cells: list) -> str:
    """Build a readable module name from header cell values."""
    if not header_cells:
        return "Untitled Section"
    # Use first 3-4 meaningful headers
    meaningful = [h for h in header_cells if h and len(h.strip()) > 1][:4]
    if meaningful:
        return " | ".join(meaningful)
    return "Untitled Section"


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
        - Header row cells -> LABEL nodes (for field detection)
        - Data rows stay as TABLE_ROW nodes
        - Module naming: sectionTitle > header-derived name > fallback
        """
        module_counter = 0

        for sheet in root.children:
            if sheet.node_type != "PAGE":
                continue

            table_sections = [
                child for child in sheet.children if child.node_type == "TABLE"
            ]

            if table_sections:
                for table_node in table_sections:
                    module_counter += 1

                    # ── Determine module name ──
                    section_title = table_node.metadata.get("sectionTitle")
                    header_cells = table_node.metadata.get("headerCells", [])

                    if _is_generic_name(section_title):
                        # Try to derive from header cells
                        derived = _derive_name_from_headers(header_cells)
                        module_name = derived if not _is_generic_name(derived) else f"Section {module_counter}"
                    else:
                        module_name = section_title

                    # Phase 2: Source traceability on MODULE/FORM/SECTION nodes
                    table_source_ref = table_node.source_ref or {}

                    module_node = DocumentNode(
                        node_type="MODULE",
                        text=module_name,
                        metadata={
                            "confidence": 95.0,
                            "sourceSheet": sheet.text,
                            "sectionIndex": table_node.metadata.get("sectionIndex", 0),
                            "originalTitle": section_title,
                        },
                        source_ref=table_source_ref,
                        confidence=table_node.confidence,
                    )

                    form_node = DocumentNode(
                        node_type="FORM",
                        text=module_name,
                        metadata={"confidence": 95.0},
                        source_ref=table_source_ref,
                    )

                    current_section = DocumentNode(
                        node_type="SECTION",
                        text="Fields",
                        metadata={"confidence": 90.0},
                        source_ref=table_source_ref,
                    )
                    form_node.add_child(current_section)

                    # ── Convert header row cells to LABEL nodes for field detection ──
                    # Also collect data row values per physical column for AI knowledge
                    seen_labels: set = set()
                    header_col_order: list = []  # [(physicalColIndex, label_text), ...]

                    for row in table_node.children:
                        if row.node_type == "TABLE_ROW" and row.metadata.get("isHeader"):
                            for cell in row.children:
                                if cell.node_type == "CELL" and cell.text.strip():
                                    label_text = cell.text.strip()

                                    # Deduplicate: skip if we've already emitted this label
                                    if label_text.lower() in seen_labels:
                                        continue
                                    seen_labels.add(label_text.lower())

                                    phys_col = cell.metadata.get("physicalColIndex", len(header_col_order))
                                    header_col_order.append((phys_col, label_text))

                                    label_node = DocumentNode(
                                        node_type="LABEL",
                                        text=label_text + ":",
                                        layout=cell.layout,
                                        metadata={
                                            "confidence": 90.0,
                                            "fromHeader": True,
                                            "colIndex": cell.metadata.get("colIndex"),
                                            "physicalColIndex": phys_col,
                                        },
                                        # Phase 2: Propagate traceability from CELL to LABEL
                                        source_ref=cell.source_ref,
                                        is_serial_number=cell.is_serial_number,
                                        confidence=0.90,
                                    )
                                    current_section.add_child(label_node)

                    # ── Capture data row values per column (Smart Data Preservation) ──
                    # Build a map: physicalColIndex -> [value1, value2, ...]
                    col_data_map: dict = {phys: [] for phys, _ in header_col_order}
                    for row in table_node.children:
                        if row.node_type == "TABLE_ROW" and not row.metadata.get("isHeader"):
                            row_cells_by_phys = {
                                cell.metadata.get("physicalColIndex", 999): cell.text.strip()
                                for cell in row.children
                                if cell.node_type == "CELL" and cell.text.strip()
                            }
                            for phys_col, _ in header_col_order:
                                val = row_cells_by_phys.get(phys_col)
                                if val:
                                    col_data_map.setdefault(phys_col, []).append(val)

                    # Attach sampleValues metadata to each LABEL node for module_generation
                    for label_node in current_section.children:
                        if label_node.node_type == "LABEL":
                            phys_col = label_node.metadata.get("physicalColIndex")
                            if phys_col is not None and phys_col in col_data_map:
                                label_node.metadata["sampleValues"] = col_data_map[phys_col][:50]  # cap at 50

                    # Store full record rows on MODULE node for export fidelity
                    records = []
                    for row in table_node.children:
                        if row.node_type == "TABLE_ROW" and not row.metadata.get("isHeader"):
                            rec = {}
                            for cell in row.children:
                                if cell.node_type == "CELL" and cell.text.strip():
                                    phys = cell.metadata.get("physicalColIndex", 999)
                                    # Find the label for this column
                                    for hphys, hlabel in header_col_order:
                                        if hphys == phys:
                                            rec[hlabel] = cell.text.strip()
                                            break
                            if rec:
                                records.append(rec)
                    module_node.metadata["importedRecords"] = records

                    module_node.add_child(form_node)
                    collection_node.add_child(module_node)

            else:
                # ── Legacy fallback: no TABLE sections, 1 module per sheet ──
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

        if not collection_node.children:
            module_node = DocumentNode(
                node_type="MODULE",
                text="Empty Document",
                metadata={"confidence": 50.0},
            )
            collection_node.add_child(module_node)
            result.warnings.append(
                "No worksheets produced any modules. The document may be empty."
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
                form_counter += 1
                current_form = DocumentNode(
                    node_type="FORM", text=node.text, metadata={"confidence": 98.0}
                )
                current_section = DocumentNode(
                    node_type="SECTION", text="General", metadata={"confidence": 90.0}
                )
                current_form.add_child(current_section)
                module_node.add_child(current_form)
                return

            elif node.node_type == "HEADING_2":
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
                current_section.add_child(node)
                return

            for child in list(node.children):
                traverse_and_reparent(child)

        traverse_and_reparent(root)
