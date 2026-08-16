"""
tests/test_step4_tools.py — Step 4 Tool Layer Security + Functionality Tests

Tests:
  - Tool registry: all 9 tools registered
  - Tool input validation (Pydantic)
  - Tool output schema validation
  - DataAgent tool selection logic
  - DataAnalyzer analytics tests with sample dataset
  - Institute scope: cannot override instituteName from args
  - Security: passwordHash never appears in output schemas
  - Unknown tool name blocked by ToolExecutor
  - Capability check blocks tool when canReadData=False
  - NodeInternalClient: 4xx errors not retried
  - DataAgentResult.grounding_context format

Run:
  cd ai_backend && python -m pytest tests/test_step4_tools.py -v
"""

import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from typing import Any, Dict, List


# ── Test fixtures ─────────────────────────────────────────────────────────

FACULTY_CONTEXT = {
    "user": {
        "id":          "faculty-001",
        "role":        "faculty",
        "instituteId": "test-institute",
        "department":  "Computer Science",
    },
    "capabilities": {
        "canReadData":      True,
        "canWriteData":     False,
        "canGenerateFiles": False,
        "canViewAnalytics": True,
    },
    "location": {},
}

STUDENT_CONTEXT = {
    "user": {
        "id":          "student-001",
        "role":        "student",
        "instituteId": "test-institute",
        "department":  "Computer Science",
    },
    "capabilities": {
        "canReadData":      False,   # Students have limited access in test
        "canWriteData":     False,
        "canGenerateFiles": False,
        "canViewAnalytics": False,
    },
    "location": {},
}

SAMPLE_SUBMISSIONS = [
    {"status": "submitted",   "module_name": "Module A", "user_name": "Alice"},
    {"status": "submitted",   "module_name": "Module A", "user_name": "Bob"},
    {"status": "pending",     "module_name": "Module B", "user_name": "Charlie"},
    {"status": "in_progress", "module_name": "Module B", "user_name": "Dave"},
    {"status": "pending",     "module_name": "Module C", "user_name": "Eve"},
]

SAMPLE_MODULES = [
    {"moduleId": "m1", "name": "Research Module", "lifecycle_status": "Active", "role_access": "faculty"},
    {"moduleId": "m2", "name": "Feedback Module", "lifecycle_status": "Active", "role_access": "faculty"},
    {"moduleId": "m3", "name": "Old Module",      "lifecycle_status": "Archived", "role_access": "faculty"},
]


# ─────────────────────────────────────────────────────────────────────────────
# Group 1: Tool Registry
# ─────────────────────────────────────────────────────────────────────────────

class TestToolRegistry:
    def test_all_tools_registered(self):
        from app.services.tools.tool_registry import tool_registry

        expected = [
            "user.get_current",
            "faculty.get_current",
            "faculty.search",
            "module.list",
            "module.get",
            "submission.list",
            "submission.status",
            "academic_year.get_current",
            "institute.get_current",
        ]
        for name in expected:
            assert tool_registry.has(name), f"Tool '{name}' not registered"

    def test_all_tools_are_read_only(self):
        from app.services.tools.tool_registry import tool_registry, RiskLevel

        for name in tool_registry.names():
            tool = tool_registry.get(name)
            assert tool.read_only is True, f"Tool '{name}' is not read-only"
            assert tool.risk_level == RiskLevel.READ, f"Tool '{name}' has non-READ risk: {tool.risk_level}"

    def test_all_tools_have_execute_callable(self):
        from app.services.tools.tool_registry import tool_registry
        import inspect

        for name in tool_registry.names():
            tool = tool_registry.get(name)
            assert callable(tool.execute), f"Tool '{name}' execute is not callable"
            assert inspect.iscoroutinefunction(tool.execute), f"Tool '{name}' execute is not async"

    def test_unknown_tool_raises_key_error(self):
        from app.services.tools.tool_registry import tool_registry

        with pytest.raises(KeyError, match="shell.execute"):
            tool_registry.get("shell.execute")

    def test_list_returns_safe_metadata(self):
        from app.services.tools.tool_registry import tool_registry

        tools = tool_registry.list()
        assert len(tools) >= 9

        for tool in tools:
            # execute function must NOT be in the list output
            assert "execute" not in tool
            # All required fields present
            assert "name" in tool
            assert "category" in tool
            assert "read_only" in tool


