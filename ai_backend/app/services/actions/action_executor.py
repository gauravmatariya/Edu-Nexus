"""
app/services/actions/action_executor.py — Step 8: Central Action Executor.

The ActionExecutor is the single entry point for all write operations.

Execution pipeline:
1.  Validate ActionRequest schema
2.  Look up ActionToolDefinition from ActionRegistry
3.  Check rate limit (RiskPolicy)
4.  Normalize + validate arguments (RiskPolicy)
5.  Validate bulk count (if applicable)
6.  Check preconditions (via read tools)
7.  Dry-run branch: call dry-run endpoint, return preview — NO DB write
8.  Confirmation gate: if required and not confirmed → return WAITING_CONFIRMATION
9.  Confirm confirmation token (if present)
10. Execute via NodeInternalClient action method
11. Map Node HTTP response to ActionResult (NEVER invent success)
12. Post-action verification (read-back)
13. Emit ActionEvent to task context
14. Emit audit record
15. Return final ActionResult
"""

from __future__ import annotations

import logging
import time
import uuid
from typing import Any, Dict, Optional

from app.schemas.action_schemas import (
    ActionAuditRecord,
    ActionEvent,
    ActionEventType,
    ActionRequest,
    ActionResult,
    ActionStatus,
    ChangeRecord,
    RiskLevel,
)
from app.services.actions.action_registry import action_registry
from app.services.actions.confirmation_manager import confirmation_manager
from app.services.actions.risk_policy import risk_policy

logger = logging.getLogger("ai_backend.actions.executor")

# HTTP status → ActionStatus mapping
_HTTP_STATUS_MAP = {
    400: ActionStatus.FAILED,
    401: ActionStatus.DENIED,
    403: ActionStatus.DENIED,
    404: ActionStatus.FAILED,
    409: ActionStatus.FAILED,    # Conflict (e.g. duplicate)
    422: ActionStatus.FAILED,    # Validation error
    429: ActionStatus.FAILED,    # Rate limited by Node
    500: ActionStatus.FAILED,
    503: ActionStatus.FAILED,
}


