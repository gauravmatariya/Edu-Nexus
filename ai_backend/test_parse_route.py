from fastapi.testclient import TestClient
from main import app
from app.core.config import settings
import io

def test_parse():
    headers = {"x-api-key": settings.API_KEY}
    
    # 1. Test Text Parser
    txt_content = b"Hello world, this is a test text file."
    txt_file = io.BytesIO(txt_content)
    
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/document/parse",
            headers=headers,
            files={"document": ("test.txt", txt_file, "text/plain")}
        )
        print("TXT Parser Status:", response.status_code)
        print("TXT Response:", response.json())
        
        # 2. Test CSV Parser
        csv_content = b"Name,Age,Role\nAlice,30,Admin\nBob,25,User"
        csv_file = io.BytesIO(csv_content)
        
        response = client.post(
            "/api/v1/document/parse",
            headers=headers,
            files={"document": ("test.csv", csv_file, "text/csv")}
        )
        print("\nCSV Parser Status:", response.status_code)
        print("CSV Response:", response.json())

if __name__ == "__main__":
    test_parse()
