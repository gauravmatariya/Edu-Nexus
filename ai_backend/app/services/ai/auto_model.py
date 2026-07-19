"""
AutoModelSelector — God Level Model Selection Engine
=====================================================
Automatically selects the optimal AI model based on:
  - Document size & complexity
  - Vision/multimodal requirements
  - JSON mode support
  - Model health & success history
  - Cost optimization preferences
  - Speed vs quality trade-offs

Includes ModelHealthTracker for circuit-breaker patterns:
  - Tracks success/failure per model
  - Temporarily blacklists models that fail 3+ times
  - Auto-recovers after cooldown period
"""

import time
import logging
from dataclasses import dataclass, field
from typing import List, Optional, Dict
from collections import defaultdict
from enum import Enum

logger = logging.getLogger("ai_backend.auto_model")


# ═══════════════════════════════════════════════════════════════════
# Model Strategy Enum
# ═══════════════════════════════════════════════════════════════════

class ModelStrategy(str, Enum):
    AUTO = "auto"                    # Intelligent auto-selection (default)
    MANUAL = "manual"                # Use only the configured default model
    COST_OPTIMIZED = "cost_optimized"  # Prefer free models always
    QUALITY_FIRST = "quality_first"  # Prefer highest-quality model


# ═══════════════════════════════════════════════════════════════════
# Model Capability Dataclass
# ═══════════════════════════════════════════════════════════════════

@dataclass
class ModelCapability:
    """Metadata about an AI model's capabilities and characteristics."""
    model_id: str
    display_name: str
    context_window: int          # Max tokens the model can handle
    supports_json_mode: bool     # Can return structured JSON reliably
    supports_vision: bool        # Can process images/PDFs visually
    is_free: bool                # Free tier on OpenRouter
    speed_tier: int              # 1=fastest, 5=slowest
    quality_tier: int            # 1=basic, 5=best
    cost_per_1k_tokens: float    # Cost in USD (0 for free)
    max_output_tokens: int = 4096
    notes: str = ""


# ═══════════════════════════════════════════════════════════════════
# Model Registry — Pre-configured models
# ═══════════════════════════════════════════════════════════════════

MODEL_REGISTRY: Dict[str, ModelCapability] = {
    # ── Free Tier Models ──
    "google/gemma-4-31b-it:free": ModelCapability(
        model_id="google/gemma-4-31b-it:free",
        display_name="Gemma 4 31B IT",
        context_window=131072,
        supports_json_mode=True,
        supports_vision=True,
        is_free=True,
        speed_tier=2,
        quality_tier=4,
        cost_per_1k_tokens=0.0,
        max_output_tokens=8192,
        notes="Google's latest free model — excellent for structured extraction"
    ),
    "meta-llama/llama-3.3-70b-instruct:free": ModelCapability(
        model_id="meta-llama/llama-3.3-70b-instruct:free",
        display_name="Llama 3.3 70B",
        context_window=131072,
        supports_json_mode=True,
        supports_vision=False,
        is_free=True,
        speed_tier=2,
        quality_tier=4,
        cost_per_1k_tokens=0.0,
        max_output_tokens=4096,
        notes="Meta's flagship — great JSON output, no vision"
    ),
    "deepseek/deepseek-chat-v3-0324:free": ModelCapability(
        model_id="deepseek/deepseek-chat-v3-0324:free",
        display_name="DeepSeek V3",
        context_window=131072,
        supports_json_mode=True,
        supports_vision=False,
        is_free=True,
        speed_tier=2,
        quality_tier=4,
        cost_per_1k_tokens=0.0,
        max_output_tokens=8192,
        notes="DeepSeek's top model — excellent reasoning"
    ),
    "qwen/qwen3-32b:free": ModelCapability(
        model_id="qwen/qwen3-32b:free",
        display_name="Qwen 3 32B",
        context_window=40960,
        supports_json_mode=True,
        supports_vision=False,
        is_free=True,
        speed_tier=2,
        quality_tier=3,
        cost_per_1k_tokens=0.0,
        max_output_tokens=4096,
        notes="Alibaba's competitive free model"
    ),
    "microsoft/phi-4-multimodal-instruct:free": ModelCapability(
        model_id="microsoft/phi-4-multimodal-instruct:free",
        display_name="Phi-4 Multimodal",
        context_window=131072,
        supports_json_mode=True,
        supports_vision=True,
        is_free=True,
        speed_tier=1,
        quality_tier=3,
        cost_per_1k_tokens=0.0,
        max_output_tokens=4096,
        notes="Microsoft's compact multimodal — fast with vision"
    ),
    "google/gemini-2.5-flash:free": ModelCapability(
        model_id="google/gemini-2.5-flash:free",
        display_name="Gemini 2.5 Flash",
        context_window=1048576,
        supports_json_mode=True,
        supports_vision=True,
        is_free=True,
        speed_tier=1,
        quality_tier=4,
        cost_per_1k_tokens=0.0,
        max_output_tokens=8192,
        notes="Google's fastest — massive context, vision, and JSON"
    ),

    # ── Paid Tier Models (for quality_first strategy) ──
    "google/gemini-2.5-pro-preview": ModelCapability(
        model_id="google/gemini-2.5-pro-preview",
        display_name="Gemini 2.5 Pro",
        context_window=1048576,
        supports_json_mode=True,
        supports_vision=True,
        is_free=False,
        speed_tier=3,
        quality_tier=5,
        cost_per_1k_tokens=0.00125,
        max_output_tokens=16384,
        notes="Google's best — premium quality"
    ),
    "anthropic/claude-sonnet-4": ModelCapability(
        model_id="anthropic/claude-sonnet-4",
        display_name="Claude Sonnet 4",
        context_window=200000,
        supports_json_mode=True,
        supports_vision=True,
        is_free=False,
        speed_tier=3,
        quality_tier=5,
        cost_per_1k_tokens=0.003,
        max_output_tokens=16384,
        notes="Anthropic's best — excellent structured output"
    ),
    "openai/gpt-4.1-mini": ModelCapability(
        model_id="openai/gpt-4.1-mini",
        display_name="GPT-4.1 Mini",
        context_window=1047576,
        supports_json_mode=True,
        supports_vision=True,
        is_free=False,
        speed_tier=2,
        quality_tier=4,
        cost_per_1k_tokens=0.0004,
        max_output_tokens=16384,
        notes="OpenAI's efficient model — good balance"
    ),
}


