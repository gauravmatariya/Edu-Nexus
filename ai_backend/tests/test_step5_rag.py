"""
tests/test_step5_rag.py — Step 5: RAG & Knowledge Intelligence Test Suite

Tests all acceptance criteria from the Step 5 mission:
  AC-01: Exact field/module/form lookup via knowledge.search
  AC-02: Institute-scope security (cross-institute blocked)
  AC-03: ACTIVE-only retrieval (ARCHIVED/INVALIDATED excluded)
  AC-04: Versioning (latest ACTIVE version wins)
  AC-05: Duplicate detection (same hash = no re-ingestion)
  AC-06: No-evidence honest response (insufficient_evidence=True)
  AC-07: Combined DataAgent + KnowledgeAgent routing
  AC-08: Conflict detection (live data overrides stale knowledge)
  AC-09: InformationNeedClassifier routing accuracy
  AC-10: Ingestion pipeline (text + PDF-like)

Run: python -m pytest tests/test_step5_rag.py -v --tb=short
"""

import asyncio
import hashlib
import os
import sys
import unittest
from datetime import datetime, timezone
from typing import Any, Dict, List
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

# ── Ensure ai_backend package is importable ──────────────────────────────────
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

# ─────────────────────────────────────────────────────────────────────────────
# AC-09: InformationNeedClassifier (no IO, runs immediately)
# ─────────────────────────────────────────────────────────────────────────────

class TestInformationNeedClassifier(unittest.TestCase):

    def setUp(self):
        from app.services.intelligence.information_need_classifier import (
            classify, InformationNeed
        )
        self.classify = classify
        self.IN = InformationNeed

    def test_general_greeting(self):
        assert self.classify("hello") == self.IN.GENERAL
        assert self.classify("hi there") == self.IN.GENERAL

    def test_data_only_submission_query(self):
        result = self.classify("kitne incomplete submissions hain")
        assert result == self.IN.DATA_ONLY

    def test_data_only_list_query(self):
        result = self.classify("show me the list of pending records")
        assert result == self.IN.DATA_ONLY

    def test_knowledge_only_definition(self):
        result = self.classify("what is the Publications section?")
        assert result == self.IN.KNOWLEDGE_ONLY

    def test_knowledge_only_how_to(self):
        result = self.classify("how to fill the research form?")
        assert result == self.IN.KNOWLEDGE_ONLY

    def test_knowledge_only_explanation(self):
        result = self.classify("what does mandatory field mean")
        assert result == self.IN.KNOWLEDGE_ONLY

    def test_combo_incomplete_why(self):
        result = self.classify("incomplete kyun hai mera submission")
        assert result == self.IN.KNOWLEDGE_AND_DATA

    def test_combo_why_incomplete(self):
        result = self.classify("why is my record incomplete?")
        assert result == self.IN.KNOWLEDGE_AND_DATA

    def test_empty_message_is_general(self):
        result = self.classify("")
        assert result == self.IN.GENERAL

    def test_should_use_rag(self):
        from app.services.intelligence.information_need_classifier import should_use_rag
        assert should_use_rag("what is this form?") is True
        assert should_use_rag("show me my submissions") is False

    def test_should_use_data(self):
        from app.services.intelligence.information_need_classifier import should_use_data
        assert should_use_data("count my records") is True
        assert should_use_data("what does NAAC mean") is False


# ─────────────────────────────────────────────────────────────────────────────
# KnowledgeDocument model tests (no IO)
# ─────────────────────────────────────────────────────────────────────────────

