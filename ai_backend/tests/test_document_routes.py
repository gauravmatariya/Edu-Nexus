import pytest
from unittest.mock import patch, AsyncMock
from io import BytesIO


@pytest.fixture
def dummy_file():
    return ("test.txt", BytesIO(b"Hello world"), "text/plain")


@pytest.mark.asyncio
async def test_process_document_success(client, dummy_file):
    with patch("app.api.routes.v1.document.EnterpriseAIOrchestrator.process_document") as mock_process:
        mock_process.return_value = {
            "success": True,
            "bundleName": "Test Bundle",
            "modules": [{"name": "mod", "icon": "📝", "fields": [{"name": "testField", "label": "Test Field", "type": "text", "required": False}]}],
            "metadata": {
                "format": "text",
                "fileName": "test.txt",
                "needsMultimodal": False,
            }
        }

        response = client.post(
            "/api/v1/document/process", 
            files={"document": dummy_file},
            data={"user_id": "test_user", "institute_id": "test_inst"}
        )

        assert response.status_code == 200
        data = response.json()

        assert data["success"] is True
        assert data["bundleName"] == "Test Bundle"
        assert len(data["modules"]) == 1
        assert data["metadata"]["format"] == "text"


@pytest.mark.asyncio
async def test_process_document_failure(client, dummy_file):
    with patch("app.api.routes.v1.document.EnterpriseAIOrchestrator.process_document") as mock_process:
        mock_process.side_effect = Exception("Orchestrator failed internally")

        response = client.post(
            "/api/v1/document/process", 
            files={"document": dummy_file},
            data={"user_id": "test_user", "institute_id": "test_inst"}
        )

        assert response.status_code == 500
        assert "Orchestrator failed internally" in response.json()["detail"]
