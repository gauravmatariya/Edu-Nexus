"""
tests/test_step6_agents.py — Multi-Agent System Tests

Tests: TaskContext, TaskBudget, AgentMessage, AgentOutput, AnalyticsAgent,
FormAgent, ValidationAgent, TaskGraph cycle detection, budget enforcement.
All tests use mock data — no real API or DB calls.
"""

import asyncio
import pytest
from typing import Any, Dict


# ── TaskBudget Tests ──────────────────────────────────────────────────────────

class TestTaskBudget:
    def test_budget_consumes_correctly(self):
        from app.services.agents.agent_context import TaskBudget, BudgetExceededError
        budget = TaskBudget(max_steps=3, max_model_calls=2, max_tool_calls=5, max_agent_calls=4)
        budget.consume_step()
        assert budget.steps_used == 1
        budget.consume_model_call()
        assert budget.model_calls_used == 1

    def test_budget_raises_on_exceed(self):
        from app.services.agents.agent_context import TaskBudget, BudgetExceededError
        budget = TaskBudget(max_steps=1, max_model_calls=1, max_tool_calls=1, max_agent_calls=1)
        budget.consume_step()
        with pytest.raises(BudgetExceededError):
            budget.consume_step()

    def test_budget_remaining_returns_correct_values(self):
        from app.services.agents.agent_context import TaskBudget
        budget = TaskBudget(max_steps=10, max_model_calls=5, max_tool_calls=10, max_agent_calls=8)
        budget.consume_step()
        budget.consume_model_call()
        remaining = budget.remaining()
        assert remaining["steps"] == 9
        assert remaining["model_calls"] == 4

    def test_budget_can_checks(self):
        from app.services.agents.agent_context import TaskBudget
        budget = TaskBudget(max_steps=1, max_model_calls=1, max_tool_calls=1, max_agent_calls=1)
        assert budget.can_step() is True
        budget.steps_used = 1
        assert budget.can_step() is False


# ── TaskContext Tests ─────────────────────────────────────────────────────────

class TestTaskContext:
    def test_make_task_context_simple(self):
        from app.services.agents.agent_context import make_task_context
        ctx = make_task_context("Show submissions", {"user_id": "u1"}, "simple")
        assert ctx.task_id is not None
        assert ctx.user_goal == "Show submissions"
        assert ctx.budget.max_model_calls == 2  # BUDGET_SIMPLE_MAX_MODEL_CALLS

    def test_make_task_context_complex(self):
        from app.services.agents.agent_context import make_task_context
        ctx = make_task_context("Fill research form", {"user_id": "u1"}, "complex")
        assert ctx.budget.max_model_calls >= 5

    def test_result_cache_is_task_scoped(self):
        from app.services.agents.agent_context import make_task_context
        ctx1 = make_task_context("goal1", {"user_id": "u1"}, "simple")
        ctx2 = make_task_context("goal2", {"user_id": "u2"}, "simple")
        ctx1.cache_set("data:test", {"value": 42})
        # ctx2 should not have ctx1's cache
        assert ctx2.cache_get("data:test") is None

    def test_emit_events(self):
        from app.services.agents.agent_context import make_task_context, AgentEventType
        ctx = make_task_context("goal", {}, "simple")
        ctx.emit(AgentEventType.AGENT_STARTED, "TestAgent", {"detail": "test"})
        assert len(ctx.events) == 1
        assert ctx.events[0].event_type == AgentEventType.AGENT_STARTED
        assert ctx.events[0].agent == "TestAgent"


# ── AgentMessage / AgentOutput Tests ─────────────────────────────────────────

class TestAgentContracts:
    def test_agent_message_creation(self):
        from app.services.agents.agent_context import AgentMessage
        msg = AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="DataAgent",
            purpose="Get faculty data", input_data={"user_goal": "list faculty"}
        )
        assert msg.task_id == "t1"
        assert msg.from_agent == "Supervisor"
        assert msg.input_data == {"user_goal": "list faculty"}

    def test_agent_output_success(self):
        from app.services.agents.agent_context import AgentOutput
        out = AgentOutput.success_result(
            agent="DataAgent", task_id="t1",
            summary="Data retrieved", data={"records": [1, 2, 3]},
            findings=["3 records"], warnings=[], confidence=0.95
        )
        assert out.success is True
        assert out.confidence == 0.95
        assert out.data["records"] == [1, 2, 3]

    def test_agent_output_failure(self):
        from app.services.agents.agent_context import AgentOutput
        out = AgentOutput.failure("DataAgent", "t1", "Connection refused")
        assert out.success is False
        assert out.error == "Connection refused"
        assert out.confidence == 0.0

    def test_agent_output_to_dict(self):
        from app.services.agents.agent_context import AgentOutput
        out = AgentOutput.success_result("TestAgent", "t1", "Done")
        d = out.to_dict()
        assert d["success"] is True
        assert d["agent"] == "TestAgent"
        assert "data" in d