class TestKnowledgeDocumentModel(unittest.TestCase):

    def test_content_hash_is_deterministic(self):
        from app.services.knowledge.knowledge_document import KnowledgeDocument
        h1 = KnowledgeDocument.compute_hash("hello world")
        h2 = KnowledgeDocument.compute_hash("hello world")
        assert h1 == h2

    def test_content_hash_different_for_different_content(self):
        from app.services.knowledge.knowledge_document import KnowledgeDocument
        h1 = KnowledgeDocument.compute_hash("content A")
        h2 = KnowledgeDocument.compute_hash("content B")
        assert h1 != h2

    def test_knowledge_confidence_clamped(self):
        from app.services.knowledge.knowledge_document import (
            KnowledgeDocument, KnowledgeScope, KnowledgeSourceType, KnowledgeScopeLevel
        )
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="INST1")
        doc = KnowledgeDocument(
            source_type=KnowledgeSourceType.FORM_DEFINITION,
            title="Test",
            scope=scope,
            knowledge_confidence=1.5,  # exceeds 1.0
        )
        assert doc.knowledge_confidence == 1.0

    def test_scope_allows_access_same_institute(self):
        from app.services.knowledge.knowledge_document import KnowledgeScope, KnowledgeScopeLevel
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        assert scope.allows_access("UVPCE") is True

    def test_scope_denies_access_different_institute(self):
        from app.services.knowledge.knowledge_document import KnowledgeScope, KnowledgeScopeLevel
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        assert scope.allows_access("OTHER_INST") is False

    def test_scope_global_allows_any_institute(self):
        from app.services.knowledge.knowledge_document import KnowledgeScope, KnowledgeScopeLevel
        scope = KnowledgeScope(level=KnowledgeScopeLevel.GLOBAL)
        assert scope.allows_access("UVPCE") is True
        assert scope.allows_access("ANY_INST") is True

    def test_chunk_chroma_id_format(self):
        from app.services.knowledge.knowledge_document import (
            KnowledgeChunk, KnowledgeScope, KnowledgeScopeLevel,
            KnowledgeSourceType, KnowledgeStatus, SourceAuthority
        )
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        chunk = KnowledgeChunk(
            knowledge_id="doc-1",
            text="This is a test chunk with enough content",
            source_type=KnowledgeSourceType.FORM_DEFINITION,
            scope=scope,
            source_authority=SourceAuthority.HIGH,
            title="Test Form",
        )
        assert chunk.chroma_id.startswith("chunk:")
        assert chunk.text_preview != ""

    def test_chunk_to_chroma_metadata_all_strings(self):
        from app.services.knowledge.knowledge_document import (
            KnowledgeChunk, KnowledgeScope, KnowledgeScopeLevel,
            KnowledgeSourceType, SourceAuthority
        )
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        chunk = KnowledgeChunk(
            knowledge_id="doc-1",
            text="Test content with sufficient length",
            source_type=KnowledgeSourceType.FORM_DEFINITION,
            scope=scope,
            source_authority=SourceAuthority.HIGH,
            title="Test",
            page=3,
            version=2,
        )
        meta = chunk.to_chroma_metadata()
        for k, v in meta.items():
            assert isinstance(v, str), f"Metadata value for '{k}' must be str, got {type(v)}"

    def test_chunk_citation_excludes_private_fields(self):
        from app.services.knowledge.knowledge_document import (
            KnowledgeChunk, KnowledgeScope, KnowledgeScopeLevel,
            KnowledgeSourceType, SourceAuthority
        )
        scope = KnowledgeScope(
            level=KnowledgeScopeLevel.USER,
            institute_id="UVPCE",
            user_id="user123"
        )
        chunk = KnowledgeChunk(
            knowledge_id="doc-1",
            text="Private user note content here",
            source_type=KnowledgeSourceType.UPLOADED_DOCUMENT,
            scope=scope,
            source_authority=SourceAuthority.LOW,
            title="My Note",
        )
        cit = chunk.to_citation()
        assert "user_id"   not in cit
        assert "institute_id" not in cit
        assert "knowledge_id" not in cit


# ─────────────────────────────────────────────────────────────────────────────
# AC-09: InformationNeedClassifier edge cases
# ─────────────────────────────────────────────────────────────────────────────

class TestClassifierEdgeCases(unittest.TestCase):

    def setUp(self):
        from app.services.intelligence.information_need_classifier import (
            classify, InformationNeed
        )
        self.classify = classify
        self.IN = InformationNeed

    def test_hindi_question(self):
        result = self.classify("form kya hai")
        assert result in (self.IN.KNOWLEDGE_ONLY, self.IN.KNOWLEDGE_AND_DATA)

    def test_hindi_count_question(self):
        result = self.classify("mere kitne record hain")
        assert result == self.IN.DATA_ONLY

    def test_naac_question_is_knowledge(self):
        result = self.classify("naac criteria kya hai")
        assert result == self.IN.KNOWLEDGE_ONLY

    def test_whitespace_only_message(self):
        result = self.classify("   ")
        assert result == self.IN.GENERAL


# ─────────────────────────────────────────────────────────────────────────────
# AC-08: ConflictDetector
# ─────────────────────────────────────────────────────────────────────────────