# ─────────────────────────────────────────────────────────────────────────────
# Group 2: Tool Input Schema Validation
# ─────────────────────────────────────────────────────────────────────────────

class TestToolSchemas:
    def test_faculty_search_input_valid(self):
        from app.services.tools.tool_schemas import FacultySearchInput
        inp = FacultySearchInput(query="Alice", department="CS", page=1, page_size=20)
        assert inp.query == "Alice"
        assert inp.page_size == 20

    def test_faculty_search_page_size_max(self):
        from app.services.tools.tool_schemas import FacultySearchInput
        with pytest.raises(Exception):
            FacultySearchInput(page_size=1000)  # Should fail validation (max=50)

    def test_module_get_requires_module_id(self):
        from app.services.tools.tool_schemas import ModuleGetInput
        with pytest.raises(Exception):
            ModuleGetInput()  # module_id is required

    def test_submission_list_all_optional(self):
        from app.services.tools.tool_schemas import SubmissionListInput
        inp = SubmissionListInput()
        assert inp.module_id is None
        assert inp.status is None
        assert inp.page == 1

    def test_output_models_have_no_password_field(self):
        """Security: Output models must never include password fields."""
        from app.services.tools.tool_schemas import (
            UserGetCurrentOutput,
            FacultyRecord,
            SubmissionRecord,
            InstituteGetCurrentOutput,
        )

        FORBIDDEN_FIELDS = {
            "password", "passwordHash", "passwordHistory",
            "mfaSecret", "mfaBackupCodes", "sessions", "google",
            "token", "apiKey",
        }

        for ModelClass in [UserGetCurrentOutput, FacultyRecord, SubmissionRecord, InstituteGetCurrentOutput]:
            model_fields = set(ModelClass.model_fields.keys())
            overlap = model_fields & FORBIDDEN_FIELDS
            assert not overlap, (
                f"{ModelClass.__name__} has forbidden fields: {overlap}"
            )


# ─────────────────────────────────────────────────────────────────────────────
# Group 3: ToolExecutor
# ─────────────────────────────────────────────────────────────────────────────

class TestToolExecutor:
    @pytest.mark.asyncio
    async def test_unknown_tool_returns_not_found(self):
        from app.services.tools.tool_executor import ToolExecutor, ToolErrorCode

        executor = ToolExecutor()
        result = await executor.execute("shell.execute", {}, FACULTY_CONTEXT)
        assert result.success is False
        assert result.error_code == ToolErrorCode.TOOL_NOT_FOUND

    @pytest.mark.asyncio
    async def test_capability_denied_when_canReadData_false(self):
        from app.services.tools.tool_executor import ToolExecutor, ToolErrorCode

        executor = ToolExecutor()
        # submission.status requires canReadData — student context has it False
        result = await executor.execute("submission.status", {}, STUDENT_CONTEXT)
        assert result.success is False
        assert result.error_code == ToolErrorCode.TOOL_DENIED

    @pytest.mark.asyncio
    async def test_successful_tool_execution_mocked(self):
        from app.services.tools.tool_executor import ToolExecutor
        from app.services.tools.tool_registry import tool_registry

        # Mock the module.list execute to avoid real HTTP call
        original_exec = tool_registry.get("module.list").execute
        mock_data = {"results": SAMPLE_MODULES, "total": 3, "page": 1, "has_more": False}

        async def mock_execute(ctx, args):
            return mock_data

        tool_registry.get("module.list").execute = mock_execute

        try:
            executor = ToolExecutor()
            result = await executor.execute("module.list", {}, FACULTY_CONTEXT)
            assert result.success is True
            assert result.data == mock_data
        finally:
            tool_registry.get("module.list").execute = original_exec

    @pytest.mark.asyncio
    async def test_timeout_returns_timeout_error(self):
        from app.services.tools.tool_executor import ToolExecutor, ToolErrorCode
        from app.services.tools.tool_registry import tool_registry
        import asyncio

        original_exec = tool_registry.get("module.list").execute
        original_timeout = tool_registry.get("module.list").timeout_ms

        async def slow_execute(ctx, args):
            await asyncio.sleep(10)  # Exceeds any reasonable timeout
            return {}

        tool_registry.get("module.list").execute = slow_execute
        tool_registry.get("module.list").timeout_ms = 50  # 50ms timeout

        try:
            executor = ToolExecutor()
            result = await executor.execute("module.list", {}, FACULTY_CONTEXT)
            assert result.success is False
            assert result.error_code == ToolErrorCode.TOOL_TIMEOUT
        finally:
            tool_registry.get("module.list").execute = original_exec
            tool_registry.get("module.list").timeout_ms = original_timeout


