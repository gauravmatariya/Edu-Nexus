from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from dotenv import load_dotenv
import os

# Load .env before settings
load_dotenv()

from app.core.config import settings
from app.core.logger import setup_logging
from app.core.exceptions import AIException, global_exception_handler, ai_exception_handler
from app.db.connection import connect_to_mongo, close_mongo_connection
from prometheus_client import make_asgi_app
from app.api.middleware.request_id import RequestIDMiddleware
from app.api.middleware.logging_middleware import LoggingMiddleware
from app.api.middleware.metrics import MetricsMiddleware
from app.api.middleware.limit_middleware import PayloadLimitMiddleware
from app.api.routes.v1 import health, document, module, autofill, knowledge, copilot, export, chat, anomaly, audit, analytics, governance, artifact
from app.api.routes.v1.ocr import router as ocr_router
from app.api.routes.v1.actions import router as actions_router  # Step 8
from app.api.routes.v1.memory import router as memory_router   # Step 9
from app.api.routes.status import router as status_router
from app.api.routes.v1.intelligence import router as intelligence_router
from app.api.routes.v1.multi_agent import router as multi_agent_router  # Step 6

import sys
import logging

# Setup structured logging
setup_logging(log_level=settings.LOG_LEVEL, enable_json_logs=True)

def validate_ai_providers():
    logger = logging.getLogger("ai_backend.startup")
    
    # --- Auth Diagnostics ---
    ai_engine_key = settings.AI_ENGINE_API_KEY
    masked_key = f"{ai_engine_key[:4]}...{ai_engine_key[-4:]}" if ai_engine_key and len(ai_engine_key) > 8 else "***"
    logger.info(f"AI_ENGINE_API_KEY loaded: {masked_key} (Source: Environment Variables)")
    # ------------------------
    
    groq_key = settings.GROQ_API_KEY
    or_key = settings.OPENROUTER_API_KEY

    # Check Groq configuration
    groq_valid = bool(groq_key and groq_key.startswith("gsk_"))
    # Check OpenRouter configuration
    or_valid = bool(or_key and or_key.startswith("sk-or-"))

    # Only fail if BOTH primary cloud providers are improperly configured
    # We allow running with just one configured.
    if not groq_valid and not or_valid:
        error_msg = (
            "[CRITICAL] Missing or invalid AI Provider Configuration! "
            "Neither GROQ_API_KEY (gsk_...) nor OPENROUTER_API_KEY (sk-or-...) are properly set in .env. "
            "Backend cannot start."
        )
        logger.error(f"[STRUCTURED_LOG] Provider: System | Reason: Configuration Error | Recovery: Update .env with valid keys.")
        logger.error(error_msg)
        sys.exit(1)

    # Print Provider Health Report
    logger.info("=========================================================================")
    logger.info(f"{'Provider Name':<15} | {'Configured':<10} | {'Healthy':<7} | {'Priority':<8} | {'Active Model'}")
    logger.info("-------------------------------------------------------------------------")
    
    local_enabled = getattr(settings, 'LOCAL_AI_ENABLED', False)
    local_cfg = "Yes" if local_enabled else "No"
    local_hlth = "Yes" if local_enabled else "N/A"
    local_pri = "1" if local_enabled else "-"
    local_model = "llama-3-8b-instruct" if local_enabled else "-"
    
    groq_cfg = "Yes" if groq_valid else "No"
    groq_hlth = "Yes" if groq_valid else "No"
    groq_pri = "2" if local_enabled else "1"
    groq_model = settings.GROQ_DEFAULT_MODEL if groq_valid else "-"
    
    or_cfg = "Yes" if or_valid else "No"
    or_hlth = "Yes" if or_valid else "No"
    or_pri = "3" if local_enabled else ("2" if groq_valid else "1")
    or_model = settings.DEFAULT_MODEL if or_valid else "-"
    
    logger.info(f"{'Local AI':<15} | {local_cfg:<10} | {local_hlth:<7} | {local_pri:<8} | {local_model}")
    logger.info(f"{'Groq':<15} | {groq_cfg:<10} | {groq_hlth:<7} | {groq_pri:<8} | {groq_model}")
    logger.info(f"{'OpenRouter':<15} | {or_cfg:<10} | {or_hlth:<7} | {or_pri:<8} | {or_model}")
    logger.info("=========================================================================")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup Events
    validate_ai_providers()
    await connect_to_mongo()
    # Phase 5: Bootstrap intelligence indexes
    try:
        from app.db.connection import get_db
        from app.services.knowledge.orchestrator import intelligence_orchestrator
        db = get_db()
        await intelligence_orchestrator.bootstrap_indexes(db)
    except Exception as _idx_err:
        import logging as _log
        _log.getLogger("ai_backend").warning(f"Phase 5 index bootstrap warning: {_idx_err}")
    # Load FieldMapping aliases from MongoDB into AliasEngine (bridges Node DB → Python)
    try:
        from app.db.connection import get_db as _get_db
        from app.services.knowledge.alias_engine import AliasEngine
        _db = _get_db()
        _loaded = await AliasEngine.load_from_db(_db)
        logging.getLogger("ai_backend.startup").info(
            f"[AliasEngine] Loaded {_loaded} FieldMapping aliases from MongoDB."
        )
    except Exception as _ae_err:
        logging.getLogger("ai_backend.startup").warning(
            f"[AliasEngine] Startup alias load failed (using hardcoded seed): {_ae_err}"
        )
    # Step 9: Bootstrap memory collection indexes
    try:
        from app.services.memory.repository import memory_repository as _mem_repo
        await _mem_repo.ensure_indexes()
        logging.getLogger("ai_backend.startup").info("[Memory] Step 9 memory indexes ready.")
    except Exception as _mem_idx_err:
        logging.getLogger("ai_backend.startup").warning(
            f"[Memory] Step 9 index bootstrap failed (non-fatal): {_mem_idx_err}"
        )
    yield
    # Shutdown Events
    await close_mongo_connection()

