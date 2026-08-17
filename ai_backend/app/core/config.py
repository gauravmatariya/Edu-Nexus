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
    MONGO_DB_NAME: str = "studentDB"

    @property
    def effective_mongo_uri(self) -> str:
        return self.MONGO_URI

    # Groq (Primary fast provider)
    GROQ_API_KEY: str = ""
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    GROQ_DEFAULT_MODEL: str = "llama-3.3-70b-versatile"

    # OpenRouter (Overflow/Fallback)
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
    AI_MODEL: str = "google/gemma-4-31b-it:free"
    DEFAULT_MODEL: str = "google/gemma-4-31b-it:free"
    AI_MODEL_FALLBACK: str = "meta-llama/llama-3.3-70b-instruct:free"
    AI_MODEL_FALLBACKS: str = "meta-llama/llama-3.3-70b-instruct:free"
    OPENAI_TIMEOUT_MS: int = 180000
    OPENAI_MAX_TOKENS: int = 16384
    AI_CHUNK_MAX_TOKENS: int = 8192

    # ── Step 6: New AI Providers ──────────────────────────────────────────────
    # Gemini
    GEMINI_API_KEY: str = ""
    GEMINI_PRIMARY_MODEL: str = "gemini-2.5-flash"

    # NVIDIA NIM
    NVIDIA_API_KEY: str = ""
    NVIDIA_PRIMARY_MODEL: str = "nvidia/llama-3.1-nemotron-ultra-253b-v1"
    NVIDIA_EMBEDDING_MODEL: str = "nvidia/nv-embedqa-e5-v5"

    # DeepSeek
    DEEPSEEK_API_KEY: str = ""
    DEEPSEEK_PRIMARY_MODEL: str = "deepseek-chat"

    # ── Step 6: Multi-Provider Routing ───────────────────────────────────────
    AI_DEFAULT_PROVIDER: str = "groq"
    AI_FALLBACK_PROVIDER: str = "openrouter"

    # Role-specific provider assignments (blank = auto-routing)
    AI_PLANNER_PROVIDER: str = "gemini"
    AI_SUPERVISOR_PROVIDER: str = "gemini"
    AI_DATA_PROVIDER: str = "groq"
    AI_ANALYTICS_PROVIDER: str = "groq"
    AI_FORM_PROVIDER: str = "gemini"
    AI_VALIDATION_PROVIDER: str = "nvidia"
    AI_KNOWLEDGE_PROVIDER: str = "groq"

    # Role-specific overrides (highest priority, optional)
    AI_ROLE_SUPERVISOR_PROVIDER: str = ""
    AI_ROLE_PLANNER_PROVIDER: str = ""
    AI_ROLE_DATA_PROVIDER: str = ""
    AI_ROLE_ANALYTICS_PROVIDER: str = ""
    AI_ROLE_FORM_PROVIDER: str = ""
    AI_ROLE_VALIDATOR_PROVIDER: str = ""

    # ── Step 6: Agent Execution Budgets ───────────────────────────────────────
    AGENT_MAX_STEPS: int = 15
    AGENT_MAX_AGENT_CALLS: int = 10
    AGENT_MAX_MODEL_CALLS: int = 15
    AGENT_MAX_TOOL_CALLS: int = 20
    AGENT_MAX_PARALLEL_TASKS: int = 4

    # Task budgets by complexity
    BUDGET_SIMPLE_MAX_MODEL_CALLS: int = 2
    BUDGET_MODERATE_MAX_MODEL_CALLS: int = 5
    BUDGET_COMPLEX_MAX_MODEL_CALLS: int = 12
    BUDGET_CRITICAL_MAX_MODEL_CALLS: int = 15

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
    API_KEY: str = ""
    AI_ENGINE_API_KEY: str = ""
    FRONTEND_URL: str = "http://localhost:3000"
    MAX_UPLOAD_SIZE: int = 52428800  # 50 MB
    MAX_FILE_SIZE_MB: int = 50

    # Step 7: Autofill Engine
    AUTOFILL_FUZZY_THRESHOLD: int = 82
    AUTOFILL_SEMANTIC_THRESHOLD: float = 0.70
    AUTOFILL_MIN_CONFIDENCE: int = 65
    AUTOFILL_OUTPUT_DIR: str = "./autofill_output"
    AUTOFILL_MAX_FILE_MB: int = 20
    ARTIFACT_EXPIRY_HOURS: int = 72

    # ── Step 8: Controlled Action System ──────────────────────────────────────
    # Risk threshold at or above which confirmation is required (LOW|MEDIUM|HIGH|CRITICAL)
    AGENT_ACTION_CONFIRM_THRESHOLD: str = "MEDIUM"
    # Maximum records in a single bulk action (e.g. module.send)
    AGENT_MAX_BULK_RECORDS: int = 100
    # Seconds before a pending confirmation token expires
    AGENT_CONFIRMATION_EXPIRY_SECONDS: int = 300
    # Per-user per-minute write action limit
    AGENT_ACTION_RATE_LIMIT_PER_MIN: int = 10
    # Per-task lifetime write action limit (across all steps)
    AGENT_ACTION_RATE_LIMIT_PER_TASK: int = 50
    # Default to dry_run=True when action agent is invoked without explicit flag
    AGENT_ACTION_DRY_RUN_DEFAULT: bool = True
    # How long Python-side audit records are retained (days, 0 = forever)
    AGENT_ACTION_AUDIT_RETENTION_DAYS: int = 90
    # Action endpoint timeout in seconds (longer than read timeout)
    AGENT_ACTION_TIMEOUT_S: float = 15.0

    # ── Step 9: Personal Memory System ────────────────────────────────────────
    # Messages to keep in recent context window
    MEMORY_MAX_RECENT_MESSAGES: int = 10
    # Number of new messages before triggering conversation summarization
    MEMORY_SUMMARY_TRIGGER_MESSAGES: int = 10
    # Maximum memories injected into a single context call
    MEMORY_MAX_INJECTED_MEMORIES: int = 5
    # Maximum RAG chunks in compiled context
    MEMORY_MAX_RAG_CHUNKS: int = 5
    # Approximate max token budget for compiled context (character-based estimate)
    MEMORY_CONTEXT_MAX_TOKENS: int = 3000
    # TTL for user preference memories (0 = no expiry)
    MEMORY_PREFERENCE_TTL_DAYS: int = 0
    # TTL for workflow preference memories
    MEMORY_WORKFLOW_PREF_TTL_DAYS: int = 180
    # TTL for app context memories (module, academic year mentions)
    MEMORY_APP_CONTEXT_TTL_DAYS: int = 7
    # TTL for task history references
    MEMORY_TASK_HISTORY_TTL_DAYS: int = 90
    # Schema version for migration support
    MEMORY_SCHEMA_VERSION: int = 1
    # ChromaDB collection for user memory vectors
    MEMORY_VECTOR_COLLECTION: str = "user_memories"

    # ── Step 10: Verification & Self-Healing ──────────────────────────────────
    AGENT_MAX_REPAIR_ATTEMPTS: int = 2
    AGENT_MAX_REPLAN_ATTEMPTS: int = 1
    CIRCUIT_BREAKER_THRESHOLD: int = 3
    VERIFICATION_ENABLED: bool = True
    VERIFICATION_TIMEOUT_S: float = 10.0
    ARTIFACT_VALIDATION_ENABLED: bool = True
    NUMERIC_VERIFICATION_ENABLED: bool = True
    CHECKPOINT_ENABLED: bool = True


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
