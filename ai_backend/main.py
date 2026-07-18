from fastapi import FastAPI, Depends, Header, HTTPException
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

async def verify_api_key(x_api_key: str = Header(...)):
    if x_api_key != settings.AI_ENGINE_API_KEY:
        raise HTTPException(status_code=401, detail="Unauthorized AI Backend Access")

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
app.include_router(document.router, prefix=f"{settings.API_V1_STR}/ai", tags=["document"], dependencies=[Depends(verify_api_key)])
app.include_router(autofill.router, prefix=f"{settings.API_V1_STR}/autofill", tags=["autofill"], dependencies=[Depends(verify_api_key)])
app.include_router(status.router, prefix=f"{settings.API_V1_STR}/ai", tags=["status"]) # status can remain open or protected, let's leave unprotected for health check or protect it? Node passes it, but just in case, let's not protect health check strictly if it's hit from external monitors. Actually, let's protect it because the dashboard expects proxy. But wait, we can just let status be unprotected.

# Phase 2+ Copilot module
try:
    from copilot.routes.copilotRoutes import router as copilot_router
    app.include_router(copilot_router, prefix=f"{settings.API_V1_STR}/ai", tags=["copilot"], dependencies=[Depends(verify_api_key)])
except ImportError:
    pass

@app.get("/")
def read_root():
    return {"message": f"{settings.PROJECT_NAME} Running"}