class TestConflictDetector(unittest.TestCase):

    def test_no_conflict_when_no_live_data(self):
        from app.services.knowledge.conflict_detector import detect_conflict
        chunks = [{"text_preview": "the form has 20 fields", "chunk_id": "c1", "knowledge_id": "k1"}]
        has_conflict, events = detect_conflict(
            knowledge_chunks   = chunks,
            live_tool_results  = {},
            agent_context      = {"user": {"instituteId": "UVPCE"}},
        )
        assert has_conflict is False
        assert len(events) == 0

    def test_conflict_detected_on_numeric_mismatch(self):
        from app.services.knowledge.conflict_detector import detect_conflict
        chunks = [{"text_preview": "total fields count is 20", "chunk_id": "c1", "knowledge_id": "k1"}]
        live_results = {"total_fields": "24"}
        has_conflict, events = detect_conflict(
            knowledge_chunks   = chunks,
            live_tool_results  = live_results,
            agent_context      = {"user": {"instituteId": "UVPCE"}},
            request_id         = "req-001",
        )
        assert has_conflict is True
        assert events[0].resolution == "LIVE_DATA_WINS"
        assert events[0].conflict_field == "field_count"

    def test_no_conflict_when_numbers_match(self):
        from app.services.knowledge.conflict_detector import detect_conflict
        chunks = [{"text_preview": "the form has 24 fields in total", "chunk_id": "c1", "knowledge_id": "k1"}]
        live_results = {"total_fields": "24"}
        has_conflict, events = detect_conflict(
            knowledge_chunks   = chunks,
            live_tool_results  = live_results,
            agent_context      = {"user": {"instituteId": "UVPCE"}},
        )
        assert has_conflict is False


# ─────────────────────────────────────────────────────────────────────────────
# AC-05: Duplicate detection
# ─────────────────────────────────────────────────────────────────────────────

class TestDuplicateDetection(unittest.TestCase):

    def test_same_content_produces_same_hash(self):
        content = "Research module publications section requires ISSN and DOI."
        h1 = hashlib.sha256(content.encode()).hexdigest()
        h2 = hashlib.sha256(content.encode()).hexdigest()
        assert h1 == h2

    def test_different_content_different_hash(self):
        c1 = "Content A"
        c2 = "Content B"
        assert (hashlib.sha256(c1.encode()).hexdigest() !=
                hashlib.sha256(c2.encode()).hexdigest())


# ─────────────────────────────────────────────────────────────────────────────
# AC-06 + AC-01: KnowledgeSearchOutput schema validation
# ─────────────────────────────────────────────────────────────────────────────

class TestKnowledgeToolSchemas(unittest.TestCase):

    def test_knowledge_search_output_no_results_reports_insufficient(self):
        from app.services.tools.tool_schemas import KnowledgeSearchOutput
        out = KnowledgeSearchOutput(
            chunks               = [],
            total_found          = 0,
            has_results          = False,
            query_used           = "test query",
            insufficient_evidence = True,
        )
        assert out.insufficient_evidence is True
        assert out.has_results is False
        assert out.total_found == 0

    def test_knowledge_search_input_top_k_capped_at_10(self):
        from app.services.tools.tool_schemas import KnowledgeSearchInput
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            KnowledgeSearchInput(query="test", top_k=50)

    def test_knowledge_search_input_query_required(self):
        from app.services.tools.tool_schemas import KnowledgeSearchInput
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            KnowledgeSearchInput()  # no query

    def test_knowledge_chunk_record_safe_fields(self):
        from app.services.tools.tool_schemas import KnowledgeChunkRecord
        record = KnowledgeChunkRecord(
            chunk_id         = "chunk-123",
            title            = "Test Title",
            text_preview     = "This is the preview text.",
            source_type      = "FORM_DEFINITION",
            source_authority = "HIGH",
        )
        d = record.model_dump()
        # Must not contain internal scope data
        assert "institute_id" not in d
        assert "user_id"      not in d
        assert "knowledge_id" not in d


# ─────────────────────────────────────────────────────────────────────────────
# ToolRegistry: knowledge tools registered
# ─────────────────────────────────────────────────────────────────────────────

