import pytest
import asyncio
from fastapi.testclient import TestClient
from main import app
from app.core.config import settings


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.get_event_loop_policy().new_event_loop()
    yield loop
    loop.close()


@pytest.fixture
def client():
    # Provide the API key for authentication bypass in tests
    with TestClient(app, headers={"X-API-Key": settings.AI_ENGINE_API_KEY}) as c:
        yield c


@pytest.fixture
def unauth_client():
    with TestClient(app) as c:
        yield c
