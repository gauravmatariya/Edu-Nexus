import httpx
import json

TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiIxMjM0NSIsInJvbGUiOiJmYWN1bHR5IiwiaW5zdGl0dXRlTmFtZSI6IlRlc3RJbnN0aXR1dGUiLCJpYXQiOjE3ODQzNjY1MjQsImV4cCI6MTc4NDM3MDEyNH0.XE1NVXBMfa4ntfKDrQNKQdrTGkvkgAWxqHU-shOev-A"
HEADERS = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}
BASE_URL = "http://localhost:5000/api"

def run_tests():
    with httpx.Client(timeout=30.0) as client:
        # Test 1: Copilot Status
        r1 = client.get(f"{BASE_URL}/copilot/status", headers=HEADERS)
        print("Copilot Status:", r1.status_code, r1.text[:100])
        
        # Test 2: AI Health via direct Python backend
        r2 = client.get("http://localhost:8000/api/v1/health")
        print("AI Engine Health:", r2.status_code, r2.text[:100])

if __name__ == "__main__":
    run_tests()
