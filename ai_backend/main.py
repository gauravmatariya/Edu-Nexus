from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from routers import document, autofill, status
from utils.database import connect_to_mongo, close_mongo_connection

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    await connect_to_mongo()
    yield
    # Shutdown
    await close_mongo_connection()

app = FastAPI(title="Edunexus AI Engine", lifespan=lifespan)

# Allow requests from Node.js orchestrator
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(document.router, prefix="/api/ai", tags=["document"])
app.include_router(autofill.router, prefix="/api/autofill", tags=["autofill"])
app.include_router(status.router, prefix="/api/ai", tags=["status"])

# Phase 2+ Copilot module
from copilot.routes.copilotRoutes import router as copilot_router
app.include_router(copilot_router, prefix="/api/ai", tags=["copilot"])

@app.get("/")
def read_root():
    return {"message": "Edunexus Python AI Backend Running"}