# ── AnalyticsAgent Tests ──────────────────────────────────────────────────────

class TestAnalyticsAgent:
    def _make_ctx(self):
        from app.services.agents.agent_context import make_task_context
        return make_task_context("analyze data", {"user_id": "u1"}, "moderate")

    def _make_message(self, records, **kwargs):
        from app.services.agents.agent_context import AgentMessage
        return AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="AnalyticsAgent",
            purpose="Analyze submissions",
            input_data={"records": records, **kwargs}
        )

    @pytest.mark.asyncio
    async def test_analytics_on_empty_records(self):
        from app.services.agents.analytics_agent import AnalyticsAgent
        agent = AnalyticsAgent()
        ctx = self._make_ctx()
        msg = self._make_message([])
        output = await agent.execute(msg, ctx)
        assert output.success is False  # Empty records = failure

    @pytest.mark.asyncio
    async def test_analytics_with_status_records(self):
        from app.services.agents.analytics_agent import AnalyticsAgent
        records = [
            {"status": "submitted", "name": "Faculty A"},
            {"status": "pending", "name": "Faculty B"},
            {"status": "submitted", "name": "Faculty C"},
        ]
        agent = AnalyticsAgent()
        ctx = self._make_ctx()
        msg = self._make_message(records)
        output = await agent.execute(msg, ctx)
        assert output.success is True
        assert output.data["total_records"] == 3
        assert any("Total records: 3" in f for f in output.findings)

    @pytest.mark.asyncio
    async def test_analytics_confidence_from_data_quality(self):
        from app.services.agents.analytics_agent import AnalyticsAgent
        # Large clean dataset → high confidence
        records = [{"status": "submitted", "name": f"Faculty {i}"} for i in range(50)]
        agent = AnalyticsAgent()
        ctx = self._make_ctx()
        msg = self._make_message(records)
        output = await agent.execute(msg, ctx)
        assert output.confidence >= 0.7  # Clean data → decent confidence

    @pytest.mark.asyncio
    async def test_analytics_from_dependency_injection(self):
        from app.services.agents.analytics_agent import AnalyticsAgent
        from app.services.agents.agent_context import AgentMessage
        records = [{"status": "submitted"}, {"status": "pending"}]
        agent = AnalyticsAgent()
        ctx = self._make_ctx()
        # Simulate dependency result from DataAgent
        msg = AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="AnalyticsAgent",
            purpose="Analyze",
            input_data={"dep_data_retrieval": {"records": records}}
        )
        output = await agent.execute(msg, ctx)
        assert output.success is True


# ── FormAgent Tests ───────────────────────────────────────────────────────────

class TestFormAgent:
    def _make_ctx(self):
        from app.services.agents.agent_context import make_task_context
        return make_task_context("analyze form", {}, "moderate")

    @pytest.mark.asyncio
    async def test_form_agent_with_json_schema(self):
        from app.services.agents.form_agent import FormAgent
        from app.services.agents.agent_context import AgentMessage
        schema = {
            "properties": {
                "name": {"type": "string", "required": True, "description": "Full name"},
                "publications": {"type": "number", "required": True},
                "department": {"type": "string", "required": False},
            },
            "required": ["name", "publications"]
        }
        agent = FormAgent()
        ctx = self._make_ctx()
        # Exhaust model budget to avoid real API calls
        ctx.budget.max_model_calls = 0
        msg = AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="FormAgent",
            purpose="Analyze research form",
            input_data={"form_schema": schema, "form_data": {"name": "Dr. Test"}}
        )
        output = await agent.execute(msg, ctx)
        assert output.success is True
        assert output.data["total_fields"] == 3
        assert output.data["required_count"] == 2
        assert output.data["populated_count"] == 1  # name is set
        assert "publications" in output.data["empty_required_fields"]

    @pytest.mark.asyncio
    async def test_form_agent_fails_without_schema(self):
        from app.services.agents.form_agent import FormAgent
        from app.services.agents.agent_context import AgentMessage
        agent = FormAgent()
        ctx = self._make_ctx()
        msg = AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="FormAgent",
            purpose="Analyze", input_data={}
        )
        output = await agent.execute(msg, ctx)
        assert output.success is False


# ── ValidationAgent Tests ─────────────────────────────────────────────────────

