from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from app.core.config import settings
from app.core.logging import setup_logging
from app.core.exceptions import AIException, global_exception_handler, ai_exception_handler
from app.database.mongodb import connect_to_mongo, close_mongo_connection
from app.middleware.logging_middleware import log_requests
from app.api.routes import document, autofill, status

# Setup logging
setup_logging()

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    await connect_to_mongo()
    yield
    # Shutdown
    await close_mongo_connection()

app = FastAPI(title=settings.PROJECT_NAME, lifespan=lifespan)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Exception handlers
app.add_exception_handler(Exception, global_exception_handler)
app.add_exception_handler(AIException, ai_exception_handler)

# Custom middlewares
app.middleware("http")(log_requests)

# Include routers
app.include_router(document.router, prefix=f"{settings.API_V1_STR}/ai", tags=["document"])
app.include_router(autofill.router, prefix=f"{settings.API_V1_STR}/autofill", tags=["autofill"])
app.include_router(status.router, prefix=f"{settings.API_V1_STR}/ai", tags=["status"])

# Phase 2+ Copilot module
try:
    from copilot.routes.copilotRoutes import router as copilot_router
    app.include_router(copilot_router, prefix=f"{settings.API_V1_STR}/ai", tags=["copilot"])
except ImportError:
    pass

@app.get("/")
def read_root():
    return {"message": f"{settings.PROJECT_NAME} Running"}
