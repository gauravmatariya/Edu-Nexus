"""
ExplainabilityEngine — AI Decision Transparency with Evidence Chains
=====================================================================
Phase 5: Upgrades from static string templates to a fully structured
evidence-chain model.

Every AI decision is represented as an ExplainedDecision containing:
  • A weighted Confidence score broken down by source type
  • A list of EvidenceItems describing what contributed to the decision
  • A human-readable reasoning string for UI display
  • Metadata for audit and governance purposes
"""

from dataclasses import dataclass, field, asdict
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone


# ── Data Models ───────────────────────────────────────────────────────────────

@dataclass
class Confidence:
    """
    Multi-source confidence breakdown.
    Each component is in [0, 1]. The combined score is a weighted average.
    """
    deterministic: float = 0.0    # Rule-based / hard-coded logic
    statistical: float = 0.0      # TF-IDF, frequency, pattern matching
    semantic: float = 0.0         # Ontology matching, vector similarity
    historical: float = 0.0       # Learned from past institutional data
    admin_approved: float = 0.0   # Explicitly confirmed by an administrator

    # Weights — deterministic and admin_approved carry higher trust
    _WEIGHTS = {
        "deterministic": 0.30,
        "statistical":   0.20,
        "semantic":      0.20,
        "historical":    0.15,
        "admin_approved": 0.15,
    }

    @property
    def combined(self) -> float:
        """Weighted average of all components."""
        total = sum(
            getattr(self, k) * w for k, w in self._WEIGHTS.items()
        )
        return round(min(1.0, max(0.0, total)), 4)

    @property
    def pct(self) -> int:
        return int(self.combined * 100)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "deterministic": round(self.deterministic, 3),
            "statistical": round(self.statistical, 3),
            "semantic": round(self.semantic, 3),
            "historical": round(self.historical, 3),
            "admin_approved": round(self.admin_approved, 3),
            "combined": self.combined,
            "combined_pct": self.pct,
        }


@dataclass
class EvidenceItem:
    """
    A single piece of evidence contributing to an AI decision.
    """
    source_type: str          # "rule" | "corpus_match" | "ontology" | "learned_pattern" | "admin_correction"
    description: str          # Human-readable description of this evidence
    contribution_weight: float  # How much this evidence influenced the decision (0-1)
    source_reference: str = ""  # e.g. pattern_key, rule_id, document_id

    def to_dict(self) -> Dict[str, Any]:
        return {
            "source_type": self.source_type,
            "description": self.description,
            "contribution_weight": round(self.contribution_weight, 3),
            "source_reference": self.source_reference,
        }


@dataclass
class ExplainedDecision:
    """
    Fully structured, explainable AI decision.
    Serialisable to dict for inclusion in API responses.
    """
    decision_type: str
    subject: str                          # What the decision is about (field name, module name, etc.)
    score: Confidence = field(default_factory=Confidence)
    reasoning: str = ""                   # Human-readable summary
    evidence_chain: List[EvidenceItem] = field(default_factory=list)
    alternatives: List[str] = field(default_factory=list)  # Other options considered
    timestamp: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "decision_type": self.decision_type,
            "subject": self.subject,
            "confidence": self.score.to_dict(),
            "reasoning": self.reasoning,
            "evidence_chain": [e.to_dict() for e in self.evidence_chain],
            "alternatives": self.alternatives,
            "timestamp": self.timestamp,
        }


# ── ExplainabilityEngine ──────────────────────────────────────────────────────

