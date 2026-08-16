"""
Tests for Step 8: Controlled Action Agents, Workflow Execution & Secure Write Operations
"""

import uuid
import pytest
from unittest.mock import AsyncMock, patch, MagicMock

from app.schemas.action_schemas import ActionRequest, ActionStatus, ConfirmationStatus, ActionEvent
from app.services.actions.action_executor import ActionExecutor
from app.services.actions.confirmation_manager import confirmation_manager
from app.services.actions.risk_policy import RiskPolicy
from app.services.actions.action_registry import action_registry
from app.services.agents.module_action_agent import module_action_agent
from app.services.agents.submission_action_agent import submission_action_agent
from app.services.agents.workflow_agent import WorkflowAgent

# --- Fixtures ---

@pytest.fixture(autouse=True)
def setup_action_registry():
    """Register all action tools before every test."""
    from app.services.actions.action_definitions import register_all_action_tools
    register_all_action_tools()


@pytest.fixture
def mock_node_client():
    """
    Patch the NodeInternalClient singleton at the module where it is defined.
    ActionExecutor lazily imports it, so we patch both the definition site
    and the executor's cached reference.
    """
    with patch("app.services.tools.node_internal_client.node_internal_client") as mock:
        # Also patch the executor's lazy-loaded reference
        mock.post_action = AsyncMock(return_value={
            "success": True,
            "moduleId": "default_mock",
            "message": "Mocked response",
            "_status_code": 200
        })
        yield mock


@pytest.fixture
def user_context():
    """Unique user per test to avoid rate-limit bleed-over."""
    return {
        "userId": f"user_{uuid.uuid4().hex[:8]}",
        "role": "institute_admin",
        "instituteName": "Test Institute",
        "department": "Engineering"
    }


# ─── RiskPolicy ────────────────────────────────────────────────────────────────

def test_risk_policy_rate_limits():
    """Per-minute limit must block the 11th action in the same minute."""
    policy = RiskPolicy()
    user_id = f"ratelimit_{uuid.uuid4().hex}"

    # Simulate 10 quick actions
    for _ in range(10):
        allowed, msg = policy.check_rate_limit(user_id, "task1", "module.create")
        assert allowed is True, f"Expected allowed, got: {msg}"

    # 11th must be blocked
    allowed, msg = policy.check_rate_limit(user_id, "task1", "module.create")
    assert allowed is False, "Expected rate limit to fire on 11th action"


# ─── ConfirmationManager ──────────────────────────────────────────────────────

def test_confirmation_manager_lifecycle():
    """Token is created PENDING, and can be confirmed by the originating user."""
    cm = confirmation_manager
    user_id = f"cm_{uuid.uuid4().hex}"

    token = cm.create(
        user_id=user_id,
        task_id="t1",
        action_name="module.create",
        arguments={"name": "Test"},
        plan_id="p1",
        summary="Create module"
    )
    assert token.status == ConfirmationStatus.PENDING

    success, msg, confirmed = cm.confirm(
        confirmation_id=token.confirmation_id,
        user_id=user_id,
        action_name="module.create",
        arguments={"name": "Test"},
        plan_id="p1"
    )
    assert success is True, f"Expected confirm to succeed, got: {msg}"
    assert confirmed.status == ConfirmationStatus.CONFIRMED


def test_confirmation_manager_tamper_prevention():
    """Changing arguments after issuance must reject the confirmation."""
    cm = confirmation_manager
    user_id = f"tamper_{uuid.uuid4().hex}"

    token = cm.create(
        user_id=user_id,
        task_id="t1",
        action_name="module.create",
        arguments={"name": "Test"},
        plan_id="p1",
        summary="Create module"
    )

    # Tampered arguments — hash will not match
    success, msg, _ = cm.confirm(
        confirmation_id=token.confirmation_id,
        user_id=user_id,
        action_name="module.create",
        arguments={"name": "Hacked"},
        plan_id="p1"
    )

    assert success is False
    assert "arguments have changed" in msg.lower() or "tamper" in msg.lower()


# ─── ActionExecutor ───────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_action_executor_requires_confirmation(user_context):
    """
    Submitting a HIGH-risk action without a confirmation_id must return
    WAITING_CONFIRMATION and issue a token (resource_id = confirmation_id).
    Dry-run endpoint call is mocked by injecting into executor._node_client.
    """
    executor = ActionExecutor()
    mock_node = MagicMock()
    mock_node.post_action = AsyncMock(return_value={"preview": {}, "_status_code": 200})
    executor._node_client = mock_node  # inject before execute so lazy-load is skipped

    req = ActionRequest(
        task_id="t1",
        plan_id="p1",
        step_id="s1",
        action_name="notification.announce",
        arguments={"message": "Hello"},
        dry_run=False
    )

    result = await executor.execute(req, user_context)

    assert result.status == ActionStatus.WAITING_CONFIRMATION, (
        f"Expected WAITING_CONFIRMATION, got {result.status}: {getattr(result, 'message', '')}"
    )
    assert result.resource_id is not None


