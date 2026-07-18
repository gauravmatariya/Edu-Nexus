import asyncio
import httpx
import time

TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiIxMjM0NSIsInJvbGUiOiJmYWN1bHR5IiwiaW5zdGl0dXRlTmFtZSI6IlRlc3RJbnN0aXR1dGUiLCJpYXQiOjE3ODQzNjY1MjQsImV4cCI6MTc4NDM3MDEyNH0.XE1NVXBMfa4ntfKDrQNKQdrTGkvkgAWxqHU-shOev-A"
HEADERS = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}
BASE_URL = "http://localhost:5000/api"

async def test_endpoint(client, url, method="GET", payload=None):
    start = time.time()
    try:
        if method == "GET":
            resp = await client.get(url, headers=HEADERS)
        else:
            resp = await client.post(url, headers=HEADERS, json=payload)
        end = time.time()
        return {"status": resp.status_code, "time": end - start}
    except Exception as e:
        end = time.time()
        return {"status": "error", "error": str(e), "time": end - start}

async def run_load_test(concurrent_users=1000):
    print(f"Simulating {concurrent_users} concurrent users on AutoFill API...")
    
    async with httpx.AsyncClient(timeout=60.0) as client:
        # We will hit a generic autofill endpoint just to test proxy connections
        # It might return a 400 because of missing payload, but that's fine for testing proxy throughput
        tasks = []
        for _ in range(concurrent_users):
            tasks.append(test_endpoint(client, f"{BASE_URL}/autofill/analyze", "POST", {}))
        
        results = await asyncio.gather(*tasks)
        
        # 422 Unprocessable Entity (missing body fields) or 400 Bad Request is a SUCCESS in this context,
        # it means the Python FastAPI server correctly received and rejected the request.
        success = [r for r in results if r["status"] in [200, 422, 400]]
        errors = [r for r in results if r["status"] not in [200, 422, 400]]
        avg_time = sum(r["time"] for r in results) / len(results)
        
        print(f"--- AutoFill Status (Proxy) ---")
        print(f"Total: {len(results)}, Success (Routed): {len(success)}, Errors/Timeouts: {len(errors)}, Avg Time: {avg_time:.3f}s")
        if errors:
            print(f"Sample error: {errors[0]}")

if __name__ == "__main__":
    asyncio.run(run_load_test(1000))
