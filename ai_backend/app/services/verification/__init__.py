"""
app/services/verification/__init__.py — Step 10: Verification Package

Exports all public types and singletons for the verification system.
"""

from app.services.verification.models import (
    # Status enums
    VerificationStatus,
    TaskFinalStatus,
    ErrorCategory,
    ClaimLevel,
    RetryDecision,
    EvidenceSource,
    EvidenceReliability,
    VerificationType,
    RepairStrategy,

    # Data models
    VerificationEvidence,
    VerificationCheck,
    VerificationResult,
    ClaimRecord,
    ClaimEvidenceMap,
    TaskCheckpoint,
    CheckpointStatus,
    RepairAttempt,
    ArtifactValidationResult,
    NumericVerificationTrace,
    GroundingGateResult,
)

from app.services.verification.engine import verification_engine, VerificationEngine
from app.services.verification.evidence import evidence_builder, evidence_hierarchy
from app.services.verification.claim_extractor import claim_extractor
from app.services.verification.grounding_gate import response_grounding_gate
from app.services.verification.repair_planner import repair_planner
from app.services.verification.reconciliation import reconciliation_engine
from app.services.verification.retry_executor import retry_executor
from app.services.verification.checkpoint_manager import checkpoint_manager
from app.services.verification.artifact_validator import artifact_validator
from app.services.verification.numeric_verifier import numeric_verifier

__all__ = [
    # Enums
    "VerificationStatus", "TaskFinalStatus", "ErrorCategory", "ClaimLevel",
    "RetryDecision", "EvidenceSource", "EvidenceReliability", "VerificationType",
    "RepairStrategy", "CheckpointStatus",
    # Models
    "VerificationEvidence", "VerificationCheck", "VerificationResult",
    "ClaimRecord", "ClaimEvidenceMap", "TaskCheckpoint", "RepairAttempt",
    "ArtifactValidationResult", "NumericVerificationTrace", "GroundingGateResult",
    # Singletons
    "verification_engine", "evidence_builder", "evidence_hierarchy",
    "claim_extractor", "response_grounding_gate", "repair_planner",
    "reconciliation_engine", "retry_executor", "checkpoint_manager",
    "artifact_validator", "numeric_verifier",
    # Classes
    "VerificationEngine",
]
