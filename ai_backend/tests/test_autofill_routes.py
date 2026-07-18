import pytest
from unittest.mock import patch, AsyncMock

@pytest.fixture
def mock_autofill_payload():
    return {
        "userId": "user123",
        "instituteId": "inst123",
        "moduleId": "mod123",
        "fields": [
            {"name": "firstName", "label": "First Name", "type": "text"}
        ]
    }

@pytest.mark.asyncio
async def test_analyze_autofill_success(client, mock_autofill_payload):
    with patch("app.api.routes.autofill.analyze_fields") as mock_analyze:
        mock_analyze.return_value = {
            "fields": [
                {
                    "fieldName": "firstName",
                    "originalLabel": "First Name",
                    "standardKey": "first_name",
                    "semanticConfidence": 100,
                    "matchType": "direct",
                    "hasSuggestion": True,
                    "suggestedValue": "John",
                    "source": "knowledge_base",
                    "sourceConfidence": 95
                }
            ],
            "stats": {
                "total": 1,
                "filled": 1,
                "missing": 0,
                "matched_keys": ["first_name"]
            }
        }
        
        response = client.post("/api/autofill/analyze", json=mock_autofill_payload)
        assert response.status_code == 200
        
        data = response.json()
        assert data["success"] is True
        assert len(data["fields"]) == 1
        assert data["fields"][0]["suggestedValue"] == "John"
        assert data["stats"]["filled"] == 1

@pytest.mark.asyncio
async def test_learn_autofill_success(client, mock_autofill_payload):
    # For learn we need entries not fields
    mock_autofill_payload["entries"] = mock_autofill_payload.pop("fields")
    mock_autofill_payload["entries"][0]["value"] = "John"
    
    with patch("app.api.routes.autofill.background_learn_values") as mock_learn:
        mock_learn.return_value = None
        
        response = client.post("/api/autofill/learn", json=mock_autofill_payload)
        assert response.status_code == 200
        
        data = response.json()
        assert data["success"] is True
        assert "background" in data["message"].lower()