app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    lifespan=lifespan
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Should be constrained in prod
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Custom Middleware (Order matters: outermost is first in dispatch)
app.add_middleware(PayloadLimitMiddleware, max_upload_size=50*1024*1024)
app.add_middleware(MetricsMiddleware)
app.add_middleware(LoggingMiddleware)
app.add_middleware(RequestIDMiddleware)

# Expose Prometheus Metrics
metrics_app = make_asgi_app()
app.mount("/metrics", metrics_app)

# Exception Handlers
app.add_exception_handler(Exception, global_exception_handler)
app.add_exception_handler(AIException, ai_exception_handler)

# Include Routers
# Note: Base health endpoints do not require API Key
app.include_router(health.router, prefix=settings.API_V1_STR, tags=["health"])
app.include_router(status_router, prefix=settings.API_V1_STR, tags=["status"])
app.include_router(document.router, prefix=f"{settings.API_V1_STR}/document", tags=["document"])
app.include_router(ocr_router, prefix=f"{settings.API_V1_STR}/document", tags=["ocr"])
app.include_router(module.router, prefix=f"{settings.API_V1_STR}/module", tags=["module"])
app.include_router(autofill.router, prefix=f"{settings.API_V1_STR}/autofill", tags=["autofill"])
app.include_router(knowledge.router, prefix=f"{settings.API_V1_STR}/knowledge", tags=["knowledge"])
app.include_router(copilot.router, prefix=f"{settings.API_V1_STR}/copilot", tags=["copilot"])
app.include_router(chat.router, prefix=f"{settings.API_V1_STR}/chat", tags=["chat"])
app.include_router(anomaly.router, prefix=f"{settings.API_V1_STR}/anomaly", tags=["anomaly"])
app.include_router(audit.router, prefix=f"{settings.API_V1_STR}/audit", tags=["audit"])
app.include_router(analytics.router, prefix=f"{settings.API_V1_STR}/analytics", tags=["analytics"])
app.include_router(export.router, prefix=f"{settings.API_V1_STR}/export", tags=["export"])
app.include_router(artifact.router, prefix=f"{settings.API_V1_STR}/artifact", tags=["artifact"])
app.include_router(governance.router, prefix=f"{settings.API_V1_STR}/governance", tags=["governance"])
app.include_router(intelligence_router, prefix=f"{settings.API_V1_STR}/intelligence", tags=["intelligence"])
app.include_router(multi_agent_router, prefix=f"{settings.API_V1_STR}", tags=["multi-agent"])  # Step 6
app.include_router(actions_router, prefix=settings.API_V1_STR, tags=["actions"])             # Step 8
app.include_router(memory_router, prefix=settings.API_V1_STR, tags=["memory"])               # Step 9

# Status & Test routes (called by Node.js gateway for health checks)
app.include_router(status_router, prefix=settings.API_V1_STR, tags=["status"])

# NOTE: AI Logic routes (autofill, copilot) will be added here in future tasks

@app.get("/")
def read_root():
    return {"message": f"{settings.PROJECT_NAME} Running. Access docs at /docs"}
