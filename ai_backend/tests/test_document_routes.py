import pytest
from unittest.mock import patch, AsyncMock
from io import BytesIO


@pytest.fixture
def dummy_file():
    return ("test.txt", BytesIO(b"Hello world"), "text/plain")


@pytest.mark.asyncio
async def test_analyze_document_success(client, dummy_file):
    with patch("app.api.routes.v1.document.parse_document") as mock_parse:
        mock_parse.return_value = {
            "text": "Hello world",
            "metadata": {
                "format": "text",
                "fileName": "test.txt",
                "needsMultimodal": False,
            },
        }

        with patch("app.api.routes.v1.document.chat_completion") as mock_chat:
            mock_chat.return_value = """{"bundleName": "Test Bundle", "modules": [{"name": "mod", "icon": "📝", "fields": [{"name": "testField", "label": "Test Field", "type": "text", "required": false}]}]}"""

            response = client.post(
                "/api/document/analyze", files={"document": dummy_file}
            )

            assert response.status_code == 200
            data = response.json()

            assert data["success"] is True
            assert data["bundleName"] == "Test Bundle"
            assert len(data["modules"]) == 1
            assert data["metadata"]["format"] == "text"


@pytest.mark.asyncio
async def test_analyze_document_invalid_json(client, dummy_file):
    with patch("app.api.routes.v1.document.parse_document") as mock_parse:
        mock_parse.return_value = {
            "text": "Hello world",
            "metadata": {
                "format": "text",
                "fileName": "test.txt",
                "needsMultimodal": False,
            },
        }

        with patch("app.api.routes.v1.document.chat_completion") as mock_chat:
            mock_chat.return_value = """Invalid Output Not JSON"""

            response = client.post(
                "/api/document/analyze", files={"document": dummy_file}
            )

            assert response.status_code == 502
            assert "AI returned unexpected results" in response.json()["detail"]
