"""
app/services/memory/memory_tools.py — Step 9: Memory Tool Executors

Implements the execution functions for the four memory tools:
  memory.search  — Search user's memories (READ)
  memory.get     — Get a specific memory (READ)
  memory.save    — Save a memory with full policy enforcement (CONTROLLED WRITE)
  memory.revoke  — Revoke a user's own memory (USER-CONTROLLED WRITE)

SECURITY:
  - identity ALWAYS comes from agent_context (trusted server-side) — never from LLM args
  - Write operations apply full 7-step save policy before persisting
  - memory.save cannot create institutional/shared memories — only user-scoped
  - memory.revoke enforces dual ownership (user_id + institute_id) on every operation
  - Forbidden patterns are checked before any save (no credentials/privilege claims)
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

from app.services.memory.models import (
    MemoryConfidence,
    MemorySource,
    MemoryStatus,
    MemoryType,
    UserMemoryRecord,
    _sanitize_memory_value,
    FORBIDDEN_MEMORY_PATTERNS,
)
from app.services.memory.repository import memory_repository
from app.services.memory.retriever import memory_retriever

logger = logging.getLogger("ai_backend.memory.tools")


def _get_user_context(agent_context: Dict[str, Any]) -> Dict[str, str]:
    """
    Extract user identity from trusted agent_context.
    SECURITY: Identity comes from server-side auth context, never from LLM arguments.
    """
    user = agent_context.get("user") or {}
    user_id      = user.get("id") or user.get("userId") or user.get("user_id") or ""
    institute_id = user.get("instituteId") or user.get("institute_id") or ""
    department   = user.get("department") or user.get("departmentId") or ""
    return {
        "user_id":       user_id,
        "institute_id":  institute_id,
        "department_id": department,
    }


def _validate_save_policy(memory_type: str, key: str, value: str) -> Optional[str]:
    """
    7-step pre-save policy check.
    Returns error message if policy violated, None if OK to save.

    Steps:
      1. Classify memory type (valid enum value)
      2. Validate key format
      3. Validate value not empty
      4. Check forbidden patterns (no secrets/credentials/privilege claims)
      5. Check memory type is user-scoped (not institutional)
      6. Check key length
      7. Check value length
    """
    # Step 1: Valid memory type
    valid_types = {t.value for t in MemoryType}
    if memory_type not in valid_types:
        return f"Invalid memory type '{memory_type}'. Must be one of: {valid_types}"

    # Step 2: Key format
    import re
    if not re.match(r"^[a-z0-9_]{1,100}$", key):
        return f"Memory key must be lowercase alphanumeric with underscores only (got: '{key}')"

    # Step 3: Value not empty
    if not value or not value.strip():
        return "Memory value cannot be empty"

    # Step 4: Forbidden patterns
    value_lower = value.lower()
    key_lower   = key.lower()
    combined    = f"{key_lower} {value_lower}"
    for pattern in FORBIDDEN_MEMORY_PATTERNS:
        if pattern in combined:
            return (
                f"Memory contains forbidden content ('{pattern}'). "
                "Secrets, credentials, and privilege claims cannot be stored in memory."
            )

    # Step 5: Type must be user-scoped (APPROVED_MAPPING handled separately)
    institutional_types = {"INSTITUTIONAL_KNOWLEDGE"}
    if memory_type in institutional_types:
        return f"Memory type '{memory_type}' cannot be stored via this tool (institutional knowledge is managed separately)"

    # Step 6: Key length
    if len(key) > 100:
        return "Memory key too long (max 100 characters)"

    # Step 7: Value length
    if len(value) > 2000:
        return "Memory value too long (max 2000 characters)"

    return None  # All checks passed


# ── Tool: memory.search ───────────────────────────────────────────────────────

async def memory_search_execute(
    agent_context: Dict[str, Any],
    args:          Dict[str, Any],
) -> Dict[str, Any]:
    """
    memory.search — Search the current user's memories.

    Args (from LLM):
      query:   str (required) — search query
      types:   List[str] (optional) — memory type filter
      limit:   int (optional, max 10) — max results

    Returns list of matched memories (non-sensitive metadata + value).
    """
    ctx = _get_user_context(agent_context)
    user_id      = ctx["user_id"]
    institute_id = ctx["institute_id"]

    if not user_id or not institute_id:
        return {"success": False, "error": "Authentication context required", "memories": []}

    query = str(args.get("query", "")).strip()
    if not query:
        return {"success": False, "error": "Query is required", "memories": []}

    # Type filter (safe enum conversion)
    raw_types = args.get("types") or []
    types = []
    for t in raw_types:
        try:
            types.append(MemoryType(t))
        except ValueError:
            pass  # Ignore invalid types

    limit = min(int(args.get("limit", 5)), 10)  # Max 10

    try:
        memories = await memory_retriever.retrieve_for_task(
            user_id=user_id,
            institute_id=institute_id,
            task_text=query,
            max_memories=limit,
            types=types if types else None,
        )

        results = [
            {
                "memory_id":  m.memory_id,
                "type":       m.type.value,
                "key":        m.key,
                "value":      m.value,
                "confidence": m.confidence.value,
                "status":     m.status.value,
                "created_at": m.created_at.isoformat(),
            }
            for m in memories if m.is_active()
        ]

        return {
            "success":      True,
            "memories":     results,
            "count":        len(results),
            "query":        query,
        }

    except Exception as e:
        logger.error("[memory.search] Failed: %s", e)
        return {"success": False, "error": "Memory search failed", "memories": []}


# ── Tool: memory.get ──────────────────────────────────────────────────────────

async def memory_get_execute(
    agent_context: Dict[str, Any],
    args:          Dict[str, Any],
) -> Dict[str, Any]:
    """
    memory.get — Get a specific memory by ID.

    SECURITY: Always verifies user_id AND institute_id ownership.
    """
    ctx = _get_user_context(agent_context)
    user_id      = ctx["user_id"]
    institute_id = ctx["institute_id"]

    if not user_id or not institute_id:
        return {"success": False, "error": "Authentication context required"}

    memory_id = str(args.get("memory_id", "")).strip()
    if not memory_id:
        return {"success": False, "error": "memory_id is required"}

    try:
        memory = await memory_repository.get_memory_by_id(
            memory_id=memory_id,
            user_id=user_id,        # OWNERSHIP VERIFY
            institute_id=institute_id,  # OWNERSHIP VERIFY
        )

        if not memory:
            return {"success": False, "error": "Memory not found or not accessible"}

        if not memory.is_active():
            return {"success": False, "error": f"Memory is not active (status: {memory.status.value})"}

        return {
            "success":    True,
            "memory_id":  memory.memory_id,
            "type":       memory.type.value,
            "key":        memory.key,
            "value":      memory.value,
            "confidence": memory.confidence.value,
            "status":     memory.status.value,
            "created_at": memory.created_at.isoformat(),
            "expires_at": memory.expires_at.isoformat() if memory.expires_at else None,
        }

    except Exception as e:
        logger.error("[memory.get] Failed: %s", e)
        return {"success": False, "error": "Memory retrieval failed"}


# ── Tool: memory.save ─────────────────────────────────────────────────────────

async def memory_save_execute(
    agent_context: Dict[str, Any],
    args:          Dict[str, Any],
) -> Dict[str, Any]:
    """
    memory.save — Save a memory with full policy enforcement.

    The model cannot arbitrarily save any content.
    Full 7-step policy is applied before persisting.

    Args:
      type:      MemoryType value (required)
      key:       Semantic key (required, lowercase alphanumeric + underscores)
      value:     Memory value (required, sanitized)
      confidence: MemoryConfidence (optional, default MEDIUM for AI-initiated saves)
      ttl_days:  int (optional, 0=never expires)

    Note: AI-initiated saves use MEDIUM confidence by default.
    Only explicit user instructions trigger HIGH confidence via extractor.
    """
    ctx = _get_user_context(agent_context)
    user_id      = ctx["user_id"]
    institute_id = ctx["institute_id"]
    department   = ctx["department_id"]

    if not user_id or not institute_id:
        return {"success": False, "error": "Authentication context required"}

    memory_type = str(args.get("type", "")).strip()
    key         = str(args.get("key", "")).strip().lower()
    value       = str(args.get("value", "")).strip()
    ttl_days    = args.get("ttl_days", 90)  # Default 90 days for tool-saved memories

    # Apply save policy
    policy_error = _validate_save_policy(memory_type, key, value)
    if policy_error:
        logger.warning("[memory.save] Policy rejected: %s", policy_error)
        return {"success": False, "error": policy_error, "policy_rejected": True}

    # Sanitize value
    try:
        value = _sanitize_memory_value(value)
    except ValueError as e:
        return {"success": False, "error": str(e), "policy_rejected": True}

    # AI-initiated saves are MEDIUM confidence (user explicit = HIGH, via extractor)
    confidence = MemoryConfidence.MEDIUM
    raw_conf = args.get("confidence", "").upper()
    if raw_conf == "LOW":
        confidence = MemoryConfidence.LOW

    # Expiry
    expires_at = None
    if ttl_days and int(ttl_days) > 0:
        expires_at = datetime.now(timezone.utc) + timedelta(days=int(ttl_days))

    try:
        record = UserMemoryRecord(
            user_id=user_id,
            institute_id=institute_id,
            department_id=department or None,
            type=MemoryType(memory_type),
            key=key,
            value=value,
            confidence=confidence,
            source=MemorySource.USER_CONFIRMATION,  # Via explicit tool call
            status=MemoryStatus.ACTIVE,
            expires_at=expires_at,
        )

        success = await memory_repository.save_memory(record)

        if success:
            logger.info(
                "[memory.save] Saved memory: user=%s type=%s key=%s conf=%s",
                user_id[:8], memory_type, key, confidence.value
            )
            return {
                "success":   True,
                "memory_id": record.memory_id,
                "type":      record.type.value,
                "key":       record.key,
                "value":     record.value,
                "confidence": record.confidence.value,
                "expires_at": expires_at.isoformat() if expires_at else None,
            }
        else:
            return {"success": False, "error": "Failed to save memory"}

    except Exception as e:
        logger.error("[memory.save] Failed: %s", e)
        return {"success": False, "error": "Memory save failed"}


# ── Tool: memory.revoke ───────────────────────────────────────────────────────

async def memory_revoke_execute(
    agent_context: Dict[str, Any],
    args:          Dict[str, Any],
) -> Dict[str, Any]:
    """
    memory.revoke — Revoke a user's own memory.

    SECURITY:
      - User can only revoke their own memories
      - Dual ownership (user_id + institute_id) verified before revoke
      - REVOKED memories are permanently excluded from retrieval

    Args:
      memory_id: str (optional) — specific memory to revoke
      key:       str (optional) — revoke by key (revokes all matching)
      type:      str (optional) — used with key for specific type revocation
    """
    ctx = _get_user_context(agent_context)
    user_id      = ctx["user_id"]
    institute_id = ctx["institute_id"]

    if not user_id or not institute_id:
        return {"success": False, "error": "Authentication context required"}

    memory_id = str(args.get("memory_id", "")).strip()
    key       = str(args.get("key", "")).strip().lower()
    type_str  = str(args.get("type", "")).strip()

    if memory_id:
        # Revoke specific memory (by ID, ownership verified)
        success = await memory_repository.revoke_memory(
            memory_id=memory_id,
            user_id=user_id,        # OWNERSHIP
            institute_id=institute_id,  # OWNERSHIP
        )
        if success:
            return {"success": True, "revoked": memory_id, "message": "Memory revoked successfully"}
        else:
            return {"success": False, "error": "Memory not found or not owned by you"}

    elif key:
        # Revoke by key
        mem_type = MemoryType.USER_PREFERENCE  # Default
        if type_str:
            try:
                mem_type = MemoryType(type_str)
            except ValueError:
                pass

        success = await memory_repository.revoke_memory_by_key(
            user_id=user_id,
            institute_id=institute_id,
            memory_type=mem_type,
            key=key,
        )
        if success:
            return {"success": True, "revoked_key": key, "message": f"Memory '{key}' revoked"}
        else:
            return {"success": False, "error": f"No active memory found for key '{key}'"}

    else:
        return {"success": False, "error": "Provide either memory_id or key to revoke"}