# ─────────────────────────────────────────────────────────────────────────────
# Group 4: DataAnalyzer
# ─────────────────────────────────────────────────────────────────────────────

class TestDataAnalyzer:
    def test_summarize_submissions(self):
        from app.services.analytics.data_analyzer import DataAnalyzer

        result = DataAnalyzer.summarize(SAMPLE_SUBMISSIONS)
        assert result["total"] == 5
        assert result["submitted"] == 2
        assert result["incomplete"] == 3
        assert result["completion_pct"] == 40.0

    def test_summarize_empty(self):
        from app.services.analytics.data_analyzer import DataAnalyzer

        result = DataAnalyzer.summarize([])
        assert result["total"] == 0

    def test_count(self):
        from app.services.analytics.data_analyzer import DataAnalyzer

        count = DataAnalyzer.count(SAMPLE_SUBMISSIONS, "status", "submitted")
        assert count == 2

    def test_group_by_status(self):
        from app.services.analytics.data_analyzer import DataAnalyzer

        groups = DataAnalyzer.group_by(SAMPLE_SUBMISSIONS, "status")
        assert "submitted" in groups
        assert len(groups["submitted"]) == 2
        assert len(groups["pending"]) == 2
        assert len(groups["in_progress"]) == 1

    def test_completion_percentage(self):
        from app.services.analytics.data_analyzer import DataAnalyzer

        result = DataAnalyzer.completion_percentage(SAMPLE_SUBMISSIONS)
        assert result["total"] == 5
        assert result["completed"] == 2
        assert result["percentage"] == 40.0

    def test_find_missing(self):
        from app.services.analytics.data_analyzer import DataAnalyzer

        records = [
            {"name": "Alice", "email": "alice@test.com"},
            {"name": "Bob",   "email": ""},           # Missing email
            {"name": "",      "email": "charlie@test.com"},  # Missing name
        ]
        result = DataAnalyzer.find_missing(records, ["name", "email"])
        assert result["missing_by_field"]["email"] == 1
        assert result["missing_by_field"]["name"] == 1
        assert result["records_with_any_missing"] == 2

    def test_detect_duplicates(self):
        from app.services.analytics.data_analyzer import DataAnalyzer

        records = [
            {"user_id": "u1", "name": "Alice"},
            {"user_id": "u2", "name": "Bob"},
            {"user_id": "u1", "name": "Alice duplicate"},  # Duplicate u1
        ]
        result = DataAnalyzer.detect_duplicates(records, "user_id")
        assert result["duplicate_count"] == 1
        assert "u1" in result["duplicated_values"]


# ─────────────────────────────────────────────────────────────────────────────
# Group 5: DataAgent — Tool Selection Logic
# ─────────────────────────────────────────────────────────────────────────────