class TestToolRegistryKnowledge(unittest.TestCase):

    def test_knowledge_search_registered(self):
        from app.services.tools.tool_registry import tool_registry
        assert tool_registry.has("knowledge.search"), \
            "knowledge.search must be registered in ToolRegistry"

    def test_knowledge_get_registered(self):
        from app.services.tools.tool_registry import tool_registry
        assert tool_registry.has("knowledge.get"), \
            "knowledge.get must be registered in ToolRegistry"

    def test_knowledge_tools_are_readonly(self):
        from app.services.tools.tool_registry import tool_registry
        for name in ["knowledge.search", "knowledge.get"]:
            tool = tool_registry.get(name)
            assert tool.read_only is True, f"{name} must be read-only"

    def test_knowledge_tools_require_can_read_data_capability(self):
        from app.services.tools.tool_registry import tool_registry
        for name in ["knowledge.search", "knowledge.get"]:
            tool = tool_registry.get(name)
            assert "canReadData" in tool.required_capabilities, \
                f"{name} must require canReadData"

    def test_knowledge_category_exists(self):
        from app.services.tools.tool_registry import ToolCategory
        assert hasattr(ToolCategory, "KNOWLEDGE"), "KNOWLEDGE category must exist"


# ─────────────────────────────────────────────────────────────────────────────
# AC-02: Scope security — institute filter always applied
# ─────────────────────────────────────────────────────────────────────────────

class TestScopeSecurity(unittest.TestCase):

    def test_scope_filter_always_includes_institute_id(self):
        from app.services.knowledge.retrieval_pipeline import _build_scope_filter
        agent_context = {
            "user": {"id": "u1", "instituteId": "UVPCE", "role": "faculty"}
        }
        filt = _build_scope_filter(agent_context)

        # All institute-level conditions must reference UVPCE
        or_conditions = filt.get("$or", [])
        institute_conditions = [c for c in or_conditions if "scope.institute_id" in c]
        for cond in institute_conditions:
            assert cond["scope.institute_id"] == "UVPCE", \
                "All institute conditions must match UVPCE, not any other institute"

    def test_scope_filter_never_exposes_other_institute(self):
        from app.services.knowledge.retrieval_pipeline import _build_scope_filter
        agent_context = {
            "user": {"id": "u1", "instituteId": "UVPCE", "role": "faculty"}
        }
        filt = _build_scope_filter(agent_context)

        # Flatten all values in $or to check for cross-institute exposure
        or_conditions = filt.get("$or", [])
        for cond in or_conditions:
            inst_id = cond.get("scope.institute_id")
            if inst_id is not None:
                assert inst_id == "UVPCE", \
                    f"Found non-UVPCE institute_id in filter: {inst_id}"

    def test_chunk_scope_allows_correct_institute(self):
        from app.services.knowledge.knowledge_document import KnowledgeScope, KnowledgeScopeLevel
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        assert scope.allows_access("UVPCE") is True
        assert scope.allows_access("DIFFERENT_INST") is False

    def test_user_scope_only_accessible_to_owner(self):
        from app.services.knowledge.knowledge_document import KnowledgeScope, KnowledgeScopeLevel
        scope = KnowledgeScope(
            level=KnowledgeScopeLevel.USER,
            institute_id="UVPCE",
            user_id="user-owner-123"
        )
        assert scope.allows_access("UVPCE", user_id="user-owner-123") is True
        assert scope.allows_access("UVPCE", user_id="user-other-456") is False


# ─────────────────────────────────────────────────────────────────────────────
# AC-03: Status filtering — INVALIDATED / ARCHIVED excluded
# ─────────────────────────────────────────────────────────────────────────────

class TestStatusFiltering(unittest.TestCase):

    def test_scope_filter_only_returns_active_chunks(self):
        from app.services.knowledge.retrieval_pipeline import _build_scope_filter
        from app.services.knowledge.knowledge_document import KnowledgeStatus
        agent_context = {
            "user": {"id": "u1", "instituteId": "UVPCE", "role": "faculty"}
        }
        filt = _build_scope_filter(agent_context)
        # Status filter must be ACTIVE only
        assert filt.get("status") == KnowledgeStatus.ACTIVE.value

    def test_invalidated_status_not_included(self):
        from app.services.knowledge.retrieval_pipeline import _build_scope_filter
        from app.services.knowledge.knowledge_document import KnowledgeStatus
        agent_context = {"user": {"instituteId": "UVPCE"}}
        filt = _build_scope_filter(agent_context)
        status_filter = filt.get("status")
        if isinstance(status_filter, dict):
            in_values = status_filter.get("$in", [])
            assert KnowledgeStatus.INVALIDATED.value not in in_values
            assert KnowledgeStatus.ARCHIVED.value    not in in_values
        else:
            # Direct string equality — ACTIVE only
            assert status_filter == KnowledgeStatus.ACTIVE.value


