from motor.motor_asyncio import AsyncIOMotorClient
from app.core.config import settings
from app.core.logger import logging

logger = logging.getLogger("ai_backend.db")

class MongoDB:
    client: AsyncIOMotorClient = None
    db = None

db_client = MongoDB()

async def connect_to_mongo():
    logger.info("Connecting to MongoDB...")
    db_client.client = AsyncIOMotorClient(settings.MONGO_URI)
    db_client.db = db_client.client[settings.MONGO_DB_NAME]
    logger.info("Connected to MongoDB successfully.")

async def close_mongo_connection():
    logger.info("Closing MongoDB connection...")
    if db_client.client:
        db_client.client.close()
    logger.info("MongoDB connection closed.")
