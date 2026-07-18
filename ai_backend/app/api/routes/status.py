from fastapi import APIRouter
from app.database.mongodb import get_db

router = APIRouter()

@router.get("/health")
async def health_check():
    db = get_db()
    await db.command("ping")
    return {"status": "ok", "service": "ai_backend"}
