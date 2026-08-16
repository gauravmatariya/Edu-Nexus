"""
app/services/intelligence/information_need_classifier.py — Step 5

Heuristic router: classifies user messages into information need categories
to determine which agents to invoke.

Categories:
  GENERAL          → plain LLM response (greeting, opinion, general question)
  DATA_ONLY        → DataAgent only (live submission counts, faculty lists, etc.)
  KNOWLEDGE_ONLY   → KnowledgeAgent only (definitions, form explanations)
  KNOWLEDGE_AND_DATA → Both agents (explain + show current data)

NO LLM CALL — pure keyword/pattern matching for speed and reliability.
This classification runs on every message before any agent is invoked.

Performance target: < 1ms per classification.
"""

from __future__ import annotations

import re
from enum import Enum
from typing import Dict, FrozenSet, Set


class InformationNeed(str, Enum):
    GENERAL           = "GENERAL"
    DATA_ONLY         = "DATA_ONLY"
    KNOWLEDGE_ONLY    = "KNOWLEDGE_ONLY"
    KNOWLEDGE_AND_DATA = "KNOWLEDGE_AND_DATA"


# ── Keyword sets ──────────────────────────────────────────────────────────────

# DATA signals: need live DB access, current counts, real records
_DATA_KEYWORDS: FrozenSet[str] = frozenset({
    "submission", "submit", "incomplete", "pending", "record", "kitne",
    "how many", "show me", "list", "dikhao", "batao", "count", "total",
    "status", "mera", "mere", "my submissions", "my records", "my forms",
    "missing", "not submitted", "faculty list", "academic year current",
    "current year", "show faculty", "my profile", "incomplete records",
    "submitted by", "who submitted", "deadline", "due date",
})

# KNOWLEDGE signals: need knowledge base / documentation
_KNOWLEDGE_KEYWORDS: FrozenSet[str] = frozenset({
    "kya hai", "what is", "what does", "how does", "explain",
    "definition", "meaning", "mandatory", "required field", "optional",
    "purpose of", "section mein", "section me", "what should i fill",
    "how to fill", "what is asked", "form kya", "module kya",
    "template", "policy", "guideline", "rule", "instruction",
    "publication", "research module", "field ka matlab", "format",
    "documentation", "help", "what information", "what data", "criteria",
    "naac", "nirf", "accreditation", "iqac",
})

# GENERAL signals: conversational / not requiring agents
_GENERAL_KEYWORDS: FrozenSet[str] = frozenset({
    "hello", "hi", "hey", "thanks", "thank you", "dhanyawad",
    "good morning", "good evening", "bye", "goodbye", "how are you",
    "kya haal", "theek hai", "ok", "okay", "alright", "sure",
})

# Combined: both live data AND knowledge needed
_COMBO_PATTERNS = [
    ("incomplete kyun",    InformationNeed.KNOWLEDGE_AND_DATA),
    ("why incomplete",     InformationNeed.KNOWLEDGE_AND_DATA),
    ("kyun incomplete",    InformationNeed.KNOWLEDGE_AND_DATA),
    ("what is missing",    InformationNeed.KNOWLEDGE_AND_DATA),
    ("explain incomplete", InformationNeed.KNOWLEDGE_AND_DATA),
    ("help with form",     InformationNeed.KNOWLEDGE_AND_DATA),
    ("form fill karo",     InformationNeed.KNOWLEDGE_AND_DATA),
    ("submission complete karo", InformationNeed.KNOWLEDGE_AND_DATA),
    ("why is field",       InformationNeed.KNOWLEDGE_AND_DATA),
    ("why is my",          InformationNeed.KNOWLEDGE_AND_DATA),
    ("analyze my",         InformationNeed.KNOWLEDGE_AND_DATA),
    ("check my",           InformationNeed.KNOWLEDGE_AND_DATA),
]


def classify(message: str) -> InformationNeed:
    """
    Classify a user message into an InformationNeed category.

    Runtime: O(k) where k = number of keywords. No LLM call.

    Examples:
      "hello" → GENERAL
      "kitne incomplete submissions hain" → DATA_ONLY
      "what does the Publications field mean?" → KNOWLEDGE_ONLY
      "why is my submission incomplete?" → KNOWLEDGE_AND_DATA
    """
    if not message or not message.strip():
        return InformationNeed.GENERAL

    lower = message.lower().strip()

    # 1. Check GENERAL first (short-circuit common greetings)
    if len(lower) < 20 or any(kw in lower for kw in _GENERAL_KEYWORDS):
        # But still check if it also has data/knowledge keywords
        has_data = any(kw in lower for kw in _DATA_KEYWORDS)
        has_know = any(kw in lower for kw in _KNOWLEDGE_KEYWORDS)
        if not has_data and not has_know:
            return InformationNeed.GENERAL

    # 2. Check combo patterns (highest specificity)
    for pattern, need in _COMBO_PATTERNS:
        if pattern in lower:
            return need

    # 3. Score data vs knowledge signals
    data_score = sum(1 for kw in _DATA_KEYWORDS    if kw in lower)
    know_score = sum(1 for kw in _KNOWLEDGE_KEYWORDS if kw in lower)

    # 4. Combined if both signals are strong
    if data_score >= 1 and know_score >= 1:
        return InformationNeed.KNOWLEDGE_AND_DATA

    if know_score >= 1:
        return InformationNeed.KNOWLEDGE_ONLY

    if data_score >= 1:
        return InformationNeed.DATA_ONLY

    # 5. Default: let LLM handle it without agents (avoids unnecessary tool calls)
    return InformationNeed.GENERAL


def should_use_rag(message: str) -> bool:
    """Quick check: True if knowledge retrieval might be useful."""
    need = classify(message)
    return need in (InformationNeed.KNOWLEDGE_ONLY, InformationNeed.KNOWLEDGE_AND_DATA)


def should_use_data(message: str) -> bool:
    """Quick check: True if live data retrieval is needed."""
    need = classify(message)
    return need in (InformationNeed.DATA_ONLY, InformationNeed.KNOWLEDGE_AND_DATA)