class TestDataAgentToolSelection:
    def test_selects_submission_status_for_count_question(self):
        from app.services.agents.data_agent import _select_tools

        tools = _select_tools("DATA_QUERY", "kitne incomplete submissions hain", FACULTY_CONTEXT)
        assert "submission.status" in tools

    def test_selects_submission_list_for_show_request(self):
        from app.services.agents.data_agent import _select_tools

        tools = _select_tools("DATA_QUERY", "mere incomplete submissions dikhao", FACULTY_CONTEXT)
        assert "submission.list" in tools

    def test_selects_module_list_for_module_question(self):
        from app.services.agents.data_agent import _select_tools

        tools = _select_tools("DATA_QUERY", "show me all modules", FACULTY_CONTEXT)
        assert "module.list" in tools

    def test_selects_faculty_search_for_faculty_question(self):
        from app.services.agents.data_agent import _select_tools

        tools = _select_tools("DATA_QUERY", "show faculty in CS department", FACULTY_CONTEXT)
        assert "faculty.search" in tools

    def test_selects_academic_year_for_year_question(self):
        from app.services.agents.data_agent import _select_tools

        tools = _select_tools("DATA_QUERY", "current academic year kya hai", FACULTY_CONTEXT)
        assert "academic_year.get_current" in tools

    @pytest.mark.asyncio
    async def test_data_agent_run_with_mocked_tools(self):
        from app.services.agents.data_agent import DataAgent
        from app.services.tools.tool_executor import ToolExecutor
        from app.services.tools.tool_schemas import ToolResult

        # Mock the executor
        mock_executor = AsyncMock(spec=ToolExecutor)
        mock_result = ToolResult(
            success=True,
            tool_name="submission.status",
            data={"status": {"total": 10, "submitted": 7, "incomplete": 3, "completion_percentage": 70}},
        )
        mock_executor.execute.return_value = mock_result

        agent = DataAgent(executor=mock_executor)
        result = await agent.run(
            intent="DATA_QUERY",
            user_prompt="kitne incomplete submissions hain",
            agent_context=FACULTY_CONTEXT,
        )

        assert result.has_data is True
        assert not result.is_complete_failure
        assert "submission.status" in result.tools_executed
        assert len(result.grounding_context) > 10


# ─────────────────────────────────────────────────────────────────────────────
# Group 6: Security Tests
# ─────────────────────────────────────────────────────────────────────────────

class TestSecurity:
    def test_build_user_context_uses_context_not_args(self):
        """CRITICAL: institute must come from agent_context, not LLM args."""
        from app.services.tools.tool_registry import _build_user_context

        ctx = {
            "user": {
                "id":          "user-123",
                "role":        "faculty",
                "instituteId": "legit-institute",
                "department":  "CS",
            }
        }

        result = _build_user_context(ctx)

        # Institute from context, not from any args
        assert result["instituteName"] == "legit-institute"
        assert result["userId"] == "user-123"
        assert result["role"] == "faculty"

    def test_grounding_context_does_not_include_form_data(self):
        """Submission list grounding should not include raw formData."""
        from app.services.agents.data_agent import _build_grounding_context
        from app.services.tools.tool_schemas import ToolResult

        submissions_with_sensitive = [
            {
                "module_name": "Research Form",
                "status": "submitted",
                "user_name": "Alice",
                "formData": {"ssn": "123-45-6789", "salary": "500000"},  # Should be excluded
            }
        ]

        result = ToolResult(
            success=True,
            tool_name="submission.list",
            data={"results": submissions_with_sensitive, "total": 1},
        )

        grounding = _build_grounding_context([result], None, "show my submissions")

        # Raw formData should NOT appear in grounding context
        assert "ssn" not in grounding
        assert "salary" not in grounding
        assert "formData" not in grounding
        # But safe fields should be there
        assert "Research Form" in grounding
        assert "submitted" in grounding

    def test_page_size_capped_at_schema_level(self):
        """Page size > 50 must be rejected at schema validation."""
        from app.services.tools.tool_schemas import SubmissionListInput
        with pytest.raises(Exception):
            SubmissionListInput(page_size=1000000)

    @pytest.mark.asyncio
    async def test_node_client_4xx_not_retried(self):
        """4xx errors from Node should NOT be retried."""
        from app.services.tools.node_client import NodeInternalClient, NodeClientAuthError

        client = NodeInternalClient(
            base_url="http://127.0.0.1:59999",  # Will fail
            api_key="test-key",
            timeout_s=1.0,
            max_retries=2,
        )

        # We can't easily test 4xx without a server, so we test that auth errors
        # have the correct type and are NOT NodeClientNetworkError
        with patch("httpx.AsyncClient") as mock_client:
            mock_response = MagicMock()
            mock_response.status_code = 401
            mock_response.json.return_value = {"error": "Unauthorized"}

            mock_instance = AsyncMock()
            mock_instance.post.return_value = mock_response
            mock_client.return_value.__aenter__.return_value = mock_instance

            with pytest.raises(NodeClientAuthError):
                await client.post("/internal/ai/module/list", {"user_context": {}})

            # Should have been called exactly once (no retries for 4xx)
            assert mock_instance.post.call_count == 1
