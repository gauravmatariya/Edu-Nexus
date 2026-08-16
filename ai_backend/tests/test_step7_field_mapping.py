import pytest
from app.schemas.form_schema import FormFieldSchema, FormFieldType
from app.services.autofill.field_mapping import FieldMappingEngine
from app.services.autofill.transformation import FieldTransformationEngine
from app.services.autofill.decision_engine import AutofillDecisionEngine
from app.schemas.autofill_schemas import AutofillDecision, FieldStatus

# Data keys match the canonical alias names so alias matching can succeed
@pytest.fixture
def available_data():
    return {
        "faculty_name": "Dr. Smith",
        "head of department": "Dr. Jones",   # AliasEngine: 'hod' -> 'Head of Department'
        "no_of_students": 50,
        "date_of_joining": "2020-01-15T00:00:00Z",
        "is_active": "true"
    }

@pytest.fixture
def mapping_engine(available_data):
    return FieldMappingEngine(available_data)


def test_exact_match(mapping_engine):
    field = FormFieldSchema(field_id="f1", label="Faculty Name", key="faculty_name", type=FormFieldType.TEXT)
    matched_key, conf, method = mapping_engine.map_field(field)
    assert matched_key == "faculty_name"
    assert conf == 1.0
    assert method == "exact_match"


def test_normalized_match(mapping_engine):
    # key is 'Faculty Name' (title-case) — should normalize to 'faculty name'
    # which matches normalized key of 'faculty_name' -> 'faculty name'
    field = FormFieldSchema(field_id="f2", label="Faculty Name", key="Faculty Name", type=FormFieldType.TEXT)
    matched_key, conf, method = mapping_engine.map_field(field)
    assert matched_key == "faculty_name"
    assert conf >= 0.90  # normalized match confidence is 0.95 or higher
    assert method == "normalized_match"


def test_alias_match(mapping_engine):
    # label 'HOD' normalized is 'hod', AliasEngine resolves to 'Head of Department'
    # which after normalization matches the data key 'head of department'
    field = FormFieldSchema(field_id="f3", label="HOD", key="hod", type=FormFieldType.TEXT)
    matched_key, conf, method = mapping_engine.map_field(field)
    assert matched_key == "head of department"
    assert conf == 0.90
    assert method == "alias_match"


def test_fuzzy_match(mapping_engine):
    # 'num of students' is close to 'no_of_students' via fuzzy
    field = FormFieldSchema(field_id="f4", label="Num of Students", key="num_of_students", type=FormFieldType.NUMBER)
    matched_key, conf, method = mapping_engine.map_field(field)
    assert matched_key == "no_of_students"
    assert conf >= 0.82
    assert method == "fuzzy_match"


def test_no_match(mapping_engine):
    field = FormFieldSchema(field_id="f5", label="XYZ QRST ABCDEF", key="xyz_qrst_abcdef", type=FormFieldType.TEXT)
    matched_key, conf, method = mapping_engine.map_field(field)
    assert matched_key is None
    assert conf == 0.0
    assert method == "no_match"


def test_transformation():
    # Test date formatting
    transformed = FieldTransformationEngine.apply_transform("2020-01-15T00:00:00Z", "date_format:%Y-%m-%d")
    assert transformed == "2020-01-15"
    
    # Test boolean
    transformed = FieldTransformationEngine.apply_transform("true", "boolean_yes_no")
    assert transformed == "Yes"
    
    # Test sum
    transformed = FieldTransformationEngine.apply_transform([10, 20, 30], "sum")
    assert transformed == 60.0
    
    # Test join_comma
    transformed = FieldTransformationEngine.apply_transform(["A", "B", "C"], "join_comma")
    assert transformed == "A, B, C"


def test_decision_engine_fill():
    field = FormFieldSchema(field_id="f6", label="Active", key="active", type=FormFieldType.TEXT)
    decision, status, reasoning = AutofillDecisionEngine.decide(field, "Yes", 0.90, "alias_match")
    assert decision == AutofillDecision.FILL
    assert status == FieldStatus.AVAILABLE


def test_decision_engine_needs_review():
    field = FormFieldSchema(field_id="f7", label="Active", key="active", type=FormFieldType.TEXT)
    # Confidence between min (0.65) and review threshold (0.85)
    decision, status, reasoning = AutofillDecisionEngine.decide(field, "Yes", 0.75, "fuzzy_match")
    assert decision == AutofillDecision.NEEDS_REVIEW


def test_decision_engine_missing_required():
    field = FormFieldSchema(field_id="f8", label="Active", key="active", type=FormFieldType.TEXT, required=True)
    decision, status, reasoning = AutofillDecisionEngine.decide(field, None, 0.0, "no_match")
    assert decision == AutofillDecision.LEAVE_BLANK
    assert status == FieldStatus.MISSING


def test_decision_engine_missing_optional():
    field = FormFieldSchema(field_id="f9", label="Active", key="active", type=FormFieldType.TEXT, required=False)
    decision, status, reasoning = AutofillDecisionEngine.decide(field, None, 0.0, "no_match")
    assert decision == AutofillDecision.LEAVE_BLANK
    assert status == FieldStatus.NOT_APPLICABLE