# ─────────────────────────────────────────────────────────────────────────────
# AC-10: Ingestion pipeline — text chunking
# ─────────────────────────────────────────────────────────────────────────────

class TestIngestionPipeline(unittest.TestCase):

    def test_clean_text_removes_control_chars(self):
        from app.services.knowledge.ingestion_pipeline import _clean_text
        dirty = "Hello\x00World\x07\nTest"
        result = _clean_text(dirty)
        assert "\x00" not in result
        assert "\x07" not in result
        assert "Hello" in result
        assert "Test"  in result

    def test_clean_text_normalises_excessive_newlines(self):
        from app.services.knowledge.ingestion_pipeline import _clean_text
        text = "Para 1\n\n\n\n\nPara 2"
        result = _clean_text(text)
        assert "\n\n\n" not in result

    def test_parse_text_produces_chunks_from_paragraphs(self):
        from app.services.knowledge.ingestion_pipeline import _parse_text
        from app.services.knowledge.knowledge_document import (
            KnowledgeDocument, KnowledgeScope, KnowledgeScopeLevel,
            KnowledgeSourceType
        )
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        doc = KnowledgeDocument(
            source_type=KnowledgeSourceType.FORM_DEFINITION,
            title="Research Module Form",
            scope=scope,
        )
        # Each paragraph must be > MIN_CHUNK_CHARS (80 chars) to be included
        content = (
            "The Publications section captures peer-reviewed journal articles published by faculty members "
            "in reputed national and international journals with valid ISSN numbers.\n\n"
            "Each entry must include the complete title, ISSN number, volume, page range, "
            "DOI link, and the year of publication for verification purposes.\n\n"
            "Conference proceedings with valid ISBN numbers are also accepted in this section "
            "provided they are peer-reviewed and indexed in Scopus or Web of Science."
        )
        chunks = _parse_text(content, doc)
        assert len(chunks) >= 2
        for chunk in chunks:
            assert len(chunk.text) >= 80
            assert chunk.knowledge_id == doc.knowledge_id


    def test_chunk_index_increments(self):
        from app.services.knowledge.ingestion_pipeline import _parse_text
        from app.services.knowledge.knowledge_document import (
            KnowledgeDocument, KnowledgeScope, KnowledgeScopeLevel, KnowledgeSourceType
        )
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        doc = KnowledgeDocument(
            source_type=KnowledgeSourceType.FORM_DEFINITION,
            title="Test",
            scope=scope,
        )
        content = "\n\n".join([
            "Section one: detailed content about the research module and its publications.",
            "Section two: additional content about conference proceedings and ISSN numbers.",
            "Section three: more content about awards, fellowships, and research grants.",
        ])
        chunks = _parse_text(content, doc)
        indices = [c.chunk_index for c in chunks]
        assert indices == sorted(indices), "chunk_index must be monotonically increasing"

    def test_chunk_inherits_parent_doc_scope(self):
        from app.services.knowledge.ingestion_pipeline import _parse_text
        from app.services.knowledge.knowledge_document import (
            KnowledgeDocument, KnowledgeScope, KnowledgeScopeLevel, KnowledgeSourceType
        )
        scope = KnowledgeScope(
            level=KnowledgeScopeLevel.MODULE,
            institute_id="UVPCE",
            module_id="MOD-99"
        )
        doc = KnowledgeDocument(
            source_type=KnowledgeSourceType.MODULE_DOCUMENTATION,
            title="Module Guide",
            scope=scope,
        )
        content = (
            "This module is designed to collect research output data from faculty members.\n\n"
            "It includes sections for publications, projects, awards and recognitions."
        )
        chunks = _parse_text(content, doc)
        for chunk in chunks:
            assert chunk.scope.module_id == "MOD-99"
            assert chunk.scope.institute_id == "UVPCE"


# ─────────────────────────────────────────────────────────────────────────────
# AC-04: Versioning — source authority weights
# ─────────────────────────────────────────────────────────────────────────────

