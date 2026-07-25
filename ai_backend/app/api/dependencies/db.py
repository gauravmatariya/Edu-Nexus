from app.db.connection import db_client
from fastapi import Request


async def get_db():
    """Dependency injection for retrieving the MongoDB database instance."""
    return db_client.db
