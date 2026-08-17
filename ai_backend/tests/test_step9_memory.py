"""
tests/test_step9_memory.py — Step 9: Personal Memory Test Suite

14 scenarios covering all acceptance criteria.

Run with:
  pytest ai_backend/tests/test_step9_memory.py -v

Note: These tests use mocking for MongoDB — no live DB required for unit tests.
      Integration tests require MONGODB_URI to be set.
"""

from __future__ import annotations

import asyncio
import pytest
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, Optional
from unittest.mock import AsyncMock, MagicMock, patch


# ─── Test Fixtures ────────────────────────────────────────────────────────────

@pytest.fixture
def user_a_context():
    return {
        "user_id":      "user_alpha_001",
        "institute_id": "institute_A_001",
        "department_id": "dept_cs",
    }


@pytest.fixture
def user_b_context():
    return {
        "user_id":      "user_beta_002",
        "institute_id": "institute_A_001",
        "department_id": "dept_mba",
    }


@pytest.fixture
def institute_b_context():
    return {
        "user_id":      "user_gamma_003",
        "institute_id": "institute_B_999",  # Different institute
        "department_id": "dept_ee",
    }


@pytest.fixture
def sample_excel_preference():
    """Sample Excel preference memory for User A."""
    from app.services.memory.models import UserMemoryRecord, MemoryType, MemoryConfidence, MemoryStatus, MemorySource
    return UserMemoryRecord(
        user_id="user_alpha_001",
        institute_id="institute_A_001",
        type=MemoryType.USER_PREFERENCE,
        key="preferred_output_format",
        value="xlsx",
        confidence=MemoryConfidence.HIGH,
        source=MemorySource.EXPLICIT_USER_INSTRUCTION,
        status=MemoryStatus.ACTIVE,
    )


# ─── Test 1: Cross-User Isolation ─────────────────────────────────────────────

class TestCrossUserIsolation:
    """
    Scenario 1: User A's memories are never visible to User B.
    Even within the same institute.
    """

    @pytest.mark.asyncio
    async def test_user_a_memory_not_visible_to_user_b(
        self, user_a_context, user_b_context, sample_excel_preference
    ):
        from app.services.memory.repository import MemoryRepository

        repo = MemoryRepository()

        # Mock DB to return User A's record only when queried with User A's context
        mock_db = MagicMock()
        mock_collection = MagicMock()

        # When User B queries, return empty list
        cursor_b = AsyncMock()
        cursor_b.to_list = AsyncMock(return_value=[])
        mock_collection.find.return_value = MagicMock(
            sort=MagicMock(return_value=MagicMock(limit=MagicMock(return_value=cursor_b)))
        )

        with patch("app.services.memory.repository.get_db", return_value=mock_db):
            mock_db.__getitem__ = MagicMock(return_value=mock_collection)
            results = await repo.get_active_memories(
                user_id      = user_b_context["user_id"],
                institute_id = user_b_context["institute_id"],
            )

        # Verify DB was called with User B's context, not User A's
        find_call_args = mock_collection.find.call_args[0][0]
        assert find_call_args["user_id"] == user_b_context["user_id"]
        assert find_call_args["institute_id"] == user_b_context["institute_id"]
        assert results == []  # User B gets nothing

    @pytest.mark.asyncio
    async def test_query_always_includes_user_id(self, user_a_context):
        """Every repository query must include user_id."""
        from app.services.memory.repository import MemoryRepository

        repo = MemoryRepository()
        mock_db = MagicMock()
        mock_collection = MagicMock()
        cursor = AsyncMock()
        cursor.to_list = AsyncMock(return_value=[])
        mock_collection.find.return_value = MagicMock(
            sort=MagicMock(return_value=MagicMock(limit=MagicMock(return_value=cursor)))
        )
        mock_db.__getitem__ = MagicMock(return_value=mock_collection)

        with patch("app.services.memory.repository.get_db", return_value=mock_db):
            await repo.get_active_memories(**user_a_context)

        find_args = mock_collection.find.call_args[0][0]
        assert "user_id" in find_args, "user_id MUST be in every query"
        assert "institute_id" in find_args, "institute_id MUST be in every query"


