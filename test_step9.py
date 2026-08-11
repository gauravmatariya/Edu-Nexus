import urllib.request
import json
import time

url = 'https://edunexus-ai-backend.onrender.com/api/v1/chat/message'
data = json.dumps({
    "session_id": None,
    "message": "test",
    "context": {
        "user_id": "test",
        "institute_id": "test",
        "role": "admin",
        "workspace_state": {}
    }
}).encode('utf-8')

headers = {
    'Content-Type': 'application/json',
    'x-api-key': '4f9dd662a43ef1530f3db303076c12259bb16db34965702fd99abe5bed92d599'
}

req = urllib.request.Request(url, data=data, headers=headers)

start_time = time.time()
try:
    resp = urllib.request.urlopen(req, timeout=60)
    end_time = time.time()
    print("PASS")
    print("HTTP_STATUS:", resp.status)
    print("RESPONSE_TIME:", round(end_time - start_time, 2))
    print("BODY:", resp.read().decode('utf-8'))
except urllib.error.HTTPError as e:
    end_time = time.time()
    print("FAIL_HTTP")
    print("HTTP_STATUS:", e.code)
    print("RESPONSE_TIME:", round(end_time - start_time, 2))
    print("BODY:", e.read().decode('utf-8'))
except Exception as e:
    end_time = time.time()
    print("FAIL_OTHER")
    print("ERROR:", str(e))
    print("RESPONSE_TIME:", round(end_time - start_time, 2))
