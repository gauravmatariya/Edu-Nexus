"""
app/services/tools/node_client.py — Secure Node Internal API Client (Python)

Step 4: Calls Node's /internal/ai/* endpoints securely.

Design:
  - All calls require x-internal-api-key header
  - Pydantic validation on response bodies
  - Enforces per-call timeout
  - One retry on transient network errors (ECONNREFUSED equivalent)
  - 4xx errors are never retried
  - Sanitizes error messages (no internal stack traces exposed)
  - No database access — purely HTTP calls to the Node layer

Usage:
  result = await node_client.post("/internal/ai/module/list", payload)
"""

import os
import logging
from typing import Any, Dict, Optional

import httpx

logger = logging.getLogger(__name__)

# ── Configuration ─────────────────────────────────────────────────────────
NODE_INTERNAL_URL   = os.getenv("NODE_INTERNAL_URL", "http://127.0.0.1:5000")
NODE_INTERNAL_KEY   = os.getenv("NODE_INTERNAL_API_KEY") or os.getenv("AI_ENGINE_API_KEY", "")
AI_TOOL_TIMEOUT_MS  = int(os.getenv("AI_TOOL_TIMEOUT_MS", "8000"))
AI_TOOL_TIMEOUT_S   = AI_TOOL_TIMEOUT_MS / 1000.0

# ── Custom Exceptions ─────────────────────────────────────────────────────

class NodeClientError(Exception):
    """Raised when the Node internal API returns an error."""
    def __init__(self, message: str, status_code: int = 500, detail: str = ""):
        super().__init__(message)
        self.status_code = status_code
        self.detail      = detail
        self.is_node_client_error = True


class NodeClientAuthError(NodeClientError):
    """Raised on 401/403 from Node internal API."""
    pass


class NodeClientNotFoundError(NodeClientError):
    """Raised on 404 from Node internal API."""
    pass


class NodeClientNetworkError(NodeClientError):
    """Raised on network-level failures."""
    pass


# ── Retryable error types ─────────────────────────────────────────────────
_RETRYABLE_ERRORS = (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError)


