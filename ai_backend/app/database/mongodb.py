from motor.motor_asyncio import AsyncIOMotorClient
from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger("ai_backend.database")

class Database:
    client: AsyncIOMotorClient = None
    db = None

db_instance = Database()

async def connect_to_mongo():
    logger.info("Connecting to MongoDB...")
    db_instance.client = AsyncIOMotorClient(
        settings.MONGO_URI, 
        minPoolSize=10, 
        maxPoolSize=50,
        serverSelectionTimeoutMS=5000
    )
    db_instance.db = db_instance.client.get_default_database()
    logger.info("Connected to MongoDB successfully.")

async def close_mongo_connection():
    if db_instance.client:
        db_instance.client.close()
        logger.info("Closed MongoDB connection.")

def get_db():
    if db_instance.db is None:
        raise Exception("Database not initialized")
    return db_instance.db
