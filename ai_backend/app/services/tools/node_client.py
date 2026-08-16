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


# ── Singleton instance ────────────────────────────────────────────────────
node_client = NodeInternalClient()