# ═══════════════════════════════════════════════════════════════════
# Model Health Tracker — Circuit Breaker Pattern
# ═══════════════════════════════════════════════════════════════════

class ModelHealthTracker:
    """
    Tracks model success/failure rates and implements circuit-breaker logic.
    
    - Models that fail 3+ consecutive times are temporarily blacklisted
    - Blacklist auto-expires after COOLDOWN_SECONDS
    - Records latency stats per model for optimization
    """
    
    MAX_CONSECUTIVE_FAILURES = 3
    COOLDOWN_SECONDS = 300  # 5 minutes
    
    def __init__(self):
        self._success_count: Dict[str, int] = defaultdict(int)
        self._failure_count: Dict[str, int] = defaultdict(int)
        self._consecutive_failures: Dict[str, int] = defaultdict(int)
        self._blacklisted_until: Dict[str, float] = {}
        self._latencies: Dict[str, list] = defaultdict(list)
        self._last_used_model: Optional[str] = None
    
    def report_success(self, model_id: str, latency_ms: float = 0):
        """Record a successful API call for this model."""
        self._success_count[model_id] += 1
        self._consecutive_failures[model_id] = 0
        self._last_used_model = model_id
        
        if latency_ms > 0:
            # Keep last 50 latency samples per model
            latencies = self._latencies[model_id]
            latencies.append(latency_ms)
            if len(latencies) > 50:
                self._latencies[model_id] = latencies[-50:]
        
        # Remove from blacklist if present
        self._blacklisted_until.pop(model_id, None)
        
        logger.debug(f"Model {model_id} — success recorded (total: {self._success_count[model_id]})")
    
    def report_failure(self, model_id: str, error: str = ""):
        """Record a failed API call. May trigger blacklisting."""
        self._failure_count[model_id] += 1
        self._consecutive_failures[model_id] += 1
        
        consecutive = self._consecutive_failures[model_id]
        logger.warning(
            f"Model {model_id} — failure #{consecutive} "
            f"(total failures: {self._failure_count[model_id]}): {error[:100]}"
        )
        
        if consecutive >= self.MAX_CONSECUTIVE_FAILURES:
            cooldown_until = time.time() + self.COOLDOWN_SECONDS
            self._blacklisted_until[model_id] = cooldown_until
            logger.warning(
                f"Model {model_id} — BLACKLISTED for {self.COOLDOWN_SECONDS}s "
                f"after {consecutive} consecutive failures"
            )
    
    def is_healthy(self, model_id: str) -> bool:
        """Check if a model is healthy (not blacklisted or cooldown expired)."""
        if model_id not in self._blacklisted_until:
            return True
        
        blacklisted_until = self._blacklisted_until[model_id]
        if time.time() >= blacklisted_until:
            # Cooldown expired — give it another chance
            del self._blacklisted_until[model_id]
            self._consecutive_failures[model_id] = 0
            logger.info(f"Model {model_id} — cooldown expired, re-enabling")
            return True
        
        return False
    
    def get_avg_latency(self, model_id: str) -> float:
        """Get average latency in ms for a model."""
        latencies = self._latencies.get(model_id, [])
        if not latencies:
            return 0.0
        return sum(latencies) / len(latencies)
    
    def get_success_rate(self, model_id: str) -> float:
        """Get success rate (0-100) for a model."""
        total = self._success_count[model_id] + self._failure_count[model_id]
        if total == 0:
            return 100.0  # Unknown = assume healthy
        return (self._success_count[model_id] / total) * 100
    
    def get_health_report(self) -> Dict[str, dict]:
        """Generate a health report for all tracked models."""
        report = {}
        all_models = set(list(self._success_count.keys()) + list(self._failure_count.keys()))
        
        for model_id in all_models:
            report[model_id] = {
                "healthy": self.is_healthy(model_id),
                "success_count": self._success_count[model_id],
                "failure_count": self._failure_count[model_id],
                "consecutive_failures": self._consecutive_failures[model_id],
                "success_rate": round(self.get_success_rate(model_id), 1),
                "avg_latency_ms": round(self.get_avg_latency(model_id), 0),
                "blacklisted": model_id in self._blacklisted_until,
            }
        
        return report


