"""
app/services/verification/claim_extractor.py — Step 10: Claim Extractor

Parses proposed response text for factual claims and grades each one
against the available evidence pool.

RULE: A claim can never be upgraded from UNKNOWN → DIRECTLY_VERIFIED
      unless real system evidence (reliability=HIGH) supports it.

Claim types detected:
  numeric  — "42 records", "21 forms created", "100% complete"
  state    — "module created", "form submitted", "updated successfully"
  artifact — "Excel file generated", "PDF exported"
  count    — "X out of Y", "X of Y", "X/Y"
  knowledge — "According to the policy...", "The form requires..."

The extractor does NOT call an LLM — it uses deterministic regex patterns.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from app.services.verification.models import (
    ClaimRecord,
    ClaimEvidenceMap,
    ClaimLevel,
    VerificationEvidence,
    EvidenceSource,
    EVIDENCE_AUTHORITY,
)

logger = logging.getLogger("ai_backend.verification.claim_extractor")


# ── Claim Patterns ─────────────────────────────────────────────────────────────
# Each pattern: (regex, claim_type, is_critical)
# is_critical=True means the claim cannot appear without DIRECTLY_VERIFIED evidence.

_NUMERIC_PATTERNS: List[Tuple[str, str, bool]] = [
    (r'\b(\d{1,6})\s+(?:records?|entries|rows?|items?|results?)\b', "numeric", False),
    (r'\b(\d{1,6})\s+(?:forms?|templates?|documents?)\b', "numeric", True),
    (r'\b(\d{1,6})\s+(?:fields?|columns?)\b', "numeric", False),
    (r'\b(\d{1,3}(?:\.\d+)?)\s*%', "numeric", False),
    (r'\b(\d{1,6})\s+out\s+of\s+(\d{1,6})\b', "numeric", True),
    (r'\b(\d{1,6})\s+of\s+(\d{1,6})\b', "numeric", True),
    (r'\btotal\s+(?:of\s+)?(\d{1,6})\b', "numeric", True),
]

_STATE_PATTERNS: List[Tuple[str, str, bool]] = [
    (r'\b(?:module|form|record|submission|profile)\s+(?:was\s+)?(?:created|added|inserted)\b', "state", True),
    (r'\b(?:successfully|successfully\s+)?(?:created|updated|deleted|submitted|saved|completed)\b', "state", True),
    (r'\boperation\s+(?:was\s+)?(?:completed|succeeded|finished)\b', "state", True),
    (r'\bI(?:\'ve|\s+have)\s+(?:created|updated|deleted|submitted|completed)\b', "state", True),
    (r'\bhas\s+been\s+(?:created|updated|deleted|submitted|verified)\b', "state", True),
]

_ARTIFACT_PATTERNS: List[Tuple[str, str, bool]] = [
    (r'\b(?:Excel|PDF|CSV|document|file|report|spreadsheet)\s+(?:has been\s+)?(?:generated|created|exported|saved)\b', "artifact", True),
    (r'\bdownload\s+(?:is\s+)?(?:ready|available)\b', "artifact", True),
    (r'\bartifact\s+(?:is\s+)?(?:ready|generated|available)\b', "artifact", True),
]

_KNOWLEDGE_PATTERNS: List[Tuple[str, str, bool]] = [
    (r'\baccording\s+to\s+(?:the\s+)?(?:policy|regulation|guideline|form|schema|system)\b', "knowledge", False),
    (r'\bthe\s+(?:form|schema|policy|rule)\s+(?:requires?|states?|specifies?)\b', "knowledge", False),
    (r'\bbased\s+on\s+(?:the\s+)?(?:current\s+)?(?:form|policy|data|schema)\b', "knowledge", False),
]

ALL_PATTERNS = (
    [(p, t, c) for p, t, c in _NUMERIC_PATTERNS] +
    [(p, t, c) for p, t, c in _STATE_PATTERNS] +
    [(p, t, c) for p, t, c in _ARTIFACT_PATTERNS] +
    [(p, t, c) for p, t, c in _KNOWLEDGE_PATTERNS]
)

# Evidence source → minimum ClaimLevel grantable
_SOURCE_CLAIM_LEVEL: Dict[EvidenceSource, ClaimLevel] = {
    EvidenceSource.LIVE_TOOL_RESULT:    ClaimLevel.DIRECTLY_VERIFIED,
    EvidenceSource.DATABASE_STATE:      ClaimLevel.DIRECTLY_VERIFIED,
    EvidenceSource.NODE_SERVICE_RESULT: ClaimLevel.DIRECTLY_VERIFIED,
    EvidenceSource.ARTIFACT_INSPECTION: ClaimLevel.DIRECTLY_VERIFIED,
    EvidenceSource.CALCULATION:         ClaimLevel.DIRECTLY_VERIFIED,
    EvidenceSource.FORM_SCHEMA:         ClaimLevel.SUPPORTED,
    EvidenceSource.KNOWLEDGE_SOURCE:    ClaimLevel.SUPPORTED,
    EvidenceSource.USER_CONFIRMATION:   ClaimLevel.SUPPORTED,
    EvidenceSource.MODEL_OUTPUT:        ClaimLevel.INFERRED,
}


class ClaimExtractor:
    """
    Deterministic factual claim extractor and evidence grader.

    Does NOT call an LLM.
    Uses regex patterns + evidence pool to grade claims.
    """

    def build(
        self,
        task_id: str,
        response_text: str,
        evidence_pool: List[VerificationEvidence],
    ) -> ClaimEvidenceMap:
        """
        Build a ClaimEvidenceMap from a proposed response text.

        Steps:
          1. Detect claims using regex patterns
          2. For each claim, find supporting evidence
          3. Grade each claim (DIRECTLY_VERIFIED / SUPPORTED / INFERRED / UNKNOWN)
          4. Return the complete map
        """
        claims: List[ClaimRecord] = []
        response_lower = response_text.lower()

        # Filter out stale knowledge from evidence pool
        active_evidence = [
            e for e in evidence_pool
            if not (
                e.type == EvidenceSource.KNOWLEDGE_SOURCE
                and not e.metadata.get("is_active", True)
            )
        ]

        seen_claims: set = set()

        for pattern, claim_type, is_critical in ALL_PATTERNS:
            matches = re.findall(pattern, response_lower, re.IGNORECASE)
            if not matches:
                continue

            # Find the full matched text for display
            full_matches = re.findall(pattern, response_text, re.IGNORECASE)
            for match in full_matches:
                claim_text = match if isinstance(match, str) else " ".join(match)
                if claim_text in seen_claims or len(claim_text) < 3:
                    continue
                seen_claims.add(claim_text)

                # Find supporting evidence
                supporting_evidence = self._find_supporting_evidence(
                    claim_text, claim_type, active_evidence
                )

                # Grade the claim
                level = self._grade_claim(claim_type, supporting_evidence, active_evidence)

                claims.append(ClaimRecord(
                    claim=claim_text,
                    claim_type=claim_type,
                    evidence_ids=[e.evidence_id for e in supporting_evidence],
                    level=level,
                    is_critical=is_critical,
                ))

        logger.info(
            "[ClaimExtractor] task_id=%s: extracted %d claims from response (evidence_pool=%d)",
            task_id, len(claims), len(active_evidence)
        )

        return ClaimEvidenceMap(
            task_id=task_id,
            response_text=response_text,
            claims=claims,
            evidence_pool=active_evidence,
        )

    def _find_supporting_evidence(
        self,
        claim_text: str,
        claim_type: str,
        evidence_pool: List[VerificationEvidence],
    ) -> List[VerificationEvidence]:
        """Find evidence that may support this claim."""
        claim_lower = claim_text.lower()
        supporting = []

        for e in evidence_pool:
            value_str = str(e.value).lower()
            ref_str = str(e.reference).lower()

            # Numeric claim — look for same number in evidence
            if claim_type == "numeric":
                digits_in_claim = re.findall(r'\d+', claim_lower)
                digits_in_evidence = re.findall(r'\d+', value_str)
                if any(d in digits_in_evidence for d in digits_in_claim):
                    supporting.append(e)

            # State claim — look for success/created/updated in evidence
            elif claim_type == "state":
                state_keywords = ["success", "created", "updated", "deleted", "completed", "true", "200"]
                if any(kw in value_str or kw in ref_str for kw in state_keywords):
                    supporting.append(e)

            # Artifact claim — look for file path or artifact indicators
            elif claim_type == "artifact":
                if any(ext in value_str or ext in ref_str for ext in [".xlsx", ".pdf", ".csv", "artifact", "file"]):
                    supporting.append(e)

            # Knowledge claim — knowledge source or form schema
            elif claim_type == "knowledge":
                if e.type in (EvidenceSource.KNOWLEDGE_SOURCE, EvidenceSource.FORM_SCHEMA):
                    supporting.append(e)

        return supporting

    def _grade_claim(
        self,
        claim_type: str,
        supporting_evidence: List[VerificationEvidence],
        all_evidence: List[VerificationEvidence],
    ) -> ClaimLevel:
        """
        Grade a claim based on its supporting evidence.

        RULE: Can only be DIRECTLY_VERIFIED if HIGH-reliability system evidence supports it.
        Model output can never make a claim DIRECTLY_VERIFIED.
        """
        if not supporting_evidence:
            # No direct support → check if any high-authority system evidence exists at all
            high_auth = [
                e for e in all_evidence
                if EVIDENCE_AUTHORITY.get(e.type, 0.0) >= 0.85
            ]
            if high_auth and claim_type in ("state", "artifact"):
                # State/artifact claims need explicit support — not just any system evidence
                return ClaimLevel.UNKNOWN
            elif high_auth and claim_type == "knowledge":
                return ClaimLevel.SUPPORTED
            return ClaimLevel.UNKNOWN

        # Find the best evidence source among supporting evidence
        best_source = max(
            supporting_evidence,
            key=lambda e: EVIDENCE_AUTHORITY.get(e.type, 0.0),
        )
        best_authority = EVIDENCE_AUTHORITY.get(best_source.type, 0.0)

        if best_authority >= 0.85:
            return ClaimLevel.DIRECTLY_VERIFIED
        elif best_authority >= 0.70:
            return ClaimLevel.SUPPORTED
        elif best_authority >= 0.50:
            return ClaimLevel.INFERRED
        else:
            return ClaimLevel.INFERRED  # Model output → INFERRED at best


# ── Singleton ─────────────────────────────────────────────────────────────────

claim_extractor = ClaimExtractor()
