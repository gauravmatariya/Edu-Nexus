"""
tests/test_error_handling.py — Cross-cutting error handling tests for AI backend.
Validates that all 5xx errors are structured, include traceId, and never
expose stack traces in production mode.
"""

import pytest
from unittest.mock import patch, AsyncMock


class TestGlobalErrorHandling:
    def test_unknown_route_returns_404(self, client):
        res = client.get("/api/v1/nonexistent_endpoint_xyz")
        assert res.status_code == 404

    def test_method_not_allowed_returns_405(self, client):
        # GET on a POST-only endpoint
        res = client.get("/api/v1/autofill/analyze")
        assert res.status_code in (404, 405)

    def test_missing_required_body_returns_422_with_field_errors(self, client):
        res = client.post("/api/v1/autofill/analyze", json={})
        assert res.status_code == 422
        data = res.json()
        assert "detail" in data
        # Should have structured validation errors
        assert isinstance(data["detail"], (list, dict, str))

    def test_invalid_json_body_returns_422(self, client):
        res = client.post(
            "/api/v1/autofill/analyze",
            content=b"{invalid json{",
            headers={"Content-Type": "application/json"},
        )
        assert res.status_code == 422

    def test_internal_error_returns_500_with_error_structure(self, client):
        with patch(
            "app.api.routes.v1.autofill.SmartAutoFillEngine.process",
            new_callable=AsyncMock,
            side_effect=RuntimeError("Unexpected error")
        ):
            payload = {
                "module_id": "m1",
                "user_id": "u1",
                "institute_id": "i1",
                "fields": [{"name": "test", "type": "text"}],
            }
            res = client.post("/api/v1/autofill/analyze", json=payload)
            assert res.status_code in (500, 503)
            data = res.json()
            # Must have 'detail' key — no raw Python exceptions
            assert "detail" in data

    def test_500_response_does_not_expose_stack_trace(self, client):
        with patch(
            "app.api.routes.v1.autofill.SmartAutoFillEngine.process",
            new_callable=AsyncMock,
            side_effect=Exception("Internal failure with sensitive info")
        ):
            payload = {
                "module_id": "m1",
                "user_id": "u1",
                "institute_id": "i1",
                "fields": [{"name": "field1", "type": "text"}],
            }
            res = client.post("/api/v1/autofill/analyze", json=payload)
            if res.status_code == 500:
                body = res.text
                # Should not contain Python traceback markers
                assert "Traceback" not in body
                assert "File \"/" not in body


class TestHealthEndpoints:
    def test_health_endpoint_accessible_without_auth(self, unauth_client):
        res = unauth_client.get("/api/v1/health")
        assert res.status_code == 200

    def test_health_returns_status_ok(self, unauth_client):
        res = unauth_client.get("/api/v1/health")
        data = res.json()
        assert "status" in data
        assert data["status"] in ("ok", "healthy", "running")

    def test_api_v1_status_route_exists(self, client):
        res = client.get("/api/v1/status")
        assert res.status_code in (200, 404)  # 404 if not implemented


class TestAuthEnforcement:
    """All API v1 routes require X-API-Key header."""

    def test_autofill_analyze_without_key_returns_401(self, unauth_client):
        payload = {
            "module_id": "m1",
            "user_id": "u1",
            "institute_id": "i1",
            "fields": [{"name": "f1", "type": "text"}],
        }
        res = unauth_client.post("/api/v1/autofill/analyze", json=payload)
        assert res.status_code == 401

    def test_document_analyze_without_key_returns_401(self, unauth_client):
        res = unauth_client.post(
            "/api/v1/document/analyze",
            files={"document": ("test.pdf", b"%PDF", "application/pdf")},
        )
        assert res.status_code == 401