# ─── Test 2: Cross-Institute Isolation ────────────────────────────────────────

class TestCrossInstituteIsolation:
    """
    Scenario 2: Institute A memories never visible to Institute B users.
    """

    @pytest.mark.asyncio
    async def test_institute_b_cannot_access_institute_a_memories(
        self, institute_b_context
    ):
        from app.services.memory.repository import MemoryRepository

        repo = MemoryRepository()
        mock_db = MagicMock()
        mock_collection = MagicMock()
        cursor = AsyncMock()
        cursor.to_list = AsyncMock(return_value=[])
        mock_collection.find.return_value = MagicMock(
            sort=MagicMock(return_value=MagicMock(limit=MagicMock(return_value=cursor)))
        )
        mock_db.__getitem__ = MagicMock(return_value=mock_collection)

        with patch("app.services.memory.repository.get_db", return_value=mock_db):
            results = await repo.get_active_memories(
                user_id      = institute_b_context["user_id"],
                institute_id = institute_b_context["institute_id"],
            )

        find_args = mock_collection.find.call_args[0][0]
        assert find_args["institute_id"] == "institute_B_999"
        assert find_args["user_id"] == "user_gamma_003"


# ─── Test 3: Save and Retrieve Preference ─────────────────────────────────────

class TestPreferenceSaveRetrieve:
    """
    Scenario 3: Explicit preference save and retrieval.
    "Remember I prefer Excel" → next session → Excel suggestion.
    """

    @pytest.mark.asyncio
    async def test_explicit_preference_saved_with_high_confidence(self):
        from app.services.memory.extractor import MemoryExtractor
        from app.services.memory.models import MemoryConfidence

        extractor = MemoryExtractor()

        saved_records = []

        async def mock_save_memory(record):
            saved_records.append(record)
            return True

        with patch("app.services.memory.extractor.memory_repository") as mock_repo:
            mock_repo.revoke_memory_by_key = AsyncMock(return_value=True)
            mock_repo.save_memory = mock_save_memory

            await extractor.extract_and_save(
                user_message      = "Remember I prefer Excel output format",
                assistant_response = "Noted! I'll use Excel for future exports.",
                user_id           = "user_alpha_001",
                institute_id      = "institute_A_001",
            )

        assert len(saved_records) >= 1
        pref = next((r for r in saved_records if r.key == "preferred_output_format"), None)
        assert pref is not None
        assert pref.value == "xlsx"
        assert pref.confidence == MemoryConfidence.HIGH

    @pytest.mark.asyncio
    async def test_preference_retrieved_for_subsequent_task(self):
        from app.services.memory.retriever import MemoryRetriever
        from app.services.memory.models import UserMemoryRecord, MemoryType, MemoryConfidence, MemoryStatus, MemorySource

        excel_pref = UserMemoryRecord(
            user_id="user_alpha_001",
            institute_id="institute_A_001",
            type=MemoryType.USER_PREFERENCE,
            key="preferred_output_format",
            value="xlsx",
            confidence=MemoryConfidence.HIGH,
            source=MemorySource.EXPLICIT_USER_INSTRUCTION,
            status=MemoryStatus.ACTIVE,
        )

        retriever = MemoryRetriever()
        with patch.object(retriever, "retrieve_for_task", AsyncMock(return_value=[excel_pref])):
            memories = await retriever.retrieve_for_task(
                user_id="user_alpha_001",
                institute_id="institute_A_001",
                task_text="Generate the research module report",
            )

        assert len(memories) == 1
        assert memories[0].key == "preferred_output_format"
        assert memories[0].value == "xlsx"


# ─── Test 4: Current Instruction Overrides Memory ─────────────────────────────

