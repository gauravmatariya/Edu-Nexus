"""Quick test of a free model after rate limit cooldown."""
import httpx
import asyncio
import pytest

API_KEY = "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"

@pytest.mark.skip(reason="Manual integration script requiring external network and OpenRouter credentials")
@pytest.mark.asyncio
async def test_openrouter():
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"},
            json={
                "model": "google/gemma-4-31b-it:free",
                "messages": [{"role": "user", "content": "Say hello"}],
                "max_tokens": 50
            }
        )
        print(f"Status: {resp.status_code}")
        print(f"Body: {resp.text[:500]}")
if __name__ == "__main__":
    asyncio.run(test_openrouter())
