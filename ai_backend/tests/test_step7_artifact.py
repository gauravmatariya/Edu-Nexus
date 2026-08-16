import pytest
import os
from io import BytesIO
import openpyxl

from app.services.autofill.artifact_generator import ArtifactGenerator
from app.services.autofill.format_diff import FormatDiffValidator

def test_artifact_generation_and_diff():
    # 1. Create a dummy Excel template
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Test Template"
    
    # Add some formatting
    ws["A1"] = "Name:"
    ws["A1"].font = openpyxl.styles.Font(bold=True)
    ws["B1"] = ""
    
    ws["A2"] = "Age:"
    ws["B2"] = ""
    
    ws.merge_cells("C1:D2")
    
    template_stream = BytesIO()
    wb.save(template_stream)
    template_stream.seek(0)
    
    fields_to_inject = [
        {"name": "name", "suggested_value": "Dr. Smith"},
        {"name": "age", "suggested_value": 45}
    ]
    
    # 2. Generate artifact
    generated_stream, generated_filename, ext = ArtifactGenerator.generate(
        template_stream=template_stream,
        template_filename="template.xlsx",
        fields_to_inject=fields_to_inject,
        module_name="test_module",
        user_id="user123"
    )
    
    assert generated_stream is not None
    assert generated_filename.endswith(".xlsx")
    assert "user123" in generated_filename
    
    # 3. Check values in generated file
    generated_stream.seek(0)
    wb_gen = openpyxl.load_workbook(generated_stream, data_only=False)
    ws_gen = wb_gen.active
    
    assert ws_gen["B1"].value == "Dr. Smith"
    assert ws_gen["B2"].value == 45
    assert ws_gen["A1"].font.bold == True
    
    # 4. Check diff
    warnings = FormatDiffValidator.validate_excel_diff(template_stream, generated_stream)
    assert len(warnings) == 0  # No structural changes expected
