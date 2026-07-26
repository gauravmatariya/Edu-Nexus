"""
ExplainabilityEngine — AI Decision Transparency
===============================================
Generates human-readable reasoning traces for parsing, mapping, 
and generation decisions.
"""

from typing import Dict, Any, List

class ExplainabilityEngine:
    @staticmethod
    def generate_reasoning(decision_type: str, confidence: float, evidence: Dict[str, Any]) -> str:
        """
        Generates a human-readable explanation for an AI decision.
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
            else:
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
    def build_confidence_details(deterministic: float = 0, statistical: float = 0, semantic: float = 0, historical: float = 0) -> Dict[str, float]:
        """
        Constructs a detailed breakdown of the confidence score.
        """
        return {
            "deterministic": deterministic,
            "statistical": statistical,
            "semantic": semantic,
            "historical": historical
        }

explainability_engine = ExplainabilityEngine()
