import asyncio
import os
import sys

# Setup environment to run tests
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
from app.core.config import settings
from app.services.ai.manager import ai_manager
import time

import pytest

@pytest.mark.asyncio
async def test_pipeline():
    print("Testing AI Provider Pipeline...")
    
    start_time = time.time()
    try:
        response = await ai_manager.chat_completion(
            system_prompt="You are a helpful assistant.",
            user_message="Hello, are you working?",
            options={"temperature": 0.1, "maxTokens": 50}
        )
        latency = (time.time() - start_time) * 1000
        print(f"Pipeline Test: SUCCESS")
        print(f"Response: {response}")
        print(f"Total Processing Time: {latency:.0f}ms")
    except Exception as e:
        latency = (time.time() - start_time) * 1000
        print(f"Pipeline Test: FAILED")
        print(f"Error: {e}")
        print(f"Total Processing Time: {latency:.0f}ms")

if __name__ == "__main__":
    asyncio.run(test_pipeline())
