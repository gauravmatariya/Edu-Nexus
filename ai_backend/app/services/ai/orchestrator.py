"""
HybridOrchestrator — God Level Document Processing Brain
=========================================================
Controls the flow of document intelligence: Local First → API Fallback.

Workflow:
1. Run LocalExtractorV2
2. Evaluate confidence score
3. Score >= 75: Return local result (Tier: LOCAL_FULL)
4. Score 40-74: API Enhancement Mode (Tier: API_ENHANCED)
5. Score < 40: Full API Extraction (Tier: API_REQUIRED)
6. Any API Failure: Fallback to local result gracefully.
"""

import time
import json
import logging
from enum import Enum
from typing import Dict, Any, Tuple, List, Optional
from dataclasses import dataclass

from app.core.config import settings
from app.services.ai.local_extractor import local_extractor_v2, ExtractionResult
from app.services.ai.openrouter import openrouter
from app.services.ai.prompt_builder import build_prompt, build_enhancement_prompt
from app.schemas.responses import AnalyzeDocumentResponse

logger = logging.getLogger("ai_backend.orchestrator")


class ExtractionTier(str, Enum):
    LOCAL_FULL = "local_full"        # High confidence, no API used
    LOCAL_PARTIAL = "local_partial"  # API failed, fell back to local
    API_ENHANCED = "api_enhanced"    # Local provided base, API filled gaps
    API_REQUIRED = "api_required"    # Low local confidence, API did everything


@dataclass
class OrchestrationStats:
    start_time: float
    end_time: float = 0.0
    tier_used: str = ""
    local_confidence: float = 0.0
    api_latency_ms: float = 0.0
    model_used: str = "none"
    error: str = ""

    @property
    def total_latency_ms(self) -> float:
        if self.end_time == 0.0:
            return (time.time() - self.start_time) * 1000
        return (self.end_time - self.start_time) * 1000


