"""
app/services/verification/evidence.py — Step 10: Evidence Builder & Hierarchy

RULE: Evidence is never fabricated.
Every piece of evidence must trace to a real system call, DB query,
file inspection, or Python computation.

Two components:
  EvidenceBuilder — wraps raw data into typed VerificationEvidence records
  EvidenceHierarchy — resolves conflicts when multiple sources disagree
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.services.verification.models import (
    VerificationEvidence,
    EvidenceSource,
    EvidenceReliability,
    EVIDENCE_AUTHORITY,
)

logger = logging.getLogger("ai_backend.verification.evidence")


# ── Evidence Builder ──────────────────────────────────────────────────────────

class EvidenceBuilder:
    """
    Factory for creating typed VerificationEvidence records.

    All factory methods enforce correct source classification.
    Reliability is derived from source — never manually overridden.
    """

    @staticmethod
    def from_tool_result(
        tool_name: str,
        reference: str,
        value: Any,
        metadata: Dict[str, Any] = None,
    ) -> VerificationEvidence:
        """
        Wrap a live tool call result as evidence.
        This is the highest-authority evidence type.
        """
        return VerificationEvidence(
            type=EvidenceSource.LIVE_TOOL_RESULT,
            source=f"tool:{tool_name}",
            reference=reference,
            value=value,
            reliability=EvidenceReliability.HIGH,
            metadata=metadata or {},
        )

    @staticmethod
    def from_db_state(
        collection: str,
        query_ref: str,
        value: Any,
        metadata: Dict[str, Any] = None,
    ) -> VerificationEvidence:
        """Wrap a database query result as evidence."""
        return VerificationEvidence(
            type=EvidenceSource.DATABASE_STATE,
            source=f"db:{collection}",
            reference=query_ref,
            value=value,
            reliability=EvidenceReliability.HIGH,
            metadata=metadata or {},
        )

    @staticmethod
    def from_node_service(
        service_name: str,
        endpoint: str,
        value: Any,
        metadata: Dict[str, Any] = None,
    ) -> VerificationEvidence:
        """Wrap a Node.js service API call result as evidence."""
        return VerificationEvidence(
            type=EvidenceSource.NODE_SERVICE_RESULT,
            source=f"node:{service_name}",
            reference=endpoint,
            value=value,
            reliability=EvidenceReliability.HIGH,
            metadata=metadata or {},
        )

    @staticmethod
    def from_calculation(
        operation: str,
        formula: str,
        value: Any,
        inputs: List[Any] = None,
    ) -> VerificationEvidence:
        """
        Wrap a Python computation as evidence.
        formula: human-readable trace, e.g., "12 + 8 + 5 = 25"
        """
        return VerificationEvidence(
            type=EvidenceSource.CALCULATION,
            source="python:computation",
            reference=operation,
            value=value,
            reliability=EvidenceReliability.HIGH,
            metadata={"formula": formula, "inputs": inputs or []},
        )

    @staticmethod
    def from_artifact(
        artifact_type: str,
        file_path: str,
        check_name: str,
        value: Any,
    ) -> VerificationEvidence:
        """Wrap an artifact inspection result as evidence."""
        return VerificationEvidence(
            type=EvidenceSource.ARTIFACT_INSPECTION,
            source=f"artifact:{artifact_type}",
            reference=f"{file_path}::{check_name}",
            value=value,
            reliability=EvidenceReliability.HIGH,
            metadata={"file_path": file_path, "check": check_name},
        )

    @staticmethod
    def from_form_schema(
        form_id: str,
        field_name: str,
        value: Any,
    ) -> VerificationEvidence:
        """Wrap a live form schema field as evidence."""
        return VerificationEvidence(
            type=EvidenceSource.FORM_SCHEMA,
            source=f"schema:{form_id}",
            reference=f"field:{field_name}",
            value=value,
            reliability=EvidenceReliability.MEDIUM,
        )

    @staticmethod
    def from_knowledge(
        source_id: str,
        chunk_ref: str,
        value: Any,
        is_active: bool = True,
    ) -> VerificationEvidence:
        """
        Wrap a knowledge base chunk as evidence.
        RULE: archived/deleted knowledge must NOT be wrapped as evidence.
        If is_active=False, this returns None and must be excluded.
        """
        if not is_active:
            logger.warning(
                "[Evidence] Refusing to wrap inactive knowledge source=%s ref=%s",
                source_id, chunk_ref,
            )
            return None  # type: ignore

        return VerificationEvidence(
            type=EvidenceSource.KNOWLEDGE_SOURCE,
            source=f"kb:{source_id}",
            reference=chunk_ref,
            value=value,
            reliability=EvidenceReliability.MEDIUM,
        )

    @staticmethod
    def from_model_claim(
        model_name: str,
        claim: str,
        value: Any,
    ) -> VerificationEvidence:
        """
        Wrap a model-generated claim as evidence.
        WARNING: This has the LOWEST authority (0.10).
        NEVER used to override system evidence.
        """
        logger.debug(
            "[Evidence] Adding MODEL_OUTPUT evidence (lowest authority): %s", claim
        )
        return VerificationEvidence(
            type=EvidenceSource.MODEL_OUTPUT,
            source=f"model:{model_name}",
            reference=claim,
            value=value,
            reliability=EvidenceReliability.LOW,
            metadata={"warning": "Model output — lowest authority, cannot override system evidence"},
        )

    @staticmethod
    def from_user_confirmation(
        confirmation_text: str,
        value: Any,
    ) -> VerificationEvidence:
        """Wrap an explicit user confirmation as evidence."""
        return VerificationEvidence(
            type=EvidenceSource.USER_CONFIRMATION,
            source="user:explicit_confirmation",
            reference=confirmation_text[:200],
            value=value,
            reliability=EvidenceReliability.MEDIUM,
        )


# ── Evidence Hierarchy ────────────────────────────────────────────────────────

class EvidenceHierarchy:
    """
    Resolves conflicts when multiple evidence sources provide different values
    for the same claim.

    RULE: Higher authority source ALWAYS wins.
    The model cannot override system evidence — EVIDENCE_AUTHORITY enforces this.
    """

    @staticmethod
    def resolve(
        evidence_list: List[VerificationEvidence],
        for_reference: str = None,
    ) -> Optional[VerificationEvidence]:
        """
        From a list of evidence, return the most authoritative one.

        If for_reference is provided, only considers evidence matching that reference.
        """
        if not evidence_list:
            return None

        # Filter by reference if specified
        candidates = evidence_list
        if for_reference:
            candidates = [e for e in evidence_list if for_reference in e.reference]
            if not candidates:
                candidates = evidence_list

        # Sort by authority score descending
        sorted_candidates = sorted(
            candidates,
            key=lambda e: EVIDENCE_AUTHORITY.get(e.type, 0.0),
            reverse=True,
        )

        winner = sorted_candidates[0]

        # Warn if lower-authority evidence disagrees with winner
        for rival in sorted_candidates[1:]:
            rival_authority = EVIDENCE_AUTHORITY.get(rival.type, 0.0)
            winner_authority = EVIDENCE_AUTHORITY.get(winner.type, 0.0)
            if rival_authority < winner_authority and rival.value != winner.value:
                logger.info(
                    "[EvidenceHierarchy] Conflict resolved: %s (auth=%.2f, val=%s) overrides %s (auth=%.2f, val=%s)",
                    winner.type.value, winner_authority, winner.value,
                    rival.type.value, rival_authority, rival.value,
                )

        return winner

    @staticmethod
    def has_conflict(evidence_list: List[VerificationEvidence]) -> bool:
        """
        Returns True if two or more TRUSTED sources (HIGH reliability) disagree.

        Does NOT flag conflict between a system source and a model claim —
        model claims are always overridden without conflict designation.
        """
        high_authority = [
            e for e in evidence_list
            if EVIDENCE_AUTHORITY.get(e.type, 0.0) >= 0.80
        ]
        if len(high_authority) < 2:
            return False

        values = set()
        for e in high_authority:
            try:
                values.add(str(e.value))
            except Exception:
                pass

        return len(values) > 1

    @staticmethod
    def filter_stale_knowledge(
        evidence_list: List[VerificationEvidence],
    ) -> List[VerificationEvidence]:
        """
        Remove any knowledge-source evidence that is marked as inactive/archived.
        RULE: Deleted knowledge is NEVER used as evidence.
        """
        filtered = []
        for e in evidence_list:
            if e.type == EvidenceSource.KNOWLEDGE_SOURCE:
                is_active = e.metadata.get("is_active", True)
                if not is_active:
                    logger.warning(
                        "[EvidenceHierarchy] Excluding archived knowledge evidence: %s",
                        e.reference,
                    )
                    continue
            filtered.append(e)
        return filtered

    @staticmethod
    def describe_chain(evidence_list: List[VerificationEvidence]) -> str:
        """Build a human-readable evidence chain description for audit logs."""
        if not evidence_list:
            return "No evidence collected."
        lines = []
        for e in sorted(evidence_list, key=lambda x: EVIDENCE_AUTHORITY.get(x.type, 0.0), reverse=True):
            authority = EVIDENCE_AUTHORITY.get(e.type, 0.0)
            lines.append(
                f"  [{e.type.value}] auth={authority:.2f} | {e.source} | ref={e.reference} | val={str(e.value)[:80]}"
            )
        return "\n".join(lines)


# ── Singletons ────────────────────────────────────────────────────────────────

evidence_builder   = EvidenceBuilder()
evidence_hierarchy = EvidenceHierarchy()
