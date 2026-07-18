import pytest
from unittest.mock import patch, AsyncMock
from app.core.config import settings

def test_status_unauthorized(unauth_client):
    response = unauth_client.get("/api/status")
    assert response.status_code == 403
    assert response.json()["detail"] == "Not authenticated"

def test_status_authorized(client):
    response = client.get("/api/status")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "ai_backend"
    assert "components" in data
    assert "system" in data

@pytest.mark.asyncio
async def test_test_connection_success(client):
    with patch("app.services.ai.openrouter.get_http_client") as mock_client:
        mock_response = AsyncMock()
        mock_response.status_code = 200
        
        mock_async_client = AsyncMock()
        mock_async_client.get.return_value = mock_response
        
        mock_client.return_value = mock_async_client
        
        response = client.get("/api/test")
        assert response.status_code == 200
        assert response.json() == {"success": True, "message": "Successfully connected to OpenRouter AI"}

@pytest.mark.asyncio
async def test_test_connection_failure(client):
    with patch("app.services.ai.openrouter.get_http_client") as mock_client:
        mock_response = AsyncMock()
        mock_response.status_code = 401
        
        mock_async_client = AsyncMock()
        mock_async_client.get.return_value = mock_response
        
        mock_client.return_value = mock_async_client
        
        response = client.get("/api/test")
        assert response.status_code == 502
        assert "API error" in response.json()["detail"]
