import asyncio
import httpx
import time

TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiIxMjM0NSIsInJvbGUiOiJmYWN1bHR5IiwiaW5zdGl0dXRlTmFtZSI6IlRlc3RJbnN0aXR1dGUiLCJpYXQiOjE3ODQzNjY1MjQsImV4cCI6MTc4NDM3MDEyNH0.XE1NVXBMfa4ntfKDrQNKQdrTGkvkgAWxqHU-shOev-A"
HEADERS = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}
BASE_URL = "http://localhost:5000/api"

async def run_large_payload_test():
    # 51MB payload
    large_payload = {"data": "X" * (51 * 1024 * 1024)}
    
    async with httpx.AsyncClient(timeout=30.0) as client:
        print("Sending 51MB payload to Copilot...")
        try:
            resp = await client.post(f"{BASE_URL}/copilot/recommendations", headers=HEADERS, json=large_payload)
            print(f"Status Code: {resp.status_code}")
            print(f"Response: {resp.text}")
        except Exception as e:
            print(f"Exception: {str(e)}")

if __name__ == "__main__":
    asyncio.run(run_large_payload_test())
