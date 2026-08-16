import logging
import re
from typing import Dict, Any, List, Tuple, Optional
from rapidfuzz import fuzz

from app.schemas.form_schema import FormFieldSchema
from app.services.knowledge.alias_engine import AliasEngine
from app.services.knowledge.semantic_engine import SemanticMatchingEngine
from app.core.config import settings

logger = logging.getLogger("ai_backend.autofill.field_mapping")

class FieldMappingEngine:
    """
    Step 7 Field Mapping Engine with a 7-layer priority strategy.
    Maps a required FormFieldSchema to the best available key in the provided data.
    
    Layers:
    1. Exact Match
    2. Explicit Mapping (Historical) - placeholder for now
    3. Normalized String Match
    4. Alias Match (AliasEngine)
    5. Fuzzy Match (RapidFuzz)
    6. Semantic Match (SemanticMatchingEngine)
    7. LLM Assist (Deferred to Agent if needed)
    """

    def __init__(self, available_data: Dict[str, Any]):
        self.data = available_data
        self.normalized_data_keys = {self._normalize(k): k for k in available_data.keys()}
        
        # Prepare semantic engine if needed
        keys_list = [{"name": k} for k in available_data.keys()]
        SemanticMatchingEngine.fit(keys_list)
        
    def _normalize(self, text: str) -> str:
        """Lowercases, replaces underscores with spaces, removes special chars, and normalizes spaces."""
        text = text.lower()
        text = text.replace('_', ' ')  # treat underscores as spaces
        text = re.sub(r'[^a-z0-9\s]', '', text)
        text = re.sub(r'\s+', ' ', text).strip()
        return text

    def map_field(self, field: FormFieldSchema) -> Tuple[Optional[str], float, str]:
        """
        Returns: (matched_key_in_data, confidence_score_0_to_1, method_used)
        """
        # 1. Exact Match — check by key first, then by label
        if field.key in self.data:
            return field.key, 1.0, "exact_match"
        if field.label in self.data:
            return field.label, 1.0, "exact_match"
            
        # 2. Explicit Mapping (Historical - omitted in this isolated run, usually DB lookup)
        
        # 3. Normalized Match
        norm_key = self._normalize(field.key)
        norm_label = self._normalize(field.label)
        if norm_key in self.normalized_data_keys:
            return self.normalized_data_keys[norm_key], 0.95, "normalized_match"
        if norm_label in self.normalized_data_keys:
            return self.normalized_data_keys[norm_label], 0.95, "normalized_match"
            
        # 4. Alias Match
        alias_canonical = AliasEngine.resolve(norm_label)
        if alias_canonical != norm_label:
            norm_canonical = self._normalize(alias_canonical)
            if norm_canonical in self.normalized_data_keys:
                return self.normalized_data_keys[norm_canonical], 0.90, "alias_match"
                
        # 5. Fuzzy Match
        best_fuzzy_key = None
        best_fuzzy_score = 0.0
        for norm_d_key, orig_d_key in self.normalized_data_keys.items():
            score_key = fuzz.token_sort_ratio(norm_key, norm_d_key)
            score_label = fuzz.token_sort_ratio(norm_label, norm_d_key)
            max_score = max(score_key, score_label)
            
            if max_score > best_fuzzy_score:
                best_fuzzy_score = max_score
                best_fuzzy_key = orig_d_key
                
        if best_fuzzy_score >= getattr(settings, "AUTOFILL_FUZZY_THRESHOLD", 82):
            return best_fuzzy_key, best_fuzzy_score / 100.0, "fuzzy_match"
            
        # 6. Semantic Match — use find_semantic_duplicates which actually exists on the engine
        try:
            semantic_candidates = SemanticMatchingEngine.find_semantic_duplicates(
                field.label, "", threshold=getattr(settings, "AUTOFILL_SEMANTIC_THRESHOLD", 0.70)
            )
            if semantic_candidates:
                best = semantic_candidates[0]
                score = best.get("_semantic_score", 0)
                key = best.get("standardKey") or best.get("fieldName")
                if key and key in self.data:
                    return key, float(score), "semantic_match"
        except Exception:
            pass
                
        # 7. LLM Fallback (handled at orchestrator level to batch requests)
        return None, 0.0, "no_match"
