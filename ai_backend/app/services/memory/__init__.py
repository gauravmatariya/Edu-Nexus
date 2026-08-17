"""
app/services/memory — Step 9: Personal Memory, Long-Term Context & Faculty Intelligence

Exports the primary memory services for easy import throughout the codebase.
"""

from app.services.memory.models import (
    MemoryType,
    MemoryConfidence,
    MemoryStatus,
    MemorySource,
    UserMemoryRecord,
    UserMappingMemoryRecord,
    TaskHistoryRecord,
    PersonalizationHints,
    CompiledContext,
    ContextBudget,
)
from app.services.memory.repository import memory_repository
from app.services.memory.summarizer import ConversationSummarizer
from app.services.memory.extractor import MemoryExtractor
from app.services.memory.retriever import MemoryRetriever
from app.services.memory.personalization import PersonalizationEngine
from app.services.memory.context_compiler import ContextCompiler

__all__ = [
    # Models
    "MemoryType",
    "MemoryConfidence",
    "MemoryStatus",
    "MemorySource",
    "UserMemoryRecord",
    "UserMappingMemoryRecord",
    "TaskHistoryRecord",
    "PersonalizationHints",
    "CompiledContext",
    "ContextBudget",
    # Repository
    "memory_repository",
    # Services
    "ConversationSummarizer",
    "MemoryExtractor",
    "MemoryRetriever",
    "PersonalizationEngine",
    "ContextCompiler",
]