class TestValidationAgent:
    def _make_ctx(self):
        from app.services.agents.agent_context import make_task_context
        return make_task_context("validate", {}, "moderate")

    @pytest.mark.asyncio
    async def test_validates_valid_data(self):
        from app.services.agents.validation_agent import ValidationAgent
        from app.services.agents.agent_context import AgentMessage
        agent = ValidationAgent()
        ctx = self._make_ctx()
        ctx.budget.max_model_calls = 0  # Skip model call
        msg = AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="ValidationAgent",
            purpose="Validate analytics results",
            input_data={
                "data_to_validate": {
                    "total": 100, "submitted_count": 60,
                    "completion_percentage": 60.0
                }
            }
        )
        output = await agent.execute(msg, ctx)
        assert output.success is True
        assert output.data["is_valid"] is True

    @pytest.mark.asyncio
    async def test_catches_invalid_percentage(self):
        from app.services.agents.validation_agent import ValidationAgent
        from app.services.agents.agent_context import AgentMessage
        agent = ValidationAgent()
        ctx = self._make_ctx()
        ctx.budget.max_model_calls = 0
        msg = AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="ValidationAgent",
            purpose="Validate",
            input_data={
                "data_to_validate": {"completion_percentage": 150.0}  # Invalid!
            }
        )
        output = await agent.execute(msg, ctx)
        assert output.success is True
        # Should detect the invalid percentage
        issues = output.data["issues"]
        assert any("150" in i["message"] for i in issues)

    @pytest.mark.asyncio
    async def test_catches_negative_count(self):
        from app.services.agents.validation_agent import ValidationAgent
        from app.services.agents.agent_context import AgentMessage
        agent = ValidationAgent()
        ctx = self._make_ctx()
        ctx.budget.max_model_calls = 0
        msg = AgentMessage.create(
            task_id="t1", from_agent="Supervisor", to_agent="ValidationAgent",
            purpose="Validate",
            input_data={"data_to_validate": {"total_count": -5}}  # Invalid!
        )
        output = await agent.execute(msg, ctx)
        issues = output.data["issues"]
        assert any("-5" in i["message"] for i in issues)


# ── TaskGraph Tests ───────────────────────────────────────────────────────────

class TestTaskGraph:
    def test_cycle_detection_raises(self):
        from app.services.agents.task_graph import TaskGraph, TaskNode, CycleError
        nodes = [
            TaskNode(node_id="A", task_type="data", purpose="test", input_data={}, depends_on=["B"]),
            TaskNode(node_id="B", task_type="analytics", purpose="test", input_data={}, depends_on=["A"]),
        ]
        with pytest.raises(CycleError):
            TaskGraph.build(nodes)

    def test_valid_dag_builds_successfully(self):
        from app.services.agents.task_graph import TaskGraph, TaskNode
        nodes = [
            TaskNode(node_id="A", task_type="data", purpose="test", input_data={}, depends_on=[]),
            TaskNode(node_id="B", task_type="analytics", purpose="test", input_data={}, depends_on=["A"]),
            TaskNode(node_id="C", task_type="validation", purpose="test", input_data={}, depends_on=["B"]),
        ]
        graph = TaskGraph.build(nodes)
        assert graph is not None
        assert len(graph.nodes) == 3

    @pytest.mark.asyncio
    async def test_budget_exceeded_halts_graph(self):
        from app.services.agents.task_graph import TaskGraph, TaskNode
        from app.services.agents.agent_context import make_task_context, BudgetExceededError
        nodes = [
            TaskNode(node_id="A", task_type="data", purpose="test", input_data={}, depends_on=[]),
        ]
        graph = TaskGraph.build(nodes)
        ctx = make_task_context("test", {}, "simple")
        # Zero out budget
        ctx.budget.max_agent_calls = 0
        
        with pytest.raises(BudgetExceededError):
            await graph.execute(ctx)


# ── Supervisor Complexity Classification Tests ────────────────────────────────

class TestComplexityClassifier:
    def test_simple_query_classified_correctly(self):
        from app.services.agents.supervisor_agent import _classify_complexity
        complexity, types = _classify_complexity("How many submissions are pending?")
        assert complexity in ("simple", "moderate")
        assert "data" in types

    def test_form_task_classified_complex(self):
        from app.services.agents.supervisor_agent import _classify_complexity
        complexity, types = _classify_complexity(
            "Research form complete karo aur missing information identify karo"
        )
        assert complexity == "complex"
        assert "form" in types

    def test_analytics_task_detected(self):
        from app.services.agents.supervisor_agent import _classify_complexity
        complexity, types = _classify_complexity("Total submissions ka summary banao")
        assert "analytics" in types

    def test_knowledge_query_detected(self):
        from app.services.agents.supervisor_agent import _classify_complexity
        complexity, types = _classify_complexity("What is the research policy?")
        assert "knowledge" in types