class ExplainabilityEngine:
    """
    Generates structured, human-readable explanations for every
    AI decision made during document analysis and module generation.
    """

    # ── Parsing Decisions ──────────────────────────────────────────────────

    @staticmethod
    def explain_parsing_decision(
        section_name: str,
        matched_rules: List[str],
        historical_matches: int,
        semantic_score: float,
        promoted_pattern: Optional[str] = None,
    ) -> ExplainedDecision:
        """
        Explain why a document section was identified as a particular module type.
        """
        conf = Confidence(
            deterministic=0.9 if matched_rules else 0.0,
            statistical=min(1.0, historical_matches / 10),
            semantic=semantic_score,
            historical=min(1.0, historical_matches / 5) * 0.8,
            admin_approved=1.0 if promoted_pattern else 0.0,
        )

        evidence = []
        if matched_rules:
            evidence.append(EvidenceItem(
                source_type="rule",
                description=f"Matched {len(matched_rules)} keyword rule(s): {', '.join(matched_rules[:3])}",
                contribution_weight=0.40,
            ))
        if historical_matches > 0:
            evidence.append(EvidenceItem(
                source_type="corpus_match",
                description=f"Found {historical_matches} structurally similar section(s) in institutional history.",
                contribution_weight=0.30,
            ))
        if semantic_score > 0:
            evidence.append(EvidenceItem(
                source_type="ontology",
                description=f"Semantic similarity score: {int(semantic_score * 100)}% against academic ontology.",
                contribution_weight=0.20,
            ))
        if promoted_pattern:
            evidence.append(EvidenceItem(
                source_type="admin_correction",
                description=f"Administrator-approved mapping pattern applied: '{promoted_pattern}'.",
                contribution_weight=0.10,
                source_reference=promoted_pattern,
            ))

        reasoning = _build_parsing_reasoning(section_name, matched_rules, historical_matches, conf.pct, promoted_pattern)

        return ExplainedDecision(
            decision_type="parsing_section_identification",
            subject=section_name,
            score=conf,
            reasoning=reasoning,
            evidence_chain=evidence,
        )

    # ── Field Inference ────────────────────────────────────────────────────

    @staticmethod
    def explain_field_inference(
        field_name: str,
        inferred_type: str,
        matching_patterns: List[str],
        historical_count: int = 0,
    ) -> ExplainedDecision:
        conf = Confidence(
            deterministic=0.85 if matching_patterns else 0.0,
            statistical=min(1.0, historical_count / 20),
            semantic=0.7 if matching_patterns else 0.2,
            historical=min(0.9, historical_count / 10),
            admin_approved=0.0,
        )

        evidence = []
        if matching_patterns:
            evidence.append(EvidenceItem(
                source_type="rule",
                description=f"Field name matched type patterns: {', '.join(matching_patterns[:3])}.",
                contribution_weight=0.50,
            ))
        if historical_count > 0:
            evidence.append(EvidenceItem(
                source_type="corpus_match",
                description=f"Field appeared as '{inferred_type}' in {historical_count} previous records.",
                contribution_weight=0.50,
            ))

        reasoning = (
            f"Field '{field_name}' was inferred as type '{inferred_type}' "
            f"based on {len(matching_patterns)} keyword pattern(s)"
            + (f" and {historical_count} historical occurrences" if historical_count else "")
            + f" ({conf.pct}% confidence)."
        )

        return ExplainedDecision(
            decision_type="field_type_inference",
            subject=field_name,
            score=conf,
            reasoning=reasoning,
            evidence_chain=evidence,
        )

    # ── Semantic Mapping ───────────────────────────────────────────────────

    @staticmethod
    def explain_semantic_mapping(
        original: str,
        canonical: str,
        similarity_score: float,
        ontology_source: str,
        institute_override: bool = False,
    ) -> ExplainedDecision:
        conf = Confidence(
            deterministic=1.0 if ontology_source == "seed_ontology" and similarity_score > 0.95 else 0.0,
            statistical=similarity_score if ontology_source == "fuzzy_match" else 0.0,
            semantic=similarity_score if ontology_source in ("seed_ontology", "fuzzy_match") else 0.0,
            historical=0.0,
            admin_approved=1.0 if institute_override else 0.0,
        )

        source_label = {
            "institution_override": "institution-specific override",
            "seed_ontology": "built-in academic ontology",
            "fuzzy_match": "fuzzy similarity matching",
        }.get(ontology_source, ontology_source)

        evidence = [EvidenceItem(
            source_type="ontology" if not institute_override else "admin_correction",
            description=f"'{original}' resolved to '{canonical}' via {source_label} ({int(similarity_score * 100)}% match).",
            contribution_weight=1.0,
            source_reference=ontology_source,
        )]

        reasoning = (
            f"The term '{original}' was semantically mapped to the canonical academic concept "
            f"'{canonical}' using {source_label} ({conf.pct}% confidence). "
            f"The original label is preserved for display purposes."
        )

        return ExplainedDecision(
            decision_type="semantic_term_mapping",
            subject=original,
            score=conf,
            reasoning=reasoning,
            evidence_chain=evidence,
        )

    # ── Duplicate Detection ────────────────────────────────────────────────

    @staticmethod
    def explain_duplicate_detection(
        value: str,
        matched_record_id: str,
        match_type: str,
        similarity: float,
    ) -> ExplainedDecision:
        conf = Confidence(
            deterministic=1.0 if match_type == "exact" else 0.0,
            statistical=similarity if match_type == "fuzzy" else 0.0,
            semantic=similarity if match_type == "semantic" else 0.0,
            historical=0.0,
            admin_approved=0.0,
        )

        match_label = {
            "exact": "exact string match",
            "fuzzy": "fuzzy string similarity",
            "semantic": "semantic vector similarity",
        }.get(match_type, match_type)

        evidence = [EvidenceItem(
            source_type="corpus_match",
            description=f"Value '{value}' matched existing record '{matched_record_id}' via {match_label} ({int(similarity * 100)}% similarity).",
            contribution_weight=1.0,
            source_reference=matched_record_id,
        )]

        reasoning = (
            f"The submitted value '{value}' was flagged as a potential duplicate of record "
            f"'{matched_record_id}' using {match_label} ({conf.pct}% confidence). "
            f"No automatic action has been taken — administrator review required."
        )

        return ExplainedDecision(
            decision_type="duplicate_detection",
            subject=value,
            score=conf,
            reasoning=reasoning,
            evidence_chain=evidence,
        )

    # ── Recommendation ────────────────────────────────────────────────────

    @staticmethod
    def explain_recommendation(
        recommendation_type: str,
        subject: str,
        evidence_records: List[Dict[str, Any]],
        historical_frequency: float = 0.0,
    ) -> ExplainedDecision:
        conf = Confidence(
            deterministic=0.0,
            statistical=historical_frequency,
            semantic=0.7 if evidence_records else 0.0,
            historical=min(1.0, len(evidence_records) / 10),
            admin_approved=0.0,
        )

        evidence = [
            EvidenceItem(
                source_type="corpus_match",
                description=f"Pattern observed in {len(evidence_records)} historical institutional records.",
                contribution_weight=0.6,
            )
        ]
        if historical_frequency > 0:
            evidence.append(EvidenceItem(
                source_type="statistical",
                description=f"This pattern appears in {int(historical_frequency * 100)}% of similar institutional documents.",
                contribution_weight=0.4,
            ))

        reasoning = (
            f"Recommendation ({recommendation_type}) for '{subject}': "
            f"based on analysis of {len(evidence_records)} historical records "
            f"({conf.pct}% confidence). This is a suggestion only — "
            f"no automatic modification will occur without administrator approval."
        )

        return ExplainedDecision(
            decision_type=f"recommendation_{recommendation_type}",
            subject=subject,
            score=conf,
            reasoning=reasoning,
            evidence_chain=evidence,
        )

    # ── Legacy compatibility ───────────────────────────────────────────────

    @staticmethod
    def generate_reasoning(decision_type: str, confidence: float, evidence: Dict[str, Any]) -> str:
        """
        Backwards-compatible method for callers that still use the old API.
        Returns a human-readable string.
        """
        if decision_type == "semantic_mapping":
            original = evidence.get("original", "Unknown")
            canonical = evidence.get("canonical", "Unknown")
            source = evidence.get("source", "semantic rules")
            return f"Mapped '{original}' to canonical field '{canonical}' using {source} (Confidence: {int(confidence * 100)}%)."
        elif decision_type == "module_generation":
            section_name = evidence.get("section", "Unknown")
            history_count = evidence.get("history_count", 0)
            if history_count > 0:
                return f"Generated module '{section_name}' based on {history_count} historical institutional records (Confidence: {int(confidence * 100)}%)."
            return f"Generated module '{section_name}' using statistical structure inference (Confidence: {int(confidence * 100)}%)."
        elif decision_type == "duplicate_detection":
            match_type = evidence.get("match_type", "fuzzy")
            existing_id = evidence.get("existing_id", "Unknown")
            return f"Flagged as duplicate of record {existing_id} using {match_type} matching (Similarity: {int(confidence * 100)}%)."
        elif decision_type == "admin_correction":
            user_role = evidence.get("user_role", "Admin")
            return f"Applied learned rule based on explicit correction by {user_role} (Confidence: {int(confidence * 100)}%)."
        return f"AI Decision made with {int(confidence * 100)}% confidence based on statistical models."

    @staticmethod
    def build_confidence_details(
        deterministic: float = 0, statistical: float = 0,
        semantic: float = 0, historical: float = 0
    ) -> Dict[str, float]:
        c = Confidence(deterministic=deterministic, statistical=statistical,
                       semantic=semantic, historical=historical)
        return c.to_dict()


# ── Internal helpers ───────────────────────────────────────────────────────────

def _build_parsing_reasoning(
    section_name: str,
    matched_rules: List[str],
    historical_matches: int,
    conf_pct: int,
    promoted_pattern: Optional[str],
) -> str:
    parts = [f"Section '{section_name}' was identified as a distinct module"]

    if matched_rules:
        parts.append(f"based on {len(matched_rules)} keyword rule(s) ({', '.join(matched_rules[:2])}{'...' if len(matched_rules) > 2 else ''})")

    if historical_matches > 0:
        parts.append(f"confirmed by {historical_matches} structurally similar historical document(s) in institutional memory")

    if promoted_pattern:
        parts.append(f"and reinforced by an administrator-approved correction pattern")

    return ". ".join(parts) + f" ({conf_pct}% confidence)."


# ── Singleton ──────────────────────────────────────────────────────────────────
explainability_engine = ExplainabilityEngine()
