import urllib.request
import json

req = urllib.request.Request(
    'https://edu-nexus-backend.onrender.com/api/chat/message',
    data=json.dumps({'message': 'test', 'sessionId': None, 'workspaceContext': None}).encode('utf-8'),
    headers={
        'Content-Type': 'application/json',
        'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJ0ZXN0X3VzZXIiLCJyb2xlIjoiYWRtaW4iLCJpbnN0aXR1dGVOYW1lIjoiVGVzdEluc3RpdHV0ZSIsImlhdCI6MTc4NjQzNjM3MCwiZXhwIjoxNzg2NDM5OTcwfQ.M0alU5zbs2A1DAKb0eijeAH3SEvobJpjwzCy6EbILOU'
    }
)

try:
    print(urllib.request.urlopen(req, timeout=10).read().decode('utf-8'))
except urllib.error.HTTPError as e:
    print('FAIL HTTPError:', e.code, e.read().decode('utf-8'))
except Exception as e:
    print('FAIL:', e)