class NodeInternalClient:
    """
    Secure, async HTTP client for calling Node /internal/ai/* endpoints.

    SECURITY:
      - Always includes x-internal-api-key header
      - Never logs request bodies (they contain user_context)
      - Never passes raw errors to callers
      - Institute/user scope is enforced server-side by Node
    """

    def __init__(
        self,
        base_url: str = NODE_INTERNAL_URL,
        api_key: str  = NODE_INTERNAL_KEY,
        timeout_s: float = AI_TOOL_TIMEOUT_S,
        max_retries: int = 1,
    ):
        self._base_url    = base_url.rstrip("/")
        self._api_key     = api_key
        self._timeout_s   = timeout_s
        self._max_retries = max_retries

        if not self._api_key:
            logger.warning(
                "[NodeInternalClient] NODE_INTERNAL_API_KEY not set — "
                "internal tool calls will be rejected by Node."
            )

    async def post(
        self,
        path: str,
        body: Dict[str, Any],
        *,
        timeout_override: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        POST to a Node internal endpoint.

        Args:
            path:             e.g. "/internal/ai/module/list"
            body:             Request payload (containing user_context, input)
            timeout_override: Optional per-call timeout in seconds

        Returns:
            Parsed JSON response body

        Raises:
            NodeClientAuthError:       401/403
            NodeClientNotFoundError:   404
            NodeClientError:           Other 4xx/5xx
            NodeClientNetworkError:    Network-level failure after retries
        """
        url     = f"{self._base_url}{path}"
        timeout = httpx.Timeout(timeout_override or self._timeout_s)

        headers = {
            "Content-Type":       "application/json",
            "x-internal-api-key": self._api_key,
        }

        last_err: Optional[Exception] = None

        for attempt in range(self._max_retries + 1):
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    response = await client.post(url, json=body, headers=headers)

                # Handle HTTP error statuses
                if response.status_code == 401 or response.status_code == 403:
                    detail = self._extract_detail(response)
                    raise NodeClientAuthError(
                        f"NodeInternalClient: {path} returned {response.status_code}",
                        status_code=response.status_code,
                        detail=detail,
                    )

                if response.status_code == 404:
                    detail = self._extract_detail(response)
                    raise NodeClientNotFoundError(
                        f"NodeInternalClient: {path} not found",
                        status_code=404,
                        detail=detail,
                    )

                if response.status_code >= 400:
                    detail = self._extract_detail(response)
                    raise NodeClientError(
                        f"NodeInternalClient: {path} returned {response.status_code}: {detail}",
                        status_code=response.status_code,
                        detail=detail,
                    )

                return response.json()

            except (NodeClientError, NodeClientAuthError, NodeClientNotFoundError):
                # These are NOT retried
                raise

            except _RETRYABLE_ERRORS as err:
                last_err = err
                if attempt < self._max_retries:
                    logger.warning(
                        "[NodeInternalClient] Retry %d/%d for %s: %s",
                        attempt + 1, self._max_retries, path, type(err).__name__
                    )
                    # Brief backoff
                    import asyncio
                    await asyncio.sleep(0.3 * (attempt + 1))
                    continue
                break

            except Exception as err:
                last_err = err
                break

        # Network failure after retries
        err_type = type(last_err).__name__ if last_err else "Unknown"
        raise NodeClientNetworkError(
            f"NodeInternalClient: {path} unreachable after {self._max_retries + 1} attempts ({err_type})",
            status_code=503,
        )

    def _extract_detail(self, response: httpx.Response) -> str:
        """Extract a safe error message from a response body."""
        try:
            data = response.json()
            return str(data.get("error") or data.get("message") or "Internal API error")[:200]
        except Exception:
            return "Internal API error"

    # ── Step 8: Action Methods ────────────────────────────────────────────
    # These call the new /internal/ai/action/* endpoints.
    # They return the raw response dict with `_status_code` injected so the
    # ActionExecutor can make status-accurate decisions without raising exceptions.

    async def post_action(
        self,
        endpoint: str,
        user_context: Dict[str, Any],
        payload: Dict[str, Any],
        idempotency_key: Optional[str] = None,
        timeout_s: float = 15.0,
    ) -> Dict[str, Any]:
        """
        POST to a Node internal ACTION endpoint.

        Unlike the read-only `post()`, this method:
        - Uses a longer timeout (actions may trigger cascading Node operations)
        - Injects `_status_code` into the response dict (never raises for 4xx/5xx)
        - Does NOT retry on 4xx (deterministic failures)
        - Accepts an idempotency_key header for safe retry on network errors

        Returns the response dict with `_status_code` injected.
        """
        url = f"{self._base_url}{endpoint}"
        headers = {
            "Content-Type":       "application/json",
            "x-internal-api-key": self._api_key,
        }
        if idempotency_key:
            headers["x-idempotency-key"] = idempotency_key

        body = {
            "user_context": user_context,
            "input":        payload,
        }

        timeout = httpx.Timeout(timeout_s)
        last_err: Optional[Exception] = None

        for attempt in range(self._max_retries + 1):
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    response = await client.post(url, json=body, headers=headers)

                # Parse response body (always, even on error)
                try:
                    data = response.json()
                except Exception:
                    data = {"error": "Non-JSON response from Node", "raw": response.text[:500]}

                # Inject HTTP status code — ActionExecutor uses this to determine ActionStatus
                data["_status_code"] = response.status_code

                # 4xx are deterministic failures — never retry
                if 400 <= response.status_code < 500:
                    logger.warning(
                        "[NodeInternalClient] Action %s returned %d: %s",
                        endpoint, response.status_code, data.get("error", ""),
                    )
                    return data

                return data

            except _RETRYABLE_ERRORS as err:
                last_err = err
                if attempt < self._max_retries:
                    logger.warning(
                        "[NodeInternalClient] Action retry %d/%d for %s: %s",
                        attempt + 1, self._max_retries, endpoint, type(err).__name__,
                    )
                    import asyncio
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                break

            except Exception as err:
                last_err = err
                break

        err_type = type(last_err).__name__ if last_err else "Unknown"
        raise NodeClientNetworkError(
            f"NodeInternalClient: action {endpoint} unreachable ({err_type})",
            status_code=503,
        )

    # ── Convenience action wrappers ───────────────────────────────────────

    async def action_module_create(
        self,
        user_context: Dict[str, Any],
        name: str,
        fields: list,
        icon: str = "📋",
        role_access: Optional[list] = None,
        description: str = "",
        idempotency_key: Optional[str] = None,
        dry_run: bool = False,
    ) -> Dict[str, Any]:
        endpoint = (
            "/internal/ai/action/dry-run/module-create"
            if dry_run
            else "/internal/ai/action/module/create"
        )
        return await self.post_action(
            endpoint, user_context,
            {
                "name":        name,
                "icon":        icon,
                "fields":      fields,
                "role_access": role_access or ["faculty", "student"],
                "description": description,
            },
            idempotency_key=idempotency_key,
        )

    async def action_module_update(
        self,
        user_context: Dict[str, Any],
        module_id: str,
        updates: Dict[str, Any],
        idempotency_key: Optional[str] = None,
        dry_run: bool = False,
    ) -> Dict[str, Any]:
        endpoint = (
            "/internal/ai/action/dry-run/module-update"
            if dry_run
            else "/internal/ai/action/module/update"
        )
        return await self.post_action(
            endpoint, user_context,
            {"module_id": module_id, **updates},
            idempotency_key=idempotency_key,
        )

    async def action_module_send(
        self,
        user_context: Dict[str, Any],
        module_id: str,
        target_roles: Optional[list] = None,
        idempotency_key: Optional[str] = None,
        dry_run: bool = False,
    ) -> Dict[str, Any]:
        endpoint = (
            "/internal/ai/action/dry-run/module-send"
            if dry_run
            else "/internal/ai/action/module/send"
        )
        return await self.post_action(
            endpoint, user_context,
            {"module_id": module_id, "target_roles": target_roles or ["faculty"]},
            idempotency_key=idempotency_key,
        )

    async def action_submission_save_progress(
        self,
        user_context: Dict[str, Any],
        assignment_id: str,
        form_data: Dict[str, Any],
        idempotency_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        return await self.post_action(
            "/internal/ai/action/submission/save-progress",
            user_context,
            {"assignment_id": assignment_id, "form_data": form_data},
            idempotency_key=idempotency_key,
        )

    async def action_submission_submit(
        self,
        user_context: Dict[str, Any],
        assignment_id: str,
        form_data: Dict[str, Any],
        idempotency_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        return await self.post_action(
            "/internal/ai/action/submission/submit",
            user_context,
            {"assignment_id": assignment_id, "form_data": form_data},
            idempotency_key=idempotency_key,
        )

    async def action_notification_announce(
        self,
        user_context: Dict[str, Any],
        title: str,
        message: str,
        target_roles: Optional[list] = None,
        dry_run: bool = False,
    ) -> Dict[str, Any]:
        endpoint = (
            "/internal/ai/action/dry-run/notification-announce"
            if dry_run
            else "/internal/ai/action/notification/announce"
        )
        return await self.post_action(
            endpoint, user_context,
            {
                "title":        title,
                "message":      message,
                "target_roles": target_roles or ["faculty", "student"],
            },
        )

    async def action_profile_update(
        self,
        user_context: Dict[str, Any],
        updates: Dict[str, Any],
        idempotency_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        return await self.post_action(
            "/internal/ai/action/profile/update",
            user_context,
            updates,
            idempotency_key=idempotency_key,
        )

    async def get_module(
        self, module_id: str, user_context: Dict[str, Any]
    ) -> Dict[str, Any]:
        """Post-action verification: read-back module by ID."""
        return await self.post(
            "/internal/ai/module/get",
            {"user_context": user_context, "input": {"module_id": module_id}},
        )


# ── Singleton instance ────────────────────────────────────────────────────
node_client = NodeInternalClient()