class HybridOrchestrator:
    """The central brain for document intelligence flow."""
    
    async def analyze(
        self, text: str, metadata: dict, attachments: list = None
    ) -> Tuple[Dict[str, Any], OrchestrationStats]:
        """
        Analyze document using the optimal tier based on confidence.
        
        Args:
            text: Extracted document text
            metadata: Document metadata dict
            attachments: Multimodal attachments (images/PDFs)
            
        Returns:
            Tuple[Dict, OrchestrationStats]: The extraction result and stats
        """
        stats = OrchestrationStats(start_time=time.time())
        attachments = attachments or []
        
        # 1. Run Local Extraction First (Always)
        logger.info("HybridOrchestrator: Starting Local Extraction...")
        file_name = metadata.get("fileName", "")
        local_result = local_extractor_v2.extract(text, file_name)
        stats.local_confidence = local_result.confidence_score
        
        logger.info(
            f"HybridOrchestrator: Local confidence = {local_result.confidence_score:.1f}% "
            f"(Modules: {local_result.total_modules_found}, Fields: {local_result.total_fields_extracted})"
        )
        
        # Force API if multimodal is required (scanned PDF/images) and we have attachments
        needs_multimodal = metadata.get("needsMultimodal", False) and len(attachments) > 0
        
        # 2. Decision Logic
        if not needs_multimodal and stats.local_confidence >= settings.AI_LOCAL_CONFIDENCE_THRESHOLD:
            # TIER: LOCAL_FULL — Perfect score, skip API
            logger.info("HybridOrchestrator: Threshold met. Using LOCAL_FULL tier. 🚀")
            stats.tier_used = ExtractionTier.LOCAL_FULL.value
            stats.end_time = time.time()
            return self._format_result(local_result), stats
            
        elif not needs_multimodal and stats.local_confidence >= settings.AI_ENHANCE_THRESHOLD:
            # TIER: API_ENHANCED — Good base, let API finish it
            logger.info("HybridOrchestrator: Partial confidence. Using API_ENHANCED tier. 🔄")
            stats.tier_used = ExtractionTier.API_ENHANCED.value
            try:
                api_result, api_latency, model = await self._run_api_enhancement(text, metadata, attachments, local_result)
                stats.api_latency_ms = api_latency
                stats.model_used = model
                stats.end_time = time.time()
                return api_result, stats
            except Exception as e:
                logger.warning(f"API Enhancement failed: {str(e)}. Falling back to local.")
                stats.tier_used = ExtractionTier.LOCAL_PARTIAL.value
                stats.error = str(e)
                stats.end_time = time.time()
                return self._format_result(local_result), stats
                
        else:
            # TIER: API_REQUIRED — Low confidence or multimodal needed
            logger.info(f"HybridOrchestrator: Low confidence or Vision needed. Using API_REQUIRED tier. 🤖")
            stats.tier_used = ExtractionTier.API_REQUIRED.value
            try:
                api_result, api_latency, model = await self._run_full_api(text, metadata, attachments)
                stats.api_latency_ms = api_latency
                stats.model_used = model
                stats.end_time = time.time()
                return api_result, stats
            except Exception as e:
                logger.error(f"Full API Extraction failed: {str(e)}. Falling back to local.")
                stats.tier_used = ExtractionTier.LOCAL_PARTIAL.value
                stats.error = str(e)
                stats.end_time = time.time()
                return self._format_result(local_result), stats
                
    async def _run_api_enhancement(
        self, text: str, metadata: dict, attachments: list, local_result: ExtractionResult
    ) -> Tuple[Dict[str, Any], float, str]:
        """Run API in enhancement mode (passing local result + text)."""
        if not openrouter.is_configured():
            raise ValueError("OpenRouter API key not configured")
            
        local_dict = self._format_result(local_result)
        prompts = build_enhancement_prompt(text, metadata, local_dict)
        
        return await self._call_api(prompts, attachments)
        
    async def _run_full_api(
        self, text: str, metadata: dict, attachments: list
    ) -> Tuple[Dict[str, Any], float, str]:
        """Run standard full API extraction."""
        if not openrouter.is_configured():
            raise ValueError("OpenRouter API key not configured")
            
        prompts = build_prompt(text, metadata)
        
        return await self._call_api(prompts, attachments)
        
    async def _call_api(self, prompts: dict, attachments: list) -> Tuple[Dict[str, Any], float, str]:
        """Execute the API call and parse result."""
        api_start = time.time()
        
        options = {
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
            "attachments": attachments
        }
        
        response_text = await openrouter.chat_completion(
            prompts["systemPrompt"], 
            prompts["userMessage"], 
            options
        )
        
        api_latency = (time.time() - api_start) * 1000
        
        # Clean markdown formatting if present
        clean_text = response_text.strip()
        if clean_text.startswith("```json"):
            clean_text = clean_text[7:]
        elif clean_text.startswith("```"):
            clean_text = clean_text[3:]
        if clean_text.endswith("```"):
            clean_text = clean_text[:-3]
        clean_text = clean_text.strip()
            
        try:
            parsed_result = json.loads(clean_text)
            
            # The model used is tricky to get directly from the wrapper since it auto-selects,
            # but we can get it from the last recorded stat
            stats = openrouter.get_token_stats()
            model_used = "unknown"
            if stats.get("total_requests", 0) > 0 and getattr(openrouter, "_token_tracker", None):
                history = getattr(openrouter._token_tracker, "_history", [])
                if history:
                    model_used = history[-1].get("model", "unknown")
            
            return parsed_result, api_latency, model_used
        except json.JSONDecodeError as e:
            raise ValueError(f"API returned invalid JSON: {str(e)}\n\nResponse was: {response_text[:200]}")
            
    def _format_result(self, result: ExtractionResult) -> Dict[str, Any]:
        """Format local ExtractionResult into the API schema format."""
        return {
            "bundleName": result.bundle_name,
            "modules": result.modules,
            "extractedStructure": result.extracted_structure
        }


# Singleton
hybrid_orchestrator = HybridOrchestrator()
