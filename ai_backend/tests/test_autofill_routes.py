import pytest
from unittest.mock import patch
from app.schemas.autofill_schemas import AutoFillResponse


@pytest.fixture
def mock_autofill_payload():
    return {
        "module_id": "mod_123",
        "user_id": "user_123",
        "institute_id": "inst_123",
        "fields": [{"name": "first_name", "type": "text"}],
    }


@pytest.mark.asyncio
async def test_analyze_autofill_success(client, mock_autofill_payload):
    with patch("app.api.routes.v1.autofill.SmartAutoFillEngine.process") as mock_process:
        mock_process.return_value = AutoFillResponse(
            success=True,
            fields=[{
                "name": "first_name",
                "value": "John",
                "confidence": 0.95,
                "source": "Historical"
            }],
            metrics={"historical_hits": 1},
            warnings=[]
        )

        response = client.post("/api/v1/autofill/analyze", json=mock_autofill_payload)

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["fields"][0]["value"] == "John"


@pytest.mark.asyncio
async def test_analyze_autofill_missing_fields(client):
    response = client.post(
        "/api/v1/autofill/analyze",
        json={"module_id": "mod_123", "user_id": "user_123"},
    )
    # Pydantic validation catches missing fields
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_approve_autofill_success(client):
    payload = {
        "user_id": "user_123",
        "institute_id": "inst_123",
        "approved_fields": [
            {"name": "first_name", "value": "John", "source": "LLM"}
        ],
        "rejected_fields": []
    }

    with patch("app.api.routes.v1.autofill.AutoFillLearningEngine.learn_approved") as mock_learn:
        mock_learn.return_value = 1

        response = client.post("/api/v1/autofill/approve", json=payload)

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["learned_count"] == 1
