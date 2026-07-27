import pytest
from unittest.mock import patch, AsyncMock
from app.core.config import settings


def test_status_authorized(client):
    response = client.get(f"{settings.API_V1_STR}/status")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "ai_backend"
    assert "components" in data
    assert "system" in data


@pytest.mark.asyncio
async def test_test_connection_success(client):
    with patch("app.services.ai.manager.ai_manager.is_configured", return_value=True):
        with patch("app.services.ai.manager.ai_manager.get_status", return_value={"primary": "groq", "configured": True}):
            with patch("app.services.ai.groq.GroqProvider.get_http_client") as mock_client:
                from unittest.mock import MagicMock
                mock_response = MagicMock()
                mock_response.status_code = 200
                mock_response.json.return_value = {"data": []}

                mock_async_client = AsyncMock()
                mock_async_client.get.return_value = mock_response

                mock_client.return_value = mock_async_client

                response = client.get(f"{settings.API_V1_STR}/test")
                assert response.status_code == 200
                assert response.json()["success"] == True
                assert "Successfully connected" in response.json()["message"]


@pytest.mark.asyncio
async def test_test_connection_failure(client):
    with patch("app.services.ai.manager.ai_manager.is_configured", return_value=True):
        with patch("app.services.ai.manager.ai_manager.get_status", return_value={"primary": "groq", "configured": True}):
            with patch("app.services.ai.groq.GroqProvider.get_http_client") as mock_client:
                from unittest.mock import MagicMock
                mock_response = MagicMock()
                mock_response.status_code = 401
                mock_response.json.return_value = {}

                mock_async_client = AsyncMock()
                mock_async_client.get.return_value = mock_response

                mock_client.return_value = mock_async_client

                response = client.get(f"{settings.API_V1_STR}/test")
                assert response.status_code == 200
                assert response.json()["success"] == False
                assert "Groq returned 401" in response.json()["message"]