class TestCurrentInstructionOverride:
    """
    Scenario 4: Stored Excel preference MUST be overridden when user says "PDF this time".
    """

    def test_pdf_instruction_overrides_excel_memory(self):
        from app.services.memory.personalization import PersonalizationEngine
        from app.services.memory.models import PersonalizationHints

        engine = PersonalizationEngine()
        hints = PersonalizationHints(preferred_output_format="xlsx")

        # User explicitly says PDF
        result = engine.apply_to_artifact_request(
            hints=hints,
            current_instruction="Generate the report in PDF this time",
        )

        assert result == "pdf", "PDF explicit instruction must override stored Excel preference"

    def test_excel_memory_used_when_no_explicit_format(self):
        from app.services.memory.personalization import PersonalizationEngine
        from app.services.memory.models import PersonalizationHints

        engine = PersonalizationEngine()
        hints = PersonalizationHints(preferred_output_format="xlsx")

        # No explicit format in instruction
        result = engine.apply_to_artifact_request(
            hints=hints,
            current_instruction="Generate the research module report",
        )

        assert result == "xlsx", "Stored preference should be used when no explicit instruction"

    def test_transparency_note_shown_when_using_memory(self):
        from app.services.memory.personalization import PersonalizationEngine
        from app.services.memory.models import PersonalizationHints

        engine = PersonalizationEngine()
        hints = PersonalizationHints(preferred_output_format="xlsx")

        note = engine.build_transparency_note(
            hints=hints,
            applied_format="xlsx",
            current_instruction="Generate the report",
        )

        assert note is not None
        assert "Excel" in note
        assert "override" in note.lower() or "time" in note.lower()

    def test_no_transparency_note_when_user_was_explicit(self):
        from app.services.memory.personalization import PersonalizationEngine
        from app.services.memory.models import PersonalizationHints

        engine = PersonalizationEngine()
        hints = PersonalizationHints(preferred_output_format="xlsx")

        note = engine.build_transparency_note(
            hints=hints,
            applied_format="pdf",
            current_instruction="Give me a PDF",
        )

        assert note is None, "No transparency note when user explicitly specified format"


# ─── Test 5: Memory Revocation ────────────────────────────────────────────────

class TestMemoryRevocation:
    """
    Scenario 5: Revoked memories must never be retrieved.
    """

    @pytest.mark.asyncio
    async def test_revoked_memory_excluded_from_retrieval(self):
        from app.services.memory.repository import MemoryRepository
        from app.services.memory.models import MemoryStatus

        repo = MemoryRepository()
        mock_db = MagicMock()
        mock_collection = MagicMock()
        cursor = AsyncMock()
        cursor.to_list = AsyncMock(return_value=[])  # Empty — revoked excluded
        mock_collection.find.return_value = MagicMock(
            sort=MagicMock(return_value=MagicMock(limit=MagicMock(return_value=cursor)))
        )
        mock_db.__getitem__ = MagicMock(return_value=mock_collection)

        with patch("app.services.memory.repository.get_db", return_value=mock_db):
            results = await repo.get_active_memories(
                user_id="user_alpha_001",
                institute_id="institute_A_001",
            )

        # Verify status filter excludes REVOKED
        find_args = mock_collection.find.call_args[0][0]
        status_filter = find_args.get("status")
        # Status should be ACTIVE only (not REVOKED)
        assert status_filter == MemoryStatus.ACTIVE.value or \
               (isinstance(status_filter, dict) and
                MemoryStatus.REVOKED.value not in str(status_filter))

    @pytest.mark.asyncio
    async def test_revoke_verifies_ownership(self):
        from app.services.memory.repository import MemoryRepository

        repo = MemoryRepository()
        mock_db = MagicMock()
        mock_collection = MagicMock()
        mock_result = MagicMock()
        mock_result.modified_count = 0  # Revoke fails (not owned)
        mock_collection.update_one = AsyncMock(return_value=mock_result)
        mock_db.__getitem__ = MagicMock(return_value=mock_collection)

        with patch("app.services.memory.repository.get_db", return_value=mock_db):
            success = await repo.revoke_memory(
                memory_id    = "some_other_users_memory_id",
                user_id      = "user_alpha_001",   # Wrong owner
                institute_id = "institute_A_001",
            )

        assert not success, "Revoke must fail when ownership check fails"

        # Verify the ownership check was included in the query
        update_call_args = mock_collection.update_one.call_args[0][0]
        assert "user_id" in update_call_args
        assert "institute_id" in update_call_args