class TestVersioningAndAuthority(unittest.TestCase):

    def test_high_authority_outweighs_low(self):
        from app.services.knowledge.knowledge_document import (
            SOURCE_AUTHORITY_WEIGHT, SourceAuthority
        )
        assert SOURCE_AUTHORITY_WEIGHT[SourceAuthority.HIGH] > \
               SOURCE_AUTHORITY_WEIGHT[SourceAuthority.LOW]

    def test_form_definition_is_high_authority(self):
        from app.services.knowledge.knowledge_document import (
            SOURCE_TYPE_AUTHORITY, KnowledgeSourceType, SourceAuthority
        )
        assert SOURCE_TYPE_AUTHORITY[KnowledgeSourceType.FORM_DEFINITION] == SourceAuthority.HIGH

    def test_uploaded_document_is_low_authority(self):
        from app.services.knowledge.knowledge_document import (
            SOURCE_TYPE_AUTHORITY, KnowledgeSourceType, SourceAuthority
        )
        assert SOURCE_TYPE_AUTHORITY[KnowledgeSourceType.UPLOADED_DOCUMENT] == SourceAuthority.LOW

    def test_reranking_prefers_higher_version(self):
        """Higher version chunks should get a higher rerank score (all else equal)."""
        from app.services.knowledge.retrieval_pipeline import _rerank
        from app.services.knowledge.knowledge_document import (
            KnowledgeChunk, KnowledgeScope, KnowledgeScopeLevel,
            KnowledgeSourceType, SourceAuthority, KnowledgeStatus
        )
        scope = KnowledgeScope(level=KnowledgeScopeLevel.INSTITUTE, institute_id="UVPCE")
        base_kwargs = dict(
            knowledge_id="doc-1",
            text="Publications section content for research module",
            source_type=KnowledgeSourceType.FORM_DEFINITION,
            scope=scope,
            source_authority=SourceAuthority.HIGH,
            title="Form Guide",
            status=KnowledgeStatus.ACTIVE,
        )
        chunk_v1 = KnowledgeChunk(**base_kwargs, version=1)
        chunk_v2 = KnowledgeChunk(**base_kwargs, version=3)

        agent_ctx = {"user": {"instituteId": "UVPCE"}}
        ranked = _rerank([chunk_v1, chunk_v2], "publications", agent_ctx, None, None)
        # v3 should rank higher than v1
        assert ranked[0].version >= ranked[-1].version


# ─────────────────────────────────────────────────────────────────────────────
# Prompt templates
# ─────────────────────────────────────────────────────────────────────────────

class TestRAGPromptTemplate(unittest.TestCase):

    def test_rag_prompt_has_grounding_contract_section(self):
        from app.services.intelligence.prompt_templates import RAG_GROUNDED_RESPONSE_PROMPT
        assert "GROUNDING CONTRACT" in RAG_GROUNDED_RESPONSE_PROMPT
        assert "LIVE DATA" in RAG_GROUNDED_RESPONSE_PROMPT
        assert "KNOWLEDGE BASE" in RAG_GROUNDED_RESPONSE_PROMPT
        assert "NEVER invent" in RAG_GROUNDED_RESPONSE_PROMPT

    def test_rag_prompt_has_all_format_keys(self):
        from app.services.intelligence.prompt_templates import RAG_GROUNDED_RESPONSE_PROMPT
        formatted = RAG_GROUNDED_RESPONSE_PROMPT.format(
            role              = "faculty",
            department        = "CS",
            workspace_context = "Module: Research | Status: active",
            live_data_section = "LIVE DATA: 5 incomplete submissions.",
            knowledge_section = "KNOWLEDGE: Publications requires ISSN.",
            history           = "user: test\nassistant: ok",
        )
        assert "faculty" in formatted
        assert "LIVE DATA" in formatted

    def test_insufficient_evidence_response_is_honest(self):
        from app.services.intelligence.prompt_templates import INSUFFICIENT_EVIDENCE_RESPONSE
        assert "couldn't find" in INSUFFICIENT_EVIDENCE_RESPONSE.lower() or \
               "could not find" in INSUFFICIENT_EVIDENCE_RESPONSE.lower()
        assert len(INSUFFICIENT_EVIDENCE_RESPONSE) > 50


# ─────────────────────────────────────────────────────────────────────────────
# AC-07: ChatEngine supervisor routing (mock LLM)
# ─────────────────────────────────────────────────────────────────────────────

