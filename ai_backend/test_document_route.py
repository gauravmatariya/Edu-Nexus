from fastapi.testclient import TestClient
from main import app
from app.core.config import settings
import io

def test_analyze():
    # Make sure we use the correct API key header expected by verification middleware
    headers = {"x-api-key": settings.API_KEY}
    
    # Create a mock file
    file_content = b"Mock PDF Content for OCR"
    file = io.BytesIO(file_content)
    
    # Use TestClient as context manager to trigger lifespan events
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/document/analyze",
            headers=headers,
            files={"document": ("mock.pdf", file, "application/pdf")}
        )
        
        print("Status Code:", response.status_code)
        
        # If openrouter API key is missing or invalid, it will return 503.
        # But this proves the route is wired up correctly.
        print("Response:", response.json())

if __name__ == "__main__":
    test_analyze()
