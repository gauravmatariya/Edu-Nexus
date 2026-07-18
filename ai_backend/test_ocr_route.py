import os
from fastapi.testclient import TestClient
from main import app
from app.core.config import settings
from PIL import Image, ImageDraw, ImageText
import io

def test_ocr():
    headers = {"x-api-key": settings.API_KEY}
    
    # 1. Create a dummy image with some text
    img = Image.new('RGB', (200, 100), color = (255, 255, 255))
    d = ImageDraw.Draw(img)
    d.text((10,10), "TEST OCR", fill=(0,0,0))
    
    img_byte_arr = io.BytesIO()
    img.save(img_byte_arr, format='PNG')
    img_byte_arr.seek(0)
    
    with TestClient(app) as client:
        print("Sending OCR request...")
        response = client.post(
            "/api/v1/document/ocr",
            headers=headers,
            files={"document": ("test_image.png", img_byte_arr, "image/png")}
        )
        print("OCR Parser Status:", response.status_code)
        
        try:
            print("OCR Response:", response.json())
        except Exception as e:
            print("Error reading response:", response.text)

if __name__ == "__main__":
    test_ocr()
