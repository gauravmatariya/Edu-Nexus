from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    # App
    PROJECT_NAME: str = "Edunexus AI Engine"
    API_V1_STR: str = "/api"
    
    # Database
    MONGO_URI: str = "mongodb://127.0.0.1:27017/edunexus"
    
    # OpenRouter
    OPENROUTER_API_KEY: str = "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"
    OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
    AI_MODEL: str = "google/gemini-2.0-flash-001"
    AI_MODEL_FALLBACKS: str = ""
    OPENAI_TIMEOUT_MS: int = 120000
    
    # Security/Environment
    AI_ENGINE_API_KEY: str = "super_secret_internal_key" # Replace in prod
    FRONTEND_URL: str = "http://localhost:3000"
    MAX_UPLOAD_SIZE: int = 52428800  # 50 MB
    
    # Settings config
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

settings = Settings()