@pytest.mark.asyncio
async def test_action_executor_success(user_context):
    """
    Executor must complete when a PENDING confirmation_id is supplied.
    The executor itself calls validate() → confirm() internally before
    calling Node — do NOT pre-confirm in the test.
    """
    executor = ActionExecutor()
    mock_node = MagicMock()
    mock_node.post_action = AsyncMock(return_value={
        "success": True,
        "moduleId": "mod123",
        "message": "Created",
        "_status_code": 200
    })
    executor._node_client = mock_node  # inject directly, bypass lazy-load

    cm = confirmation_manager

    # Create a PENDING token — do NOT confirm here; executor does it internally
    token = cm.create(
        user_id=user_context["userId"],
        task_id="t1",
        action_name="module.create",
        arguments={"name": "Test Module", "fields": [{"name": "f1"}]},
        plan_id="p1",
        summary="Create module"
    )
    assert token.status == ConfirmationStatus.PENDING

    req = ActionRequest(
        task_id="t1",
        plan_id="p1",
        step_id="s1",
        action_name="module.create",
        arguments={"name": "Test Module", "fields": [{"name": "f1"}]},
        confirmation_id=token.confirmation_id,
        dry_run=False
    )

    result = await executor.execute(req, user_context)

    # NEEDS_VERIFICATION means Node returned 200 OK and resource_id was extracted;
    # the post-verification read-back failed (expected in unit tests without read tools).
    # COMPLETED means verification also succeeded. Both indicate a successful write.
    assert result.status in (ActionStatus.COMPLETED, ActionStatus.NEEDS_VERIFICATION), (
        f"Expected COMPLETED or NEEDS_VERIFICATION, got {result.status}: {getattr(result, 'message', '')}"
    )
    assert result.resource_id == "mod123"



# ─── Action Agents ────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_module_action_agent(mock_node_client, user_context):
    """ModuleActionAgent.create_module must delegate to ActionExecutor."""
    with patch("app.services.agents.module_action_agent.action_executor.execute",
               new_callable=AsyncMock) as mock_exec:
        mock_exec.return_value = MagicMock(status=ActionStatus.WAITING_CONFIRMATION)

        result = await module_action_agent.create_module(
            user_context=user_context,
            task_id="t1",
            name="New Module",
            fields=[{"name": "test_field"}]
        )

        assert result.status == ActionStatus.WAITING_CONFIRMATION
        mock_exec.assert_called_once()


@pytest.mark.asyncio
async def test_submission_action_agent_autofill(mock_node_client, user_context):
    """autofill_and_save must call save_progress and return the correct summary."""
    with patch.object(submission_action_agent, "save_progress",
                      new_callable=AsyncMock) as mock_save:
        mock_save.return_value = MagicMock(success=True, status=ActionStatus.COMPLETED)

        result = await submission_action_agent.autofill_and_save(
            user_context=user_context,
            task_id="t1",
            assignment_id="a1",
            filled_form_data={"f1": "v1"},
            auto_submit=False
        )

        assert result["overall_status"] == "SAVED_PENDING_SUBMISSION"
        mock_save.assert_called_once()


@pytest.mark.asyncio
async def test_workflow_agent_dependency_skip(user_context):
    """
    When step-1 FAILS, all downstream steps that depend on it must be
    marked CANCELLED — WorkflowAgent dependency resolution.
    """
    agent = WorkflowAgent()

    plan = WorkflowAgent.create_plan(
        task_id="t1",
        steps_config=[
            {"step_id": "s1", "action_name": "module.create", "arguments": {"name": "Bad"}},
            {"step_id": "s2", "action_name": "module.send",   "arguments": {}, "depends_on": ["s1"]}
        ]
    )

    with patch("app.services.agents.workflow_agent.action_executor.execute",
               new_callable=AsyncMock) as mock_exec:
        mock_exec.return_value = MagicMock(status=ActionStatus.FAILED, message="Fail")

        result = await agent.execute_plan(plan, user_context)

        assert result["overall_status"] == ActionStatus.FAILED.value
        assert result["steps"][1]["status"] == ActionStatus.CANCELLED.value