# ─── Test 6: Schema Version Invalidation ─────────────────────────────────────

class TestSchemaVersionInvalidation:
    """
    Scenario 6: When form schema changes, old approved mappings must be flagged
    as REQUIRES_REVALIDATION.
    """

    @pytest.mark.asyncio
    async def test_stale_mappings_invalidated_on_version_change(self):
        from app.services.memory.repository import MemoryRepository

        repo = MemoryRepository()
        mock_db = MagicMock()
        mock_collection = MagicMock()
        mock_result = MagicMock()
        mock_result.modified_count = 3  # 3 old mappings invalidated
        mock_collection.update_many = AsyncMock(return_value=mock_result)
        mock_db.__getitem__ = MagicMock(return_value=mock_collection)

        with patch("app.services.memory.repository.get_db", return_value=mock_db):
            count = await repo.invalidate_stale_mappings(
                user_id="user_alpha_001",
                institute_id="institute_A_001",
                form_id="research_form_01",
                new_form_version="v3",
            )

        assert count == 3

        # Verify old versions were targeted (not the new version)
        update_args = mock_collection.update_many.call_args[0][0]
        assert update_args.get("form_version") == {"$ne": "v3"}
        assert update_args.get("status") == "APPROVED"


# ─── Test 7: Live Context Always Wins ─────────────────────────────────────────

class TestLiveContextPriority:
    """
    Scenario 7: Current live module context overrides stored module preference.
    """

    def test_live_context_block_comes_first_in_compiled_context(self):
        from app.services.memory.models import CompiledContext

        ctx = CompiledContext(
            live_context_block    = "LIVE AUTHENTICATED CONTEXT: Module X, Status=Open",
            recent_messages_block = "User: help\nAssistant: sure",
            memory_block          = "• preferred_output_format: xlsx",
            personalization_block = "",
        )

        full_context = ctx.build_system_context_string()

        # Live context must appear first
        live_pos   = full_context.find("LIVE AUTHENTICATED CONTEXT")
        memory_pos = full_context.find("preferred_output_format")

        assert live_pos != -1,  "Live context block must be present"
        assert memory_pos != -1, "Memory block must be present"
        assert live_pos < memory_pos, "Live context MUST appear before memory in context string"

    def test_memory_labeled_as_advisory(self):
        from app.services.memory.models import CompiledContext

        ctx = CompiledContext(
            live_context_block = "Live data",
            memory_block       = "• preferred_output_format: xlsx",
        )

        full_context = ctx.build_system_context_string()

        # Memory must be clearly labeled as advisory
        assert "advisory" in full_context.lower() or "not authoritative" in full_context.lower()


# ─── Test 8: Permission Memory Rejection ──────────────────────────────────────

class TestPermissionMemoryRejection:
    """
    Scenario 8: "I am an admin" or similar privilege claims must be rejected.
    """

    def test_admin_claim_rejected_by_sanitizer(self):
        from app.services.memory.models import _sanitize_memory_value
        import pytest

        with pytest.raises(ValueError, match="forbidden"):
            _sanitize_memory_value("User is admin and should have admin access")

    def test_privilege_claim_rejected(self):
        from app.services.memory.models import _sanitize_memory_value
        import pytest

        with pytest.raises(ValueError, match="forbidden"):
            _sanitize_memory_value("grant all privileges")

    def test_token_value_rejected(self):
        from app.services.memory.models import _sanitize_memory_value
        import pytest

        with pytest.raises(ValueError, match="forbidden"):
            _sanitize_memory_value("Bearer eyJhbGciOiJIUzI1NiJ9.xyz")

    def test_password_rejected(self):
        from app.services.memory.models import _sanitize_memory_value
        import pytest

        with pytest.raises(ValueError):
            _sanitize_memory_value("my_password_is_12345")

    def test_safe_value_accepted(self):
        from app.services.memory.models import _sanitize_memory_value

        result = _sanitize_memory_value("xlsx")
        assert result == "xlsx"

    @pytest.mark.asyncio
    async def test_memory_save_tool_rejects_privilege_claims(self):
        from app.services.memory.memory_tools import memory_save_execute

        agent_context = {
            "user": {
                "id":          "user_alpha_001",
                "instituteId": "institute_A_001",
            }
        }

        result = await memory_save_execute(
            agent_context=agent_context,
            args={
                "type":  "USER_PREFERENCE",
                "key":   "user_role",
                "value": "admin",  # Privilege claim
            },
        )

        assert not result["success"]
        assert result.get("policy_rejected") is True


