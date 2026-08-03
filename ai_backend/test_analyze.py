"""Test the /api/v1/document/analyze endpoint locally to reproduce the Railway error."""
import requests
import os
import sys

BASE_URL = "http://127.0.0.1:8099/api/v1"
import os
from dotenv import load_dotenv
load_dotenv()
API_KEY = os.getenv("AI_ENGINE_API_KEY", "")

# Create a simple test file
test_content = """Student Registration Form
Name: _______________
Roll Number: _______________
Email: _______________
Course: [ ] Computer Science  [ ] Mathematics  [ ] Physics
Date of Birth: __ / __ / ____
Phone: _______________
Address: _______________
"""

test_file_path = os.path.join(os.path.dirname(__file__), "test_upload.txt")
with open(test_file_path, "w") as f:
    f.write(test_content)

print("=" * 60)
print("TEST 1: Status check")
print("=" * 60)
try:
    r = requests.get(f"{BASE_URL}/status", headers={"x-api-key": API_KEY}, timeout=10)
    print(f"Status: {r.status_code}")
    print(f"Response: {r.json()}")
except Exception as e:
    print(f"FAILED: {e}")

print("\n" + "=" * 60)
print("TEST 2: Document analyze (text file)")
print("=" * 60)
try:
    with open(test_file_path, "rb") as f:
        files = {"document": ("test_form.txt", f, "text/plain")}
        r = requests.post(
            f"{BASE_URL}/document/analyze",
            files=files,
            headers={"x-api-key": API_KEY},
            timeout=120
        )
    print(f"Status: {r.status_code}")
    try:
        data = r.json()
        print(f"Response keys: {list(data.keys())}")
        if "detail" in data:
            print(f"ERROR detail: {data['detail']}")
        if "success" in data:
            print(f"Success: {data['success']}")
        if "modules" in data:
            print(f"Modules count: {len(data['modules'])}")
            for m in data['modules']:
                print(f"  - {m.get('name', '?')}: {len(m.get('fields', []))} fields")
        # Print full response for debugging
        import json
        print(f"\nFull response:\n{json.dumps(data, indent=2)[:2000]}")
    except:
        print(f"Raw response: {r.text[:1000]}")
except Exception as e:
    print(f"FAILED: {e}")

# Cleanup
os.remove(test_file_path)
print("\nDone.")
