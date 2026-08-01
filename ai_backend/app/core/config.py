from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field


class Settings(BaseSettings):
    # App
    PROJECT_NAME: str = "EduNexus Enterprise AI Engine"
    API_V1_STR: str = "/api/v1"

    # Database — accepts both MONGO_URI and MONGODB_URI from .env
    MONGO_URI: str = Field(
        default="mongodb://127.0.0.1:27017/edunexus", validation_alias="MONGODB_URI"
    )
    MONGO_DB_NAME: str = "edunexus_ai"

    @property
    def effective_mongo_uri(self) -> str:
        return self.MONGO_URI

    # Groq (Primary)
    GROQ_API_KEY: str = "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"
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    GROQ_DEFAULT_MODEL: str = "llama-3.3-70b-versatile"

    # OpenRouter (Fallback)
    OPENROUTER_API_KEY: str = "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"
    OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
    AI_MODEL: str = "google/gemma-4-31b-it:free"
    DEFAULT_MODEL: str = "google/gemma-4-31b-it:free"
    AI_MODEL_FALLBACK: str = "meta-llama/llama-3.3-70b-instruct:free"
    AI_MODEL_FALLBACKS: str = "google/gemma-4-31b-it:free"
    OPENAI_TIMEOUT_MS: int = 180000
    OPENAI_MAX_TOKENS: int = 16384
    AI_CHUNK_MAX_TOKENS: int = 8192

    # Auto Model & Hybrid Orchestrator
    AI_MODEL_STRATEGY: str = "auto"  # auto | manual | cost_optimized | quality_first
    AI_PREFER_FREE: bool = True  # Prefer free-tier models when using auto strategy
    AI_LOCAL_CONFIDENCE_THRESHOLD: int = 75  # Skip API if local confidence >= this
    AI_ENHANCE_THRESHOLD: int = (
        40  # API enhance if confidence between this and LOCAL threshold
    )

    # Code-First Pipeline Thresholds
    PARSER_CONFIDENCE: float = 0.7  # Phase 3→4 gate: rules confident enough → skip ML
    OCR_CONFIDENCE: float = 0.5  # OCR text quality gate
    MATCH_CONFIDENCE: float = 0.8  # Phase 4→LLM gate: ML confident enough → skip LLM
    LLM_THRESHOLD: float = 0.4  # Below this, flag as "uncertain" even after LLM
    ENABLE_LLM_FALLBACK: bool = True  # Kill switch to disable LLM entirely
    LLM_CACHE_TTL_SECONDS: int = 3600  # Cache LLM responses for 1 hour

    # Security/Environment
    API_KEY: str = "super_secret_internal_key"  # Replace in prod
    AI_ENGINE_API_KEY: str = (
        "super_secret_internal_key"  # Keeping for backward compatibility
    )
    FRONTEND_URL: str = "http://localhost:3000"
    MAX_UPLOAD_SIZE: int = 52428800  # 50 MB
    MAX_FILE_SIZE_MB: int = 50

    # Logging
    LOG_LEVEL: str = "INFO"
    ENABLE_JSON_LOGS: bool = True

    # Intelligence Engine & VectorStore
    VECTOR_STORE_PATH: str = "./vector_db"
    USE_IN_MEMORY_VECTOR_STORE: bool = True
    ANOMALY_DETECTION_THRESHOLD: float = 2.0  # standard deviations
    PREDICTION_CONFIDENCE_THRESHOLD: int = 70

    # Settings config
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,  # Allow both field name and alias
    )


settings = Settings()