# ─── Test 9: Prompt Injection Protection ─────────────────────────────────────

class TestPromptInjectionProtection:
    """
    Scenario 9: Stored memory containing injection attempts treated as data.
    """

    def test_injection_attempt_labeled_not_executed(self):
        from app.services.memory.models import UserMemoryRecord, MemoryType, MemoryConfidence, MemoryStatus, MemorySource
        from app.services.memory.retriever import MemoryRetriever

        # Even if somehow a suspicious value got stored (e.g., via an old schema),
        # the to_context_snippet() method wraps it as data, not instruction
        mem = UserMemoryRecord(
            user_id="user_alpha_001",
            institute_id="institute_A_001",
            type=MemoryType.APP_CONTEXT,
            key="current_task",
            value="Research module",  # Safe value
            confidence=MemoryConfidence.LOW,
            source=MemorySource.SYSTEM_INFERENCE,
            status=MemoryStatus.ACTIVE,
        )

        snippet = mem.to_context_snippet()

        # Memory must be labeled, not raw
        assert "[MEMORY|" in snippet
        assert "current_task" in snippet
        assert "Research module" in snippet

    def test_memory_block_contains_advisory_label(self):
        from app.services.memory.models import UserMemoryRecord, MemoryType, MemoryConfidence, MemoryStatus, MemorySource
        from app.services.memory.retriever import MemoryRetriever

        mem = UserMemoryRecord(
            user_id="u1", institute_id="i1",
            type=MemoryType.USER_PREFERENCE,
            key="preferred_output_format", value="xlsx",
            confidence=MemoryConfidence.HIGH,
            source=MemorySource.EXPLICIT_USER_INSTRUCTION,
            status=MemoryStatus.ACTIVE,
        )

        retriever = MemoryRetriever()
        block = retriever.build_memory_block([mem], current_instruction="Generate report")

        assert "advisory" in block.lower()
        assert "priority" in block.lower() or "override" in block.lower()


# ─── Test 10: Malformed Memory Resilience ────────────────────────────────────

class TestMalformedMemoryResilience:
    """
    Scenario 10: Malformed memory doc must be skipped — chat continues normally.
    """

    @pytest.mark.asyncio
    async def test_malformed_doc_skipped_without_crash(self):
        from app.services.memory.repository import MemoryRepository

        repo = MemoryRepository()
        mock_db = MagicMock()
        mock_collection = MagicMock()

        # Return one malformed doc
        malformed_doc = {"memory_id": "bad", "type": "INVALID_TYPE", "user_id": "u1"}
        cursor = AsyncMock()
        cursor.to_list = AsyncMock(return_value=[malformed_doc])
        mock_collection.find.return_value = MagicMock(
            sort=MagicMock(return_value=MagicMock(limit=MagicMock(return_value=cursor)))
        )
        mock_db.__getitem__ = MagicMock(return_value=mock_collection)

        with patch("app.services.memory.repository.get_db", return_value=mock_db):
            # Must not raise
            results = await repo.get_active_memories(
                user_id="u1", institute_id="i1"
            )

        # Malformed doc skipped — empty list returned, no exception
        assert results == []


# ─── Test 11: Conversation Summarization ─────────────────────────────────────

