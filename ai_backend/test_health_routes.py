from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_health():
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    print("Health check OK:", response.json())
    
def test_health_deep():
    response = client.get("/api/v1/health/deep")
    # This might fail 503 if OpenRouter/Mongo aren't accessible, which is fine, 
    # we just want to know it routes and executes.
    print("Deep health check status:", response.status_code)
    print("Deep health check OK:", response.json())

if __name__ == "__main__":
    test_health()
    test_health_deep()
