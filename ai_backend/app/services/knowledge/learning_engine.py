"""
LearningEngine — Safe Incremental Learning Pipeline
===================================================
Captures administrator corrections and approvals.
Learns from explicit human feedback and gradually increases the confidence 
of learned patterns until they are promoted to active institutional rules.
"""

import logging
from typing import Dict, Any, List
from datetime import datetime, timezone

logger = logging.getLogger("ai_backend.knowledge.learning")

class LearningEngine:
    def __init__(self):
        # In-memory store for learned patterns before they are saved to DB
        # Key: institute_id -> list of learning events
        self._learned_patterns = {}

    def record_correction(self, institute_id: str, original_value: str, corrected_value: str, context: str, user_id: str):
        """
        Record a correction event (e.g., admin mapped 'FDP Title' -> 'Name of the Scheme').
        """
        if institute_id not in self._learned_patterns:
            self._learned_patterns[institute_id] = []
        
        event = {
            "type": "correction",
            "original": original_value,
            "corrected": corrected_value,
            "context": context,
            "user_id": user_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "confidence": 0.5  # Initial confidence for a new correction
        }
        self._learned_patterns[institute_id].append(event)
        logger.info(f"LearningEngine: Recorded correction for {institute_id} ({original_value} -> {corrected_value})")

    def record_approval(self, institute_id: str, module_name: str, structure: Dict[str, Any], user_id: str):
        """
        Record an approval event (e.g., admin approved a generated module).
        Boosts confidence in the structure of the module.
        """
        if institute_id not in self._learned_patterns:
            self._learned_patterns[institute_id] = []
            
        event = {
            "type": "approval",
            "module": module_name,
            "structure": structure,
            "user_id": user_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "confidence": 1.0  # Explicit approval carries highest confidence
        }
        self._learned_patterns[institute_id].append(event)
        logger.info(f"LearningEngine: Recorded module approval for {institute_id} ({module_name})")

    def get_learned_patterns(self, institute_id: str) -> List[Dict[str, Any]]:
        """Retrieve accumulated learned patterns for an institution."""
        return self._learned_patterns.get(institute_id, [])

# Singleton
learning_engine = LearningEngine()
