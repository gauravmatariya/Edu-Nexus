import time
import logging
from io import BytesIO
from typing import Dict, Any, Optional

from app.db.connection import get_db
from app.services.orchestrator.audit import AuditManager, StageAuditRecord
from app.services.orchestrator.validation import (
    MultiStageValidator,
    OrchestratorValidationException,
)
from app.services.orchestrator.qa_engine import QAEngine

# Import engines from other phases
from app.services.autofill.engine import SmartAutoFillEngine
from app.schemas.autofill_schemas import AutoFillRequest
from app.services.export.engine import IntelligentExportEngine
from app.schemas.export_schemas import ExportRequest

logger = logging.getLogger("ai_backend.orchestrator.engine")


class EnterpriseAIOrchestrator:
    """
    The Central Control Engine for EduNexus AI Manager.
    Supervises the entire lifecycle: Upload → Pipeline → AutoFill → Export.
    Enforces strict validation between every single stage.
    """

    @classmethod
    async def process_document(
        cls,
        file_stream: BytesIO,
        filename: str,
        mime_type: str,
        size: int,
        user_id: str,
        institute_id: str,
        department: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Orchestrates the complete Phase 1-8 workflow.
        """
        db = get_db()
        audit_manager = AuditManager(db)

        # 1. Initialize Audit Log
        audit = await audit_manager.initialize_log(user_id, institute_id, filename)

        try:
            # ════ STAGE 1: Document Upload & Validation ════
            start_ms = time.time() * 1000
            MultiStageValidator.validate_document_upload(
                file_stream, filename, mime_type, size
            )
            await audit_manager.log_stage(
                audit,
                StageAuditRecord(
                    stage_name="Document_Validation",
                    status="success",
                    duration_ms=(time.time() * 1000) - start_ms,
                ),
            )

            # ════ STAGE 2: Pipeline Processing with QA Self-Healing ════
            start_ms = time.time() * 1000
            context = await QAEngine.process_with_healing(
                file_stream, filename, mime_type, size
            )

            human_review = QAEngine.requires_human_review(context)
            status = "human_review_required" if human_review else "success"

            await audit_manager.log_stage(
                audit,
                StageAuditRecord(
                    stage_name="Document_Intelligence_Pipeline",
                    status=status,
                    duration_ms=(time.time() * 1000) - start_ms,
                    metadata={"fields_detected": len(context.fields)},
                ),
            )

            if human_review:
                # We stop the automated flow here and wait for admin
                await audit_manager.finalize_log(audit, status="human_review_required")
                return {
                    "success": True,
                    "status": "human_review_required",
                    "audit_id": audit.audit_id,
                    "context": (
                        context.to_dict()
                        if hasattr(context, "to_dict")
                        else str(context)
                    ),
                }

            # ════ STAGE 3: Auto Fill Engine ════
            start_ms = time.time() * 1000
            autofill_req = AutoFillRequest(
                module_id=f"mod_{int(time.time())}",
                user_id=user_id,
                institute_id=institute_id,
                department=department,
                fields=context.fields,
            )
            autofill_resp = await SmartAutoFillEngine.process(autofill_req)
            MultiStageValidator.validate_autofill_response(autofill_resp)

            await audit_manager.log_stage(
                audit,
                StageAuditRecord(
                    stage_name="Enterprise_AutoFill",
                    status="success",
                    duration_ms=(time.time() * 1000) - start_ms,
                    metadata=autofill_resp.stats,
                ),
            )

            # ════ STAGE 4: Intelligent Export Engine ════
            start_ms = time.time() * 1000
            export_req = ExportRequest(
                user_id=user_id,
                institute_id=institute_id,
                original_document_id=filename,
                module_data=autofill_resp.module,
            )

            # Reset stream for export
            file_stream.seek(0)
            export_resp = await IntelligentExportEngine.process(
                export_req, file_stream, filename
            )
            MultiStageValidator.validate_export_response(export_resp)

            await audit_manager.log_stage(
                audit,
                StageAuditRecord(
                    stage_name="Intelligent_Export",
                    status="success",
                    duration_ms=(time.time() * 1000) - start_ms,
                ),
            )

            # ════ Finalize Success ════
            await audit_manager.finalize_log(
                audit, status="completed", confidence=autofill_resp.module.confidence
            )

            return {
                "success": True,
                "status": "completed",
                "audit_id": audit.audit_id,
                "autofill_stats": autofill_resp.stats,
                "export_url": export_resp.download_url,
            }

        except OrchestratorValidationException as val_err:
            # Managed validation failure
            logger.error(f"Orchestrator Validation Failed: {str(val_err)}")
            await audit_manager.log_stage(
                audit,
                StageAuditRecord(
                    stage_name=val_err.stage,
                    status="validation_failed",
                    duration_ms=0,
                    errors=[val_err.message],
                ),
            )
            await audit_manager.finalize_log(
                audit, status="failed", errors=[val_err.message]
            )
            raise val_err

        except Exception as e:
            # Unhandled crash
            logger.error(f"Orchestrator Fatal Error: {str(e)}", exc_info=True)
            await audit_manager.finalize_log(audit, status="failed", errors=[str(e)])
            raise Exception(f"AI Orchestrator failed: {str(e)}")
