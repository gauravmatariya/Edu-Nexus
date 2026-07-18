from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    # App
    PROJECT_NAME: str = "EduNexus Enterprise AI Engine"
    API_V1_STR: str = "/api/v1"
    
    # Database
    MONGO_URI: str = "mongodb://127.0.0.1:27017/edunexus"
    MONGO_DB_NAME: str = "edunexus_ai"
    
    # OpenRouter
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
    AI_MODEL: str = "google/gemini-2.5-flash"
    DEFAULT_MODEL: str = "google/gemini-2.5-flash"
    AI_MODEL_FALLBACKS: str = ""
    OPENAI_TIMEOUT_MS: int = 120000
    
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
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

settings = Settings()
