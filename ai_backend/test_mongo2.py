import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
import os

async def main():
    client = AsyncIOMotorClient("mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0")
    db = client.studentDB
    docs = await db.knowledgerecords.find({"instituteId": "UVPCE"}).to_list(length=10)
    for d in docs:
        print(f"Record: key={d.get('standardKey')}, status={d.get('status')}, inst={d.get('instituteId')}")

asyncio.run(main())