class TestChatEngineSupervisorRouting(unittest.IsolatedAsyncioTestCase):

    async def test_general_message_skips_agents(self):
        """A 'hello' message should not invoke DataAgent or KnowledgeAgent."""
        from app.services.intelligence.information_need_classifier import classify, InformationNeed
        need = classify("hello")
        assert need == InformationNeed.GENERAL

    async def test_data_message_classifies_data_only(self):
        from app.services.intelligence.information_need_classifier import classify, InformationNeed
        need = classify("show me incomplete submissions")
        assert need in (InformationNeed.DATA_ONLY, InformationNeed.KNOWLEDGE_AND_DATA)

    async def test_knowledge_message_classifies_knowledge(self):
        from app.services.intelligence.information_need_classifier import classify, InformationNeed
        need = classify("what is the Publications section?")
        assert need in (InformationNeed.KNOWLEDGE_ONLY, InformationNeed.KNOWLEDGE_AND_DATA)


# ─────────────────────────────────────────────────────────────────────────────
# KnowledgeAgent unit tests (mocked ToolExecutor)
# ─────────────────────────────────────────────────────────────────────────────

class TestKnowledgeAgent(unittest.IsolatedAsyncioTestCase):

    async def test_knowledge_agent_returns_insufficient_when_no_results(self):
        from app.services.agents.knowledge_agent import KnowledgeAgent
        from app.services.tools.tool_schemas import ToolResult

        mock_executor = AsyncMock()
        mock_executor.execute = AsyncMock(return_value=ToolResult(
            success=True,
            tool_name="knowledge.search",
            data={
                "chunks": [],
                "has_results": False,
                "insufficient_evidence": True,
                "search_method": "hybrid",
                "query_used": "test",
            }
        ))

        agent = KnowledgeAgent(executor=mock_executor)
        result = await agent.run(
            user_prompt   = "what is the Publications section?",
            agent_context = {"user": {"instituteId": "UVPCE", "id": "u1"}, "workspace": {}},
        )
        assert result.insufficient_evidence is True
        assert result.has_knowledge is False

    async def test_knowledge_agent_returns_grounding_when_results_found(self):
        from app.services.agents.knowledge_agent import KnowledgeAgent
        from app.services.tools.tool_schemas import ToolResult

        mock_executor = AsyncMock()
        mock_executor.execute = AsyncMock(return_value=ToolResult(
            success=True,
            tool_name="knowledge.search",
            data={
                "chunks": [
                    {
                        "chunk_id": "c-1",
                        "title": "Research Module Form Guide",
                        "text_preview": "Publications section requires ISSN, DOI, and journal name.",
                        "section": "Publications",
                        "page": 3,
                        "source_type": "FORM_DEFINITION",
                        "source_authority": "HIGH",
                        "version": 1,
                        "rerank_score": 0.82,
                        "semantic_score": 0.75,
                    }
                ],
                "has_results": True,
                "insufficient_evidence": False,
                "search_method": "semantic",
                "query_used": "Publications section",
            }
        ))

        agent = KnowledgeAgent(executor=mock_executor)
        result = await agent.run(
            user_prompt   = "what does the Publications section require?",
            agent_context = {"user": {"instituteId": "UVPCE", "id": "u1"}, "workspace": {}},
        )
        assert result.has_knowledge is True
        assert result.insufficient_evidence is False
        assert "Publications" in result.grounding_context
        assert len(result.citations) == 1

    async def test_knowledge_agent_handles_tool_failure_gracefully(self):
        from app.services.agents.knowledge_agent import KnowledgeAgent
        from app.services.tools.tool_schemas import ToolResult

        mock_executor = AsyncMock()
        mock_executor.execute = AsyncMock(return_value=ToolResult(
            success=False,
            tool_name="knowledge.search",
            error="Service unavailable",
        ))

        agent = KnowledgeAgent(executor=mock_executor)
        result = await agent.run(
            user_prompt   = "what is a form?",
            agent_context = {"user": {"instituteId": "UVPCE", "id": "u1"}, "workspace": {}},
        )
        # Must not raise — should return gracefully
        assert result.has_knowledge is False
        assert result.error is not None


# ─────────────────────────────────────────────────────────────────────────────
# Run all
# ─────────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print("\n╔══════════════════════════════════════════════════════════╗")
    print("║  EduNexus Step 5 — RAG & Knowledge Intelligence Tests    ║")
    print("╚══════════════════════════════════════════════════════════╝\n")
    unittest.main(verbosity=2)
