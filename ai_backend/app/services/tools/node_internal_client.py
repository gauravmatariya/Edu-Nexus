"""
app/services/tools/node_internal_client.py — Step 8: Node Internal Client

A thin async HTTP client for calling Node.js internal AI action endpoints.

Security invariants:
- The INTERNAL_API_SECRET is injected per-call; never stored in payloads.
- user_context (userId, role) comes from the authenticated session — the
  Python layer does NOT trust self-reported identity.
- All writes are idempotency-keyed to prevent duplicate operations from retries.

Endpoints live under /internal/ai/action/* and require the shared secret.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, Optional

import httpx

from app.core.config import settings

logger = logging.getLogger("ai_backend.tools.node_internal_client")

# Internal endpoint base URL (configurable via env)
_NODE_BASE_URL = getattr(settings, "NODE_BACKEND_URL", "http://localhost:5000")
_INTERNAL_SECRET = getattr(settings, "INTERNAL_API_SECRET", "")
_TIMEOUT = getattr(settings, "AGENT_ACTION_TIMEOUT_S", 15.0)


class NodeInternalClient:
    """
    Async HTTP client for the Node.js internal AI action API.

    All methods are async. Responses include an injected `_status_code`
    field so callers can map HTTP codes to ActionStatus without inspecting
    exception types.
    """

    def __init__(self, base_url: str = _NODE_BASE_URL, secret: str = _INTERNAL_SECRET) -> None:
        self._base_url = base_url.rstrip("/")
        self._secret = secret
        self._client: Optional[httpx.AsyncClient] = None

    # ── HTTP client lifecycle ──────────────────────────────────────────────────

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=self._base_url,
                timeout=_TIMEOUT,
                headers={
                    "Content-Type": "application/json",
                    "X-Internal-Secret": self._secret,
                },
            )
        return self._client

    async def close(self) -> None:
        if self._client and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    # ── Core action method ────────────────────────────────────────────────────

    async def post_action(
        self,
        endpoint: str,
        user_context: Dict[str, Any],
        payload: Dict[str, Any],
        idempotency_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        POST to a Node internal action endpoint.

        Returns a dict containing Node's JSON response plus an injected
        `_status_code` key so callers can switch on HTTP status without
        raising exceptions.

        Args:
            endpoint:        Path such as '/internal/ai/action/module/create'
            user_context:    { userId, role, ... } — injected into the body
            payload:         Action-specific arguments
            idempotency_key: Optional unique key; auto-generated if None

        Returns:
            dict: Node JSON response + '_status_code'
        """
        if not idempotency_key:
            idempotency_key = str(uuid.uuid4())

        body = {
            "userId":          user_context.get("userId", ""),
            "role":            user_context.get("role", ""),
            "instituteName":   user_context.get("instituteName", ""),
            "idempotencyKey":  idempotency_key,
            **payload,
        }

        url = endpoint if endpoint.startswith("/") else f"/{endpoint}"
        client = self._get_client()

        logger.debug(
            "[NodeInternalClient] POST %s user=%s idempotency=%s",
            url, body["userId"], idempotency_key,
        )

        try:
            response = await client.post(url, json=body)
            data: Dict[str, Any] = {}
            try:
                data = response.json()
            except Exception:
                data = {"raw": response.text}
            data["_status_code"] = response.status_code
            return data

        except httpx.TimeoutException as exc:
            logger.error("[NodeInternalClient] Timeout on %s: %s", url, exc)
            return {
                "_status_code": 504,
                "error": f"Node backend timed out after {_TIMEOUT}s",
                "endpoint": url,
            }
        except httpx.ConnectError as exc:
            logger.error("[NodeInternalClient] Connection error on %s: %s", url, exc)
            return {
                "_status_code": 503,
                "error": "Cannot connect to Node backend",
                "endpoint": url,
            }
        except Exception as exc:
            logger.exception("[NodeInternalClient] Unexpected error on %s: %s", url, exc)
            return {
                "_status_code": 500,
                "error": str(exc),
                "endpoint": url,
            }

    # ── Health check ──────────────────────────────────────────────────────────

    async def ping(self) -> bool:
        """Check whether the Node backend is reachable."""
        try:
            client = self._get_client()
            resp = await client.get("/internal/ai/health")
            return resp.status_code == 200
        except Exception:
            return False


# ── Module-level singleton ─────────────────────────────────────────────────────
node_internal_client = NodeInternalClient()