# ═══════════════════════════════════════════════════════════════════
# Document Context for Model Selection
# ═══════════════════════════════════════════════════════════════════

@dataclass
class DocumentContext:
    """Context about the document being processed, used for model selection."""
    text_length: int = 0
    needs_vision: bool = False
    needs_json_mode: bool = True
    file_type: str = "text"        # pdf, image, docx, spreadsheet, text
    has_tables: bool = False
    has_complex_structure: bool = False
    is_scanned: bool = False


# ═══════════════════════════════════════════════════════════════════
# Auto Model Selector — The Brain
# ═══════════════════════════════════════════════════════════════════

class AutoModelSelector:
    """
    Intelligent model selection engine.
    
    Evaluates document characteristics against model capabilities
    and health status to pick the optimal model for each request.
    """
    
    def __init__(self):
        self.health_tracker = ModelHealthTracker()
    
    def select(
        self,
        context: DocumentContext,
        strategy: str = "auto",
        prefer_free: bool = True,
        configured_default: str = "",
        configured_fallbacks: List[str] = None,
    ) -> List[str]:
        """
        Select an ordered list of models to try, best first.
        
        Args:
            context: Document characteristics
            strategy: Selection strategy (auto/manual/cost_optimized/quality_first)
            prefer_free: Whether to prefer free models
            configured_default: The user-configured default model from .env
            configured_fallbacks: User-configured fallback models from .env
            
        Returns:
            List[str]: Ordered list of model IDs to try
        """
        configured_fallbacks = configured_fallbacks or []
        
        # ── Manual mode: just use configured models ──
        if strategy == ModelStrategy.MANUAL:
            models = []
            if configured_default:
                models.append(configured_default)
            models.extend([m for m in configured_fallbacks if m not in models])
            return models if models else [self._get_best_free_model(context)]
        
        # ── Auto/Cost/Quality modes: intelligent selection ──
        candidates = self._filter_candidates(context, strategy, prefer_free)
        
        # Score and rank candidates
        scored = []
        for model in candidates:
            score = self._score_model(model, context, strategy)
            scored.append((model.model_id, score))
        
        scored.sort(key=lambda x: x[1], reverse=True)
        
        # Build final ordered list
        result = []
        
        # If configured default is healthy, put it first (user preference respected)
        if configured_default and self.health_tracker.is_healthy(configured_default):
            result.append(configured_default)
        
        # Add scored models
        for model_id, score in scored:
            if model_id not in result and self.health_tracker.is_healthy(model_id):
                result.append(model_id)
        
        # Add configured fallbacks as safety net
        for fb in configured_fallbacks:
            if fb not in result and self.health_tracker.is_healthy(fb):
                result.append(fb)
        
        # Emergency: if everything is blacklisted, return configured models anyway
        if not result:
            logger.warning("All models blacklisted — forcing configured defaults")
            if configured_default:
                result.append(configured_default)
            result.extend(configured_fallbacks)
        
        logger.info(
            f"AutoModel selected {len(result)} models | "
            f"Strategy: {strategy} | Vision: {context.needs_vision} | "
            f"TextLen: {context.text_length} | Order: {result[:3]}"
        )
        
        return result
    
    def _filter_candidates(
        self, context: DocumentContext, strategy: str, prefer_free: bool
    ) -> List[ModelCapability]:
        """Filter models based on hard requirements."""
        candidates = []
        
        for model in MODEL_REGISTRY.values():
            # Hard filter: vision requirement
            if context.needs_vision and not model.supports_vision:
                continue
            
            # Hard filter: JSON mode requirement
            if context.needs_json_mode and not model.supports_json_mode:
                continue
            
            # Hard filter: context window (rough estimate: 1 char ≈ 0.3 tokens)
            estimated_tokens = int(context.text_length * 0.3)
            if estimated_tokens > model.context_window * 0.8:  # 80% safety margin
                continue
            
            # Soft filter: cost preference
            if strategy == ModelStrategy.COST_OPTIMIZED and not model.is_free:
                continue
            
            if prefer_free and not model.is_free and strategy != ModelStrategy.QUALITY_FIRST:
                # Still allow paid models but they'll be scored lower
                pass
            
            candidates.append(model)
        
        return candidates
    
    def _score_model(
        self, model: ModelCapability, context: DocumentContext, strategy: str
    ) -> float:
        """Score a model for the given context. Higher = better."""
        score = 50.0  # Base score
        
        # ── Quality scoring ──
        score += model.quality_tier * 8  # 8-40 points
        
        # ── Speed scoring ──
        speed_bonus = (6 - model.speed_tier) * 4  # Faster = higher
        score += speed_bonus
        
        # ── Cost scoring ──
        if model.is_free:
            score += 15  # Free tier bonus
        
        # ── Vision match bonus ──
        if context.needs_vision and model.supports_vision:
            score += 20  # Big bonus for matching vision need
        
        # ── Context window adequacy ──
        estimated_tokens = int(context.text_length * 0.3)
        if model.context_window > estimated_tokens * 3:
            score += 5  # Comfortable headroom
        
        # ── Strategy modifiers ──
        if strategy == ModelStrategy.QUALITY_FIRST:
            score += model.quality_tier * 10  # Double quality weight
        elif strategy == ModelStrategy.COST_OPTIMIZED:
            if model.is_free:
                score += 25
        
        # ── Health-based scoring ──
        success_rate = self.health_tracker.get_success_rate(model.model_id)
        score += (success_rate / 100) * 10  # 0-10 points
        
        avg_latency = self.health_tracker.get_avg_latency(model.model_id)
        if avg_latency > 0:
            # Penalize slow models (>30s = -10 points, <5s = +5 points)
            if avg_latency < 5000:
                score += 5
            elif avg_latency > 30000:
                score -= 10
        
        return score
    
    def _get_best_free_model(self, context: DocumentContext) -> str:
        """Emergency fallback: get the best free model."""
        for model in MODEL_REGISTRY.values():
            if model.is_free and model.supports_json_mode:
                if context.needs_vision and not model.supports_vision:
                    continue
                return model.model_id
        
        # Absolute fallback
        return "google/gemma-4-31b-it:free"
    
    def get_model_info(self, model_id: str) -> Optional[ModelCapability]:
        """Get capability info for a model."""
        return MODEL_REGISTRY.get(model_id)
    
    def get_status(self) -> dict:
        """Get full status report for the status endpoint."""
        return {
            "total_registered_models": len(MODEL_REGISTRY),
            "free_models": sum(1 for m in MODEL_REGISTRY.values() if m.is_free),
            "vision_models": sum(1 for m in MODEL_REGISTRY.values() if m.supports_vision),
            "model_health": self.health_tracker.get_health_report(),
            "registry": {
                mid: {
                    "name": m.display_name,
                    "free": m.is_free,
                    "vision": m.supports_vision,
                    "quality": m.quality_tier,
                    "context_window": m.context_window,
                }
                for mid, m in MODEL_REGISTRY.items()
            }
        }


# ═══════════════════════════════════════════════════════════════════
# Singleton Instance
# ═══════════════════════════════════════════════════════════════════

auto_model_selector = AutoModelSelector()
