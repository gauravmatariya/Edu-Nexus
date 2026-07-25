from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field

class Settings(BaseSettings):
    # App
    PROJECT_NAME: str = "EduNexus Enterprise AI Engine"
    API_V1_STR: str = "/api/v1"
    
    # Database — accepts both MONGO_URI and MONGODB_URI from .env
    MONGO_URI: str = Field(
        default="mongodb://127.0.0.1:27017/edunexus",
        validation_alias="MONGODB_URI"
    )
    MONGO_DB_NAME: str = "edunexus_ai"
    
    @property
    def effective_mongo_uri(self) -> str:
        return self.MONGO_URI
    
    # OpenRouter
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
    AI_MODEL: str = "google/gemma-4-31b-it:free"
    DEFAULT_MODEL: str = "google/gemma-4-31b-it:free"
    AI_MODEL_FALLBACK: str = "meta-llama/llama-3.3-70b-instruct:free"
    AI_MODEL_FALLBACKS: str = ""
    OPENAI_TIMEOUT_MS: int = 180000
    OPENAI_MAX_TOKENS: int = 16384
    AI_CHUNK_MAX_TOKENS: int = 8192
    
    # Auto Model & Hybrid Orchestrator
    AI_MODEL_STRATEGY: str = "auto"  # auto | manual | cost_optimized | quality_first
    AI_PREFER_FREE: bool = True      # Prefer free-tier models when using auto strategy
    AI_LOCAL_CONFIDENCE_THRESHOLD: int = 75  # Skip API if local confidence >= this
    AI_ENHANCE_THRESHOLD: int = 40   # API enhance if confidence between this and LOCAL threshold
    
    # Security/Environment
    API_KEY: str = "super_secret_internal_key" # Replace in prod
    AI_ENGINE_API_KEY: str = "super_secret_internal_key" # Keeping for backward compatibility
    FRONTEND_URL: str = "http://localhost:3000"
    MAX_UPLOAD_SIZE: int = 52428800  # 50 MB
    MAX_FILE_SIZE_MB: int = 50
    
    # Logging
    LOG_LEVEL: str = "INFO"
    ENABLE_JSON_LOGS: bool = True
    
    # Settings config
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,  # Allow both field name and alias
    )

settings = Settings()