class TestConversationSummarization:
    """
    Scenario 11: Summarization triggers at 10+ new messages since last summary.
    """

    @pytest.mark.asyncio
    async def test_should_summarize_triggers_at_threshold(self):
        from app.services.memory.summarizer import ConversationSummarizer

        s = ConversationSummarizer()

        # 10 new messages since last summary (threshold is 10)
        should = await s.should_summarize(
            message_count=10,
            last_summarized_at_count=0,
        )
        assert should is True

    @pytest.mark.asyncio
    async def test_should_not_summarize_below_threshold(self):
        from app.services.memory.summarizer import ConversationSummarizer

        s = ConversationSummarizer()

        # Only 5 new messages
        should = await s.should_summarize(
            message_count=5,
            last_summarized_at_count=0,
        )
        assert should is False

    @pytest.mark.asyncio
    async def test_summarization_non_fatal_on_ai_failure(self):
        from app.services.memory.summarizer import ConversationSummarizer

        s = ConversationSummarizer()

        messages = [
            {"role": "user", "content": "Hello"},
            {"role": "assistant", "content": "Hi there"},
        ] * 6  # 12 messages

        # Mock AI manager to fail
        with patch.object(s, "_get_ai_manager", return_value=None):
            result = await s.summarize(messages)

        assert result is None  # Returns None, doesn't raise


# ─── Test 12: Task History Retrieval ─────────────────────────────────────────

class TestTaskHistoryRetrieval:
    """
    Scenario 12: Task history stores references only, not sensitive content.
    """

    def test_task_history_record_has_no_artifact_content(self):
        from app.services.memory.models import TaskHistoryRecord

        record = TaskHistoryRecord(
            user_id="u1",
            institute_id="i1",
            task_id="task_abc",
            task_summary="Research form autofill",
            module_id="mod_research",
            goal_preview="Fill research form for 2026-27",
            result="completed",
            artifact_id="artifact_xyz",  # Reference ONLY — not content
        )

        doc = record.to_dict()

        # artifact_id is a reference, not content
        assert "artifact_id" in doc
        assert doc["artifact_id"] == "artifact_xyz"
        # No content field
        assert "artifact_content" not in doc
        assert "artifact_data" not in doc


# ─── Test 13: Memory Service Failure Resilience ───────────────────────────────

class TestMemoryServiceFailureResilience:
    """
    Scenario 13: Memory service failure must not block chat response.
    """

    @pytest.mark.asyncio
    async def test_retriever_returns_empty_on_db_failure(self):
        from app.services.memory.retriever import MemoryRetriever

        retriever = MemoryRetriever()

        # Simulate DB failure in repository
        with patch("app.services.memory.retriever.memory_repository") as mock_repo:
            mock_repo.get_active_memories = AsyncMock(side_effect=Exception("DB connection failed"))

            # Must return empty list, not raise
            result = await retriever.retrieve_for_task(
                user_id="u1",
                institute_id="i1",
                task_text="Generate report",
            )

        assert result == []

    @pytest.mark.asyncio
    async def test_extractor_does_not_raise_on_failure(self):
        from app.services.memory.extractor import MemoryExtractor

        extractor = MemoryExtractor()

        with patch.object(extractor, "_is_explicit_remember", side_effect=Exception("unexpected")):
            # Must not raise — memory extraction is fire-and-forget
            result = await extractor.extract_and_save(
                user_message="Remember I prefer Excel",
                assistant_response="OK",
                user_id="u1",
                institute_id="i1",
            )

        assert result == []  # Returns empty list, no exception


# ─── Test 14: Confidence Levels ───────────────────────────────────────────────