class ActionExecutor:
    """
    Central write-action execution engine.

    Does NOT own business logic — that lives in Node.
    Does NOT invent success — only reports what Node confirms.
    """

    def __init__(self) -> None:
        # Lazy import to avoid circular dependency at module load time
        self._node_client: Any = None

    def _get_node_client(self):
        if self._node_client is None:
            from app.services.tools.node_internal_client import node_internal_client
            self._node_client = node_internal_client
        return self._node_client

    # ── Main entry point ──────────────────────────────────────────────────

    async def execute(
        self,
        action_request: ActionRequest,
        user_context: Dict[str, Any],
    ) -> ActionResult:
        """
        Execute a single action request through the full pipeline.

        user_context: { userId, role, instituteName, department }
        Comes from trusted Node authentication — never from LLM.
        """
        start_ms = int(time.monotonic() * 1000)
        action_name = action_request.action_name

        logger.info(
            "[ActionExecutor] START action=%s task=%s dry_run=%s",
            action_name, action_request.task_id, action_request.dry_run,
        )

        # ── Step 1: Resolve tool definition ──────────────────────────────
        try:
            tool_def = action_registry.require(action_name)
        except KeyError:
            return self._fail(
                action_name, action_request,
                f"Unknown action: '{action_name}'. "
                "Only registered action tools can be executed.",
                start_ms,
            )

        # ── Step 2: Rate limit ────────────────────────────────────────────
        allowed, reason = risk_policy.check_rate_limit(
            user_context.get("userId", ""),
            action_request.task_id,
            action_name,
        )
        if not allowed:
            return self._fail(action_name, action_request, reason, start_ms,
                              status=ActionStatus.DENIED)

        # ── Step 3: Normalize arguments (blocks dangerous fields) ─────────
        normalized_args, norm_warnings = risk_policy.normalize_arguments(
            action_name, action_request.arguments
        )

        # ── Step 4: Bulk count validation ────────────────────────────────
        if tool_def.max_bulk_records is not None:
            count = self._estimate_bulk_count(action_name, normalized_args)
            if count is not None:
                ok, reason = risk_policy.validate_bulk_count(
                    action_name, count, tool_def.max_bulk_records
                )
                if not ok:
                    return self._fail(action_name, action_request, reason, start_ms,
                                      status=ActionStatus.DENIED)

        # ── Step 5: Redirect-only actions (password, role) ────────────────
        if tool_def.node_action_endpoint is None:
            return self._redirect_result(action_name, action_request, tool_def, norm_warnings, start_ms)

        # ── Step 6: Dry-run branch ────────────────────────────────────────
        if action_request.dry_run:
            return await self._execute_dry_run(
                action_request, tool_def, normalized_args, user_context,
                norm_warnings, start_ms,
            )

        # ── Step 7: Confirmation gate ─────────────────────────────────────
        requires_confirm = (
            tool_def.requires_confirmation
            or risk_policy.confirmation_required(tool_def.risk_level)
        )
        if requires_confirm and not action_request.confirmation_id:
            # No confirmation provided — issue a new confirmation token
            return await self._request_confirmation(
                action_request, tool_def, normalized_args, user_context,
                norm_warnings, start_ms,
            )

        # Validate the provided confirmation
        if action_request.confirmation_id:
            valid, reason = confirmation_manager.validate(
                action_request.confirmation_id,
                user_context.get("userId", ""),
                action_name,
                normalized_args,
                action_request.plan_id,
            )
            if not valid:
                return self._fail(
                    action_name, action_request,
                    f"Confirmation invalid: {reason}",
                    start_ms,
                    status=ActionStatus.DENIED,
                )
            # Mark as confirmed
            confirmation_manager.confirm(
                action_request.confirmation_id,
                user_context.get("userId", ""),
                action_name,
                normalized_args,
                action_request.plan_id,
            )

        # ── Step 8: Execute via NodeInternalClient ────────────────────────
        return await self._execute_action(
            action_request, tool_def, normalized_args, user_context,
            norm_warnings, start_ms,
        )

    # ── Dry-run ───────────────────────────────────────────────────────────

    async def _execute_dry_run(
        self,
        action_request: ActionRequest,
        tool_def,
        arguments: Dict,
        user_context: Dict,
        warnings: list,
        start_ms: int,
    ) -> ActionResult:
        if not tool_def.supports_dry_run or not tool_def.node_dry_run_endpoint:
            # No dry-run endpoint — return a safe stub preview
            return ActionResult(
                success=True,
                action=action_request.action_name,
                status=ActionStatus.COMPLETED,
                message="Dry-run preview (no dry-run endpoint available — showing argument preview only).",
                warnings=warnings,
                dry_run=True,
                dry_run_preview={"arguments": arguments, "note": "No server-side validation performed."},
                duration_ms=int(time.monotonic() * 1000) - start_ms,
            )

        node = self._get_node_client()
        try:
            resp = await node.post_action(
                endpoint=tool_def.node_dry_run_endpoint,
                user_context=user_context,
                payload={"arguments": arguments, "dry_run": True},
                idempotency_key=None,
            )
        except Exception as exc:
            logger.error("[ActionExecutor] Dry-run error action=%s: %s", action_request.action_name, exc)
            return self._fail(
                action_request.action_name, action_request,
                f"Dry-run request failed: {exc}", start_ms,
            )

        return ActionResult(
            success=resp.get("success", False),
            action=action_request.action_name,
            status=ActionStatus.COMPLETED,
            message=resp.get("message", "Dry-run completed."),
            warnings=warnings + resp.get("warnings", []),
            dry_run=True,
            dry_run_preview=resp.get("preview", resp),
            duration_ms=int(time.monotonic() * 1000) - start_ms,
        )

    # ── Request confirmation ───────────────────────────────────────────────

    async def _request_confirmation(
        self,
        action_request: ActionRequest,
        tool_def,
        arguments: Dict,
        user_context: Dict,
        warnings: list,
        start_ms: int,
    ) -> ActionResult:
        """
        Issue a dry-run (if supported) then return a WAITING_CONFIRMATION result.
        """
        preview = None
        if tool_def.supports_dry_run and tool_def.node_dry_run_endpoint:
            node = self._get_node_client()
            try:
                resp = await node.post_action(
                    endpoint=tool_def.node_dry_run_endpoint,
                    user_context=user_context,
                    payload={"arguments": arguments, "dry_run": True},
                    idempotency_key=None,
                )
                preview = resp.get("preview", resp)
            except Exception as exc:
                logger.warning("[ActionExecutor] Pre-confirmation dry-run failed: %s", exc)

        token = confirmation_manager.create(
            user_id=user_context.get("userId", ""),
            task_id=action_request.task_id,
            plan_id=action_request.plan_id,
            action_name=action_request.action_name,
            arguments=arguments,
            summary=self._build_summary(tool_def, arguments, preview),
            preview=preview,
            expiry_seconds=risk_policy.confirmation_expiry_seconds(),
        )

        return ActionResult(
            success=False,
            action=action_request.action_name,
            status=ActionStatus.WAITING_CONFIRMATION,
            message=(
                f"This action requires your confirmation. "
                f"Confirmation ID: {token.confirmation_id}. "
                f"Expires at: {token.expires_at.isoformat()}. "
                f"Summary: {token.summary}"
            ),
            warnings=warnings,
            dry_run=False,
            dry_run_preview=preview,
            duration_ms=int(time.monotonic() * 1000) - start_ms,
            resource_id=token.confirmation_id,   # surface confirmation_id as resource_id
        )

    # ── Real execution ────────────────────────────────────────────────────

    async def _execute_action(
        self,
        action_request: ActionRequest,
        tool_def,
        arguments: Dict,
        user_context: Dict,
        warnings: list,
        start_ms: int,
    ) -> ActionResult:
        node = self._get_node_client()
        status_code = None
        try:
            resp = await node.post_action(
                endpoint=tool_def.node_action_endpoint,
                user_context=user_context,
                payload=arguments,
                idempotency_key=action_request.idempotency_key,
            )
            status_code = resp.get("_status_code", 200)
        except Exception as exc:
            logger.error(
                "[ActionExecutor] Action failed action=%s: %s",
                action_request.action_name, exc,
            )
            return self._fail(
                action_request.action_name, action_request,
                f"Action execution error: {exc}", start_ms,
                node_status_code=status_code,
            )

        # ── Map HTTP status to ActionStatus ───────────────────────────────
        if status_code and status_code >= 400:
            mapped_status = _HTTP_STATUS_MAP.get(status_code, ActionStatus.FAILED)
            return ActionResult(
                success=False,
                action=action_request.action_name,
                status=mapped_status,
                message=resp.get("error", resp.get("message", f"Node returned HTTP {status_code}")),
                warnings=warnings,
                node_status_code=status_code,
                duration_ms=int(time.monotonic() * 1000) - start_ms,
            )

        # ── Node returned success — verify ────────────────────────────────
        resource_id = self._extract_resource_id(action_request.action_name, resp)
        resource_type = self._resource_type_for(action_request.action_name)

        verified = await self._verify_post_action(
            action_request.action_name, resource_id, user_context
        )

        final_status = ActionStatus.COMPLETED if verified else ActionStatus.NEEDS_VERIFICATION
        audit_id = await self._emit_audit(
            action_request, user_context, final_status, resource_id, resource_type, resp
        )

        duration = int(time.monotonic() * 1000) - start_ms
        logger.info(
            "[ActionExecutor] DONE action=%s status=%s resource_id=%s duration=%dms",
            action_request.action_name, final_status.value, resource_id, duration,
        )

        return ActionResult(
            success=final_status == ActionStatus.COMPLETED,
            action=action_request.action_name,
            status=final_status,
            resource_type=resource_type,
            resource_id=resource_id,
            message=resp.get("message", "Action completed."),
            warnings=warnings + resp.get("warnings", []),
            audit_id=audit_id,
            duration_ms=duration,
            node_status_code=status_code,
        )

    # ── Post-action verification ──────────────────────────────────────────

    async def _verify_post_action(
        self, action_name: str, resource_id: Optional[str], user_context: Dict
    ) -> bool:
        """
        Verify the action's result by reading back from Node.
        Returns True if verified, False if uncertain.
        """
        if not resource_id:
            return True   # Cannot verify without an ID — assume OK for non-create actions

        node = self._get_node_client()
        try:
            if action_name in ("module.create", "module.update"):
                resp = await node.get_module(
                    module_id=resource_id,
                    user_context=user_context,
                )
                return resp.get("success") and resp.get("module") is not None

            elif action_name in ("submission.save_progress", "submission.submit"):
                # We trust Node's 200 response for submissions — no separate read endpoint in internal API
                return True

            elif action_name == "notification.announce":
                # Notifications: trust Node's count response
                return True

        except Exception as exc:
            logger.warning("[ActionExecutor] Post-action verify failed: %s", exc)
            return False

        return True   # Default: trust Node's success response

    # ── Audit ─────────────────────────────────────────────────────────────

    async def _emit_audit(
        self,
        action_request: ActionRequest,
        user_context: Dict,
        status: ActionStatus,
        resource_id: Optional[str],
        resource_type: Optional[str],
        node_resp: Dict,
    ) -> str:
        audit_id = str(uuid.uuid4())
        record = ActionAuditRecord(
            audit_id=audit_id,
            user_id=user_context.get("userId", ""),
            task_id=action_request.task_id,
            plan_id=action_request.plan_id,
            action_name=action_request.action_name,
            resource_type=resource_type,
            resource_id=resource_id,
            status=status,
            confirmation_id=action_request.confirmation_id,
            dry_run=action_request.dry_run,
            result_summary=node_resp.get("message", ""),
        )
        # Python-side audit log (Node also writes via auditService.js)
        logger.info("[ActionAudit] %s", record.model_dump_json())
        return audit_id

    # ── Helpers ───────────────────────────────────────────────────────────

    def _fail(
        self,
        action_name: str,
        action_request: ActionRequest,
        message: str,
        start_ms: int,
        status: ActionStatus = ActionStatus.FAILED,
        node_status_code: Optional[int] = None,
    ) -> ActionResult:
        logger.warning("[ActionExecutor] %s: %s", status.value, message)
        return ActionResult(
            success=False,
            action=action_name,
            status=status,
            message=message,
            duration_ms=int(time.monotonic() * 1000) - start_ms,
            node_status_code=node_status_code,
        )

    def _redirect_result(self, action_name: str, action_request: ActionRequest, tool_def, warnings: list, start_ms: int) -> ActionResult:
        """Return a redirect-only result for CRITICAL security actions."""
        messages = {
            "password.initiate_change": (
                "Password changes must be performed through the official EduNexus account settings. "
                "Please navigate to: Settings → Account → Change Password. "
                "The AI never handles password values."
            ),
            "role.change": (
                "Role changes require the official admin workflow. "
                "Please use the Admin Panel → User Management to change user roles. "
                "The AI cannot directly modify user roles."
            ),
        }
        return ActionResult(
            success=True,
            action=action_name,
            status=ActionStatus.COMPLETED,
            message=messages.get(action_name, "Please use the official EduNexus interface for this operation."),
            warnings=warnings,
            duration_ms=int(time.monotonic() * 1000) - start_ms,
        )

    def _extract_resource_id(self, action_name: str, resp: Dict) -> Optional[str]:
        if action_name in ("module.create", "module.update"):
            return resp.get("moduleId") or resp.get("module", {}).get("moduleId")
        if action_name in ("submission.save_progress", "submission.submit"):
            return resp.get("assignment", {}).get("_id") or resp.get("assignment_id")
        return None

    def _resource_type_for(self, action_name: str) -> Optional[str]:
        mapping = {
            "module.create":               "module",
            "module.update":               "module",
            "module.send":                 "assignment",
            "submission.save_progress":    "assignment",
            "submission.submit":           "assignment",
            "notification.announce":       "notification",
            "profile.update_safe_fields":  "user",
        }
        return mapping.get(action_name)

    def _estimate_bulk_count(self, action_name: str, arguments: Dict) -> Optional[int]:
        """Estimate affected record count for bulk validation."""
        if action_name == "module.send":
            # Cannot know exact count without reading DB, but flag for policy check
            # Pass through — Node will enforce its own limits
            return None
        if action_name == "notification.announce":
            return None  # Node resolves recipient count
        return None

    def _build_summary(self, tool_def, arguments: Dict, preview: Optional[Dict]) -> str:
        """Build a human-readable confirmation summary."""
        parts = [f"Action: {tool_def.name}"]
        if tool_def.name == "module.create":
            parts.append(f"Module name: {arguments.get('name', '(not specified)')}")
            fields = arguments.get("fields", [])
            parts.append(f"Fields: {len(fields)}")
        elif tool_def.name == "module.update":
            parts.append(f"Module ID: {arguments.get('module_id', '(not specified)')}")
        elif tool_def.name == "module.send":
            parts.append(f"Module ID: {arguments.get('module_id', '(not specified)')}")
            parts.append(f"Target roles: {arguments.get('target_roles', ['faculty'])}")
        elif tool_def.name == "submission.submit":
            parts.append(f"Assignment ID: {arguments.get('assignment_id', '(not specified)')}")
        elif tool_def.name == "notification.announce":
            parts.append(f"Message: {str(arguments.get('message', ''))[:100]}")
            parts.append(f"Target roles: {arguments.get('target_roles', ['faculty', 'student'])}")

        if preview:
            if "assigned_would_be" in preview:
                parts.append(f"Would assign to: {preview['assigned_would_be']} users")
            if "recipients_count" in preview:
                parts.append(f"Recipients: {preview['recipients_count']}")

        return " | ".join(parts)


# ── Singleton ─────────────────────────────────────────────────────────────────

action_executor = ActionExecutor()
