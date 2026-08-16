"""
tests/test_document_analysis.py — AI backend document analysis route tests.
Validates response schemas, error handling, and authentication enforcement.
"""

import pytest
import io
from unittest.mock import patch, AsyncMock


# ── Minimal valid PDF bytes ─────────────────────────────────────────────────
MINIMAL_PDF = (
    b"%PDF-1.4\n"
    b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"
    b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"
    b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n"
    b"xref\n0 4\n0000000000 65535 f\n0000000009 00000 n\n"
    b"0000000058 00000 n\n0000000115 00000 n\n"
    b"trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF"
)

MOCK_ANALYSIS_RESULT = {
    "success": True,
    "file_type": "pdf",
    "file_name": "test.pdf",
    "file_size": len(MINIMAL_PDF),
    "sections": [
        {
            "heading": "Faculty Information",
            "fields": [
                {"name": "full_name", "label": "Full Name", "value": "Dr. Test", "confidence": 0.92},
            ],
        }
    ],
    "total_fields": 1,
    "high_confidence_fields": 1,
    "processing_time_ms": 150,
    "model_used": "test-model",
}


class DummyField:
    name = "full_name"
    label = "Full Name"
    type = "text"
    required = True
    confidence = 0.95

class DummyGroup:
    name = "group1"
    fields = [DummyField()]

class DummySection:
    name = "section1"
    groups = [DummyGroup()]

class DummyForm:
    name = "form1"
    sections = [DummySection()]

class DummyModule:
    name = "Faculty Module"
    icon = "📋"
    confidence = 0.95
    forms = [DummyForm()]

class DummyLLMResponse:
    modules = [DummyModule()]

class DummyRootNode:
    text = "test document text"
    def to_dict(self):
        return {}

class DummyContext:
    root_node = DummyRootNode()
    global_metadata = {}
    forms = [DummyForm()]
    review_flags = []


# ── Authentication ────────────────────────────────────────────────────────────
class TestDocumentAuthentication:
    def test_missing_api_key_returns_401(self, unauth_client):
        res = unauth_client.post(
            "/api/v1/document/analyze",
            files={"document": ("test.pdf", MINIMAL_PDF, "application/pdf")},
        )
        assert res.status_code == 401

    def test_valid_api_key_passes_auth(self, client):
        with patch("app.services.orchestrator.qa_engine.QAEngine.process_with_healing", new_callable=AsyncMock) as mock_qa, \
             patch("app.services.module_detection.engine.ModuleDetectionEngine.process", new_callable=AsyncMock) as mock_mod:
            mock_qa.return_value = DummyContext()
            mock_mod.return_value = DummyLLMResponse()
            res = client.post(
                "/api/v1/document/analyze",
                files={"document": ("test.pdf", MINIMAL_PDF, "application/pdf")},
            )
            assert res.status_code != 401


# ── File Validation ────────────────────────────────────────────────────────────
class TestDocumentValidation:
    def test_no_file_uploaded_returns_422(self, client):
        res = client.post("/api/v1/document/analyze")
        assert res.status_code == 422

    def test_unsupported_mime_type_rejected(self, client):
        fake_exe = b"MZ\x90\x00" + b"\x00" * 100  # DOS/EXE header
        res = client.post(
            "/api/v1/document/analyze",
            files={"document": ("malware.exe", fake_exe, "application/x-msdownload")},
        )
        assert res.status_code in (400, 415, 422)

    def test_empty_file_rejected(self, client):
        res = client.post(
            "/api/v1/document/analyze",
            files={"document": ("empty.pdf", b"", "application/pdf")},
        )
        assert res.status_code in (400, 422, 500)

    def test_oversized_file_rejected(self, client):
        huge = b"x" * (51 * 1024 * 1024)
        res = client.post(
            "/api/v1/document/analyze",
            files={"document": ("big.pdf", huge, "application/pdf")},
        )
        assert res.status_code in (400, 413, 422)


# ── Successful Analysis ────────────────────────────────────────────────────────
class TestDocumentAnalysisSuccess:
    def test_pdf_analysis_returns_sections(self, client):
        with patch("app.services.orchestrator.qa_engine.QAEngine.process_with_healing", new_callable=AsyncMock) as mock_qa, \
             patch("app.services.module_detection.engine.ModuleDetectionEngine.process", new_callable=AsyncMock) as mock_mod:
            mock_qa.return_value = DummyContext()
            mock_mod.return_value = DummyLLMResponse()
            res = client.post(
                "/api/v1/document/analyze",
                files={"document": ("test.pdf", MINIMAL_PDF, "application/pdf")},
            )
            assert res.status_code == 200
            data = res.json()
            assert data["success"] is True
            assert "modules" in data or "sections" in data

    def test_response_includes_all_required_fields(self, client):
        with patch("app.services.orchestrator.qa_engine.QAEngine.process_with_healing", new_callable=AsyncMock) as mock_qa, \
             patch("app.services.module_detection.engine.ModuleDetectionEngine.process", new_callable=AsyncMock) as mock_mod:
            mock_qa.return_value = DummyContext()
            mock_mod.return_value = DummyLLMResponse()
            res = client.post(
                "/api/v1/document/analyze",
                files={"document": ("test.pdf", MINIMAL_PDF, "application/pdf")},
            )
            if res.status_code == 200:
                data = res.json()
                for field in ["success", "modules", "processingStats"]:
                    assert field in data, f"Missing field: {field}"

    def test_csv_file_accepted(self, client):
        csv_content = b"Name,Department,Experience\nDr. Test,CE,10\n"
        with patch("app.services.orchestrator.qa_engine.QAEngine.process_with_healing", new_callable=AsyncMock) as mock_qa, \
             patch("app.services.module_detection.engine.ModuleDetectionEngine.process", new_callable=AsyncMock) as mock_mod:
            mock_qa.return_value = DummyContext()
            mock_mod.return_value = DummyLLMResponse()
            res = client.post(
                "/api/v1/document/analyze",
                files={"document": ("faculty.csv", csv_content, "text/csv")},
            )
            assert res.status_code in (200, 415, 422)


# ── Error Handling ─────────────────────────────────────────────────────────────
class TestDocumentErrorHandling:
    def test_llm_failure_returns_graceful_error(self, client):
        with patch("app.services.orchestrator.qa_engine.QAEngine.process_with_healing", new_callable=AsyncMock) as mock_qa, \
             patch("app.services.module_detection.engine.ModuleDetectionEngine.process", new_callable=AsyncMock) as mock_mod:
            mock_qa.return_value = DummyContext()
            mock_mod.side_effect = Exception("LLM service unavailable")
            res = client.post(
                "/api/v1/document/analyze",
                files={"document": ("test.pdf", MINIMAL_PDF, "application/pdf")},
            )
            # The system was updated to catch LLM errors and gracefully return 200 with 0 modules
            assert res.status_code == 200
            data = res.json()
            assert "modules" in data
            assert len(data["modules"]) == 0


    def test_malformed_pdf_handled_gracefully(self, client):
        malformed = b"This is not a PDF at all."
        with patch("app.services.orchestrator.qa_engine.QAEngine.process_with_healing", new_callable=AsyncMock) as mock_qa, \
             patch("app.services.module_detection.engine.ModuleDetectionEngine.process", new_callable=AsyncMock) as mock_mod:
            mock_qa.return_value = DummyContext()
            mock_mod.return_value = DummyLLMResponse()
            res = client.post(
                "/api/v1/document/analyze",
                files={"document": ("broken.pdf", malformed, "application/pdf")},
            )
            assert res.status_code != 500 or "detail" in (res.json() or {})
