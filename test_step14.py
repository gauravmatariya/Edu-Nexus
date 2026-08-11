import urllib.request
import json
import time

def test_get(name, url):
    print(f"--- TEST: {name} ---")
    start = time.time()
    try:
        req = urllib.request.Request(url, method='GET')
        resp = urllib.request.urlopen(req, timeout=30)
        end = time.time()
        print(f"STATUS: {resp.status}")
        print(f"TIME: {round(end - start, 2)}s")
        print(f"BODY: {resp.read().decode('utf-8')[:200]}")
    except urllib.error.HTTPError as e:
        end = time.time()
        print(f"STATUS: {e.code}")
        print(f"TIME: {round(end - start, 2)}s")
        print(f"BODY: {e.read().decode('utf-8')[:200]}")
    except Exception as e:
        end = time.time()
        print(f"ERROR: {str(e)}")
        print(f"TIME: {round(end - start, 2)}s")
    print()
def test_post(name, url, body_dict, headers):
    print(f"--- TEST: {name} ---")
    data = json.dumps(body_dict).encode('utf-8')
    start = time.time()
    try:
        req = urllib.request.Request(url, data=data, headers=headers)
        resp = urllib.request.urlopen(req, timeout=60)
        end = time.time()
        print(f"STATUS: {resp.status}")
        print(f"TIME: {round(end - start, 2)}s")
        print(f"BODY: {resp.read().decode('utf-8')[:200]}")
    except urllib.error.HTTPError as e:
        end = time.time()
        print(f"STATUS: {e.code}")
        print(f"TIME: {round(end - start, 2)}s")
        print(f"BODY: {e.read().decode('utf-8')[:200]}")
    except Exception as e:
        end = time.time()
        print(f"ERROR: {str(e)}")
        print(f"TIME: {round(end - start, 2)}s")
    print()

# Test 1
test_get("NODE HEALTH", "https://edu-nexus-backend.onrender.com/health")

# Test 2
test_get("PYTHON HEALTH", "https://edunexus-ai-backend.onrender.com/api/v1/health")

# Test 4
headers = {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJ0ZXN0X3VzZXIiLCJyb2xlIjoiYWRtaW4iLCJpbnN0aXR1dGVOYW1lIjoiVGVzdEluc3RpdHV0ZSIsImlhdCI6MTc4NjQzNjM3MCwiZXhwIjoxNzg2NDM5OTcwfQ.M0alU5zbs2A1DAKb0eijeAH3SEvobJpjwzCy6EbILOU'
}
body = {
    "message": "What are my pending tasks?",
    "sessionId": None,
    "workspaceContext": None
}
test_post("COPILOT", "https://edu-nexus-backend.onrender.com/api/chat/message", body, headers)
