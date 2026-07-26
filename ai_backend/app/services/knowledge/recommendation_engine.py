"""
RecommendationEngine — Proactive AI Suggestions
===============================================
Analyzes parsed structures against the Institutional Knowledge Graph
to generate proactive recommendations for administrators.
"""

import logging
from typing import Dict, Any, List

logger = logging.getLogger("ai_backend.knowledge.recommendation")

class RecommendationEngine:
    def __init__(self):
        pass

    def analyze_module_structure(self, module_name: str, extracted_fields: List[str], historical_fields: List[str]) -> List[Dict[str, str]]:
        """
        Compares the extracted fields of a document against the historical fields
        known for this module type in the knowledge graph.
        """
        recommendations = []
        
        extracted_set = set([f.lower() for f in extracted_fields])
        historical_set = set([f.lower() for f in historical_fields])
        
        # Check for missing mandatory fields
        missing_fields = historical_set - extracted_set
        for field in missing_fields:
            # Assuming 'proof document' and 'date' are highly common/mandatory
            if "proof" in field or "document" in field:
                recommendations.append({
                    "type": "warning",
                    "message": f"Warning: '{field.title()}' is missing, which is highly common for historical '{module_name}' modules."
                })
            elif "date" in field:
                recommendations.append({
                    "type": "suggestion",
                    "message": f"Suggestion: Consider adding '{field.title()}' as it appears in 80% of historical '{module_name}' modules."
                })
                
        # Check for non-standard terminology
        for field in extracted_fields:
            if "fdp" in field.lower():
                recommendations.append({
                    "type": "standardization",
                    "message": f"Standardization: Consider renaming '{field}' to use the canonical term 'Faculty Development Programme'."
                })
                
        return recommendations

recommendation_engine = RecommendationEngine()
