from motor.motor_asyncio import AsyncIOMotorClient
from app.core.config import settings
from app.core.logger import logging

logger = logging.getLogger("ai_backend.db")


class MongoDB:
    client: AsyncIOMotorClient = None
    db = None


db_client = MongoDB()


async def connect_to_mongo():
    logger.info("Connecting to MongoDB with connection pooling...")
    db_client.client = AsyncIOMotorClient(
        settings.effective_mongo_uri,
        minPoolSize=10,
        maxPoolSize=100,
        serverSelectionTimeoutMS=5000,
        socketTimeoutMS=20000,
        connectTimeoutMS=20000,
    )
    db_client.db = db_client.client[settings.MONGO_DB_NAME]
    logger.info("Connected to MongoDB successfully.")


async def close_mongo_connection():
    logger.info("Closing MongoDB connection...")
    if db_client.client:
        db_client.client.close()
    logger.info("MongoDB connection closed.")


def get_db():
    if db_client.db is None:
        raise Exception(
            "Database not initialized. Ensure connect_to_mongo() was called."
        )
    return db_client.db
