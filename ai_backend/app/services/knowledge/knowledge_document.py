"""
app/services/knowledge/knowledge_document.py — Step 5: Knowledge Data Models

KnowledgeDocument:  Represents a single source document ingested into the knowledge base.
KnowledgeChunk:     Represents a semantic/structural chunk of a KnowledgeDocument.
KnowledgeScope:     Ownership/visibility model (global → institute → dept → module → form → user).

Lifecycle:
  DRAFT      → not yet approved for retrieval
  ACTIVE     → approved, retrievable, indexed
  ARCHIVED   → superseded but retained for history
  REJECTED   → failed QC or explicitly rejected
  INVALIDATED→ linked module/form/document was deleted (never returned in normal retrieval)

Indexing status:
  PENDING    → waiting for async indexing job
  PROCESSING → currently being embedded
  INDEXED    → successfully indexed in VectorStore
  FAILED     → indexing failed (no knowledge stored)

Source authority:
  HIGH   → official system definition, validated form schema, admin-approved policy
  MEDIUM → uploaded institute document, approved template
  LOW    → historical reference, user-uploaded supporting document
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional
from uuid import uuid4

from pydantic import BaseModel, Field, field_validator


# ── Enumerations ──────────────────────────────────────────────────────────────

class KnowledgeSourceType(str, Enum):
    SYSTEM_DOCUMENTATION = "SYSTEM_DOCUMENTATION"
    MODULE_DOCUMENTATION = "MODULE_DOCUMENTATION"
    FORM_DEFINITION      = "FORM_DEFINITION"
    FIELD_DEFINITION     = "FIELD_DEFINITION"
    INSTITUTE_DOCUMENT   = "INSTITUTE_DOCUMENT"
    HELP_CONTENT         = "HELP_CONTENT"
    POLICY               = "POLICY"
    TEMPLATE             = "TEMPLATE"
    UPLOADED_DOCUMENT    = "UPLOADED_DOCUMENT"
    APPROVED_KNOWLEDGE   = "APPROVED_KNOWLEDGE"
    HISTORICAL_REFERENCE = "HISTORICAL_REFERENCE"


class KnowledgeStatus(str, Enum):
    DRAFT       = "DRAFT"
    ACTIVE      = "ACTIVE"
    ARCHIVED    = "ARCHIVED"
    REJECTED    = "REJECTED"
    INVALIDATED = "INVALIDATED"  # linked entity deleted — never returned normally


class KnowledgeIndexingStatus(str, Enum):
    PENDING    = "PENDING"
    PROCESSING = "PROCESSING"
    INDEXED    = "INDEXED"
    FAILED     = "FAILED"


class KnowledgeScopeLevel(str, Enum):
    GLOBAL     = "global"      # visible to all institutes
    INSTITUTE  = "institute"   # one institute only
    DEPARTMENT = "department"  # one department within institute
    MODULE     = "module"      # one module
    FORM       = "form"        # one form
    USER       = "user"        # personal / user-uploaded


class SourceAuthority(str, Enum):
    HIGH   = "HIGH"    # official system definition, admin-approved
    MEDIUM = "MEDIUM"  # uploaded institute doc, approved template
    LOW    = "LOW"     # historical reference, supporting doc


# Source authority weights for reranking
SOURCE_AUTHORITY_WEIGHT: Dict[SourceAuthority, float] = {
    SourceAuthority.HIGH:   1.0,
    SourceAuthority.MEDIUM: 0.6,
    SourceAuthority.LOW:    0.3,
}

# Source type → default authority mapping
SOURCE_TYPE_AUTHORITY: Dict[KnowledgeSourceType, SourceAuthority] = {
    KnowledgeSourceType.SYSTEM_DOCUMENTATION: SourceAuthority.HIGH,
    KnowledgeSourceType.FORM_DEFINITION:      SourceAuthority.HIGH,
    KnowledgeSourceType.FIELD_DEFINITION:     SourceAuthority.HIGH,
    KnowledgeSourceType.POLICY:               SourceAuthority.HIGH,
    KnowledgeSourceType.MODULE_DOCUMENTATION: SourceAuthority.MEDIUM,
    KnowledgeSourceType.APPROVED_KNOWLEDGE:   SourceAuthority.MEDIUM,
    KnowledgeSourceType.TEMPLATE:             SourceAuthority.MEDIUM,
    KnowledgeSourceType.INSTITUTE_DOCUMENT:   SourceAuthority.MEDIUM,
    KnowledgeSourceType.HELP_CONTENT:         SourceAuthority.MEDIUM,
    KnowledgeSourceType.UPLOADED_DOCUMENT:    SourceAuthority.LOW,
    KnowledgeSourceType.HISTORICAL_REFERENCE: SourceAuthority.LOW,
}


# ── KnowledgeScope ────────────────────────────────────────────────────────────

class KnowledgeScope(BaseModel):
    """
    Ownership and visibility descriptor.

    The retrieval pipeline uses this to enforce access rules:
    - institute_id is ALWAYS sourced from agent_context (never from LLM args)
    - user_id is only populated for USER-scoped documents
    """
    level:        KnowledgeScopeLevel = KnowledgeScopeLevel.INSTITUTE
    institute_id: Optional[str]       = None
    department:   Optional[str]       = None
    module_id:    Optional[str]       = None
    form_id:      Optional[str]       = None
    user_id:      Optional[str]       = None   # only for USER-scoped docs

    def allows_access(self, user_institute: str, user_id: Optional[str] = None,
                      module_id: Optional[str] = None, form_id: Optional[str] = None) -> bool:
        """Returns True if this scope is accessible by the given user context."""
        if self.level == KnowledgeScopeLevel.GLOBAL:
            return True
        if self.level == KnowledgeScopeLevel.INSTITUTE:
            return self.institute_id == user_institute
        if self.level == KnowledgeScopeLevel.DEPARTMENT:
            return self.institute_id == user_institute
        if self.level == KnowledgeScopeLevel.MODULE:
            return self.institute_id == user_institute and (
                module_id is None or self.module_id == module_id
            )
        if self.level == KnowledgeScopeLevel.FORM:
            return self.institute_id == user_institute and (
                form_id is None or self.form_id == form_id
            )
        if self.level == KnowledgeScopeLevel.USER:
            return self.user_id == user_id
        return False

    def to_filter_dict(self) -> Dict[str, Any]:
        """Returns MongoDB-compatible filter fields."""
        f: Dict[str, Any] = {"scope.level": self.level.value}
        if self.institute_id:
            f["scope.institute_id"] = self.institute_id
        if self.department:
            f["scope.department"] = self.department
        if self.module_id:
            f["scope.module_id"] = self.module_id
        if self.form_id:
            f["scope.form_id"] = self.form_id
        if self.user_id:
            f["scope.user_id"] = self.user_id
        return f


# ── KnowledgeDocument ─────────────────────────────────────────────────────────

class KnowledgeDocument(BaseModel):
    """
    A versioned, scoped source document in the EduNexus Knowledge Base.

    One KnowledgeDocument → many KnowledgeChunks (stored in knowledgechunks collection).
    """
    knowledge_id:     str = Field(default_factory=lambda: str(uuid4()))
    source_type:      KnowledgeSourceType
    title:            str
    source_filename:  Optional[str] = None

    scope:            KnowledgeScope

    status:           KnowledgeStatus         = KnowledgeStatus.DRAFT
    indexing_status:  KnowledgeIndexingStatus = KnowledgeIndexingStatus.PENDING

    version:          int             = 1
    source_authority: SourceAuthority = SourceAuthority.MEDIUM
    knowledge_confidence: float       = 0.8

    # Content fingerprint for duplicate / change detection
    content_hash:     Optional[str]   = None

    # Ingestion metadata
    source_metadata:  Dict[str, Any]  = Field(default_factory=dict)
    chunk_count:      int             = 0

    # Timestamps
    created_at:  datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at:  datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    created_by:  Optional[str] = None

    # Indexing error (if FAILED)
    indexing_error: Optional[str] = None

    @field_validator("knowledge_confidence")
    @classmethod
    def clamp_confidence(cls, v: float) -> float:
        return max(0.0, min(1.0, v))

    @classmethod
    def compute_hash(cls, content: str) -> str:
        """SHA-256 hash of content for duplicate/change detection."""
        return hashlib.sha256(content.encode("utf-8")).hexdigest()

    def to_mongo(self) -> Dict[str, Any]:
        d = self.model_dump()
        d["scope"] = self.scope.model_dump()
        d["status"] = self.status.value
        d["indexing_status"] = self.indexing_status.value
        d["source_type"] = self.source_type.value
        d["source_authority"] = self.source_authority.value
        return d

    @classmethod
    def from_mongo(cls, doc: Dict[str, Any]) -> "KnowledgeDocument":
        doc = dict(doc)
        doc.pop("_id", None)
        if isinstance(doc.get("scope"), dict):
            doc["scope"] = KnowledgeScope(**doc["scope"])
        return cls(**doc)


# ── KnowledgeChunk ────────────────────────────────────────────────────────────

class KnowledgeChunk(BaseModel):
    """
    A semantic/structural chunk of a KnowledgeDocument.

    Stored in `knowledgechunks` collection.
    Indexed in ChromaDB VectorStore with chunk_id as doc_id.

    Metadata retained for precise context-aware retrieval and reranking.
    """
    chunk_id:     str = Field(default_factory=lambda: str(uuid4()))
    knowledge_id: str

    # Content
    text:         str
    text_preview: str = ""   # first 200 chars, safe to return in API responses

    # Document structure
    section:     Optional[str] = None
    subsection:  Optional[str] = None
    page:        Optional[int] = None
    chunk_index: int           = 0   # position within the parent document

    # Inherited from KnowledgeDocument
    source_type:      KnowledgeSourceType
    scope:            KnowledgeScope
    version:          int             = 1
    status:           KnowledgeStatus = KnowledgeStatus.DRAFT
    source_authority: SourceAuthority = SourceAuthority.MEDIUM
    source_filename:  Optional[str]   = None
    title:            str             = ""

    # VectorStore reference
    chroma_id: Optional[str] = None

    # Retrieval scoring (populated at query time, not stored)
    semantic_score: float = 0.0
    lexical_score:  float = 0.0
    rerank_score:   float = 0.0

    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def model_post_init(self, __context: Any) -> None:
        if self.text and not self.text_preview:
            self.text_preview = self.text[:200].strip()
        if not self.chroma_id:
            self.chroma_id = f"chunk:{self.chunk_id}"

    def to_mongo(self) -> Dict[str, Any]:
        d = self.model_dump(exclude={"semantic_score", "lexical_score", "rerank_score"})
        d["scope"] = self.scope.model_dump()
        d["status"] = self.status.value
        d["source_type"] = self.source_type.value
        d["source_authority"] = self.source_authority.value
        return d

    @classmethod
    def from_mongo(cls, doc: Dict[str, Any]) -> "KnowledgeChunk":
        doc = dict(doc)
        doc.pop("_id", None)
        if isinstance(doc.get("scope"), dict):
            doc["scope"] = KnowledgeScope(**doc["scope"])
        return cls(**doc)

    def to_chroma_metadata(self) -> Dict[str, str]:
        """Returns ChromaDB-compatible metadata (all strings)."""
        return {
            "knowledge_id":   self.knowledge_id,
            "chunk_id":       self.chunk_id,
            "source_type":    self.source_type.value,
            "institute_id":   self.scope.institute_id or "",
            "module_id":      self.scope.module_id    or "",
            "form_id":        self.scope.form_id      or "",
            "user_id":        self.scope.user_id      or "",
            "scope_level":    self.scope.level.value,
            "status":         self.status.value,
            "version":        str(self.version),
            "source_authority": self.source_authority.value,
            "section":        self.section or "",
            "page":           str(self.page or ""),
            "title":          self.title[:100],
        }

    def to_citation(self) -> Dict[str, Any]:
        """Returns safe citation metadata for LLM response injection."""
        return {
            "title":          self.title,
            "source_type":    self.source_type.value,
            "section":        self.section,
            "page":           self.page,
            "version":        self.version,
            "source_authority": self.source_authority.value,
            "source_filename": self.source_filename,
        }


# ── KnowledgeFeedback ─────────────────────────────────────────────────────────

class KnowledgeFeedback(BaseModel):
    """
    Records user feedback on a retrieved knowledge chunk.
    Does NOT automatically alter knowledge — feeds into future moderation.
    """
    feedback_id:  str = Field(default_factory=lambda: str(uuid4()))
    chunk_id:     str
    knowledge_id: str
    user_id:      str
    institute_id: str
    rating:       str   # "helpful" | "not_helpful" | "incorrect" | "outdated"
    comment:      Optional[str] = None
    created_at:   datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ── KnowledgeConflictEvent ────────────────────────────────────────────────────

class KnowledgeConflictEvent(BaseModel):
    """Internal event emitted when retrieved knowledge contradicts live tool data."""
    event_id:           str = Field(default_factory=lambda: str(uuid4()))
    request_id:         Optional[str] = None
    knowledge_id:       str
    chunk_id:           str
    live_tool:          str
    conflict_field:     str
    knowledge_value:    str
    live_value:         str
    resolution:         str = "LIVE_DATA_WINS"
    institute_id:       str
    created_at:         datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
