import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
import os

async def main():
    client = AsyncIOMotorClient("mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0")
    db = client.studentDB
    names = await db.list_collection_names()
    print("Collections:", sorted(names))
    if 'knowledgerecords' in names:
        docs = await db.knowledgerecords.find({}).to_list(length=3)
        print("KnowledgeRecords:", docs)
    else:
        print("No knowledgerecords collection found")

asyncio.run(main())