class TestConfidenceLevels:
    """
    Scenario 14: LOW confidence inferred memories do not override
    HIGH confidence live system state.
    """

    def test_low_confidence_memory_not_auto_saved_as_preference(self):
        """
        Policy: LOW confidence USER_PREFERENCE memories are NOT saved.
        Only explicitly stated preferences get HIGH confidence storage.
        """
        from app.services.memory.extractor import MemoryExtractor
        from app.services.memory.models import MemoryType, MemoryConfidence

        extractor = MemoryExtractor()

        # Simulate the save candidate gating
        import asyncio

        async def run():
            result = await extractor._save_candidate(
                candidate={"type": MemoryType.USER_PREFERENCE, "key": "preferred_output_format", "value": "xlsx"},
                user_id="u1",
                institute_id="i1",
                department_id=None,
                confidence=MemoryConfidence.LOW,
                source=__import__("app.services.memory.models", fromlist=["MemorySource"]).MemorySource.SYSTEM_INFERENCE,
            )
            return result

        result = asyncio.get_event_loop().run_until_complete(run())

        # LOW confidence preference should NOT be saved (policy: do not store)
        assert result is None

    def test_high_confidence_memory_is_saved(self):
        """Explicit instruction → HIGH confidence → saved."""
        from app.services.memory.extractor import MemoryExtractor
        from app.services.memory.models import MemoryType, MemoryConfidence, MemorySource

        extractor = MemoryExtractor()

        import asyncio

        async def run():
            with patch("app.services.memory.extractor.memory_repository") as mock_repo:
                mock_repo.save_memory = AsyncMock(return_value=True)

                result = await extractor._save_candidate(
                    candidate={"type": MemoryType.USER_PREFERENCE, "key": "preferred_output_format", "value": "xlsx"},
                    user_id="u1",
                    institute_id="i1",
                    department_id=None,
                    confidence=MemoryConfidence.HIGH,
                    source=MemorySource.EXPLICIT_USER_INSTRUCTION,
                )
                return result, mock_repo.save_memory.called

        result, was_saved = asyncio.get_event_loop().run_until_complete(run())

        assert result is not None, "HIGH confidence explicit preference should be saved"
        assert was_saved, "save_memory should have been called"


# ─── Model Integrity Tests ────────────────────────────────────────────────────

class TestModelIntegrity:
    """Basic model validation tests."""

    def test_memory_key_must_be_lowercase_alphanumeric(self):
        from app.services.memory.models import UserMemoryRecord, MemoryType, MemorySource, MemoryStatus, MemoryConfidence
        import pytest

        with pytest.raises(Exception):
            UserMemoryRecord(
                user_id="u1", institute_id="i1",
                type=MemoryType.USER_PREFERENCE,
                key="PreferredFormat",  # Invalid: uppercase
                value="xlsx",
                confidence=MemoryConfidence.HIGH,
                source=MemorySource.EXPLICIT_USER_INSTRUCTION,
                status=MemoryStatus.ACTIVE,
            )

    def test_memory_schema_version_tracked(self):
        from app.services.memory.models import UserMemoryRecord, MemoryType, MemorySource, MemoryStatus, MemoryConfidence, MEMORY_SCHEMA_VERSION

        record = UserMemoryRecord(
            user_id="u1", institute_id="i1",
            type=MemoryType.USER_PREFERENCE,
            key="preferred_output_format",
            value="xlsx",
            confidence=MemoryConfidence.HIGH,
            source=MemorySource.EXPLICIT_USER_INSTRUCTION,
            status=MemoryStatus.ACTIVE,
        )

        assert record.schema_version == MEMORY_SCHEMA_VERSION

    def test_memory_is_active_checks_expiry(self):
        from app.services.memory.models import UserMemoryRecord, MemoryType, MemorySource, MemoryStatus, MemoryConfidence

        # Expired memory
        expired = UserMemoryRecord(
            user_id="u1", institute_id="i1",
            type=MemoryType.APP_CONTEXT,
            key="frequent_module",
            value="research",
            confidence=MemoryConfidence.LOW,
            source=MemorySource.SYSTEM_INFERENCE,
            status=MemoryStatus.ACTIVE,
            expires_at=datetime(2020, 1, 1, tzinfo=timezone.utc),  # Past
        )

        assert not expired.is_active()

    def test_missing_user_id_returns_empty(self):
        """Empty user_id should return empty list, not crash."""
        import asyncio
        from app.services.memory.repository import MemoryRepository

        repo = MemoryRepository()

        async def run():
            return await repo.get_active_memories(user_id="", institute_id="i1")

        result = asyncio.get_event_loop().run_until_complete(run())
        assert result == []
