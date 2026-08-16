"""
app/services/ai/model_router.py — Intelligent Multi-Provider Model Router

Deterministic, server-side routing. No LLM is called to make routing decisions.

Routing algorithm:
  1. Hard-filter providers by required capabilities
  2. Hard-filter providers that are health-unavailable
  3. Score remaining candidates (capability match + quality + latency + cost + priority)
  4. Apply role-based env-var overrides
  5. Return ranked list (primary + fallbacks)

The router NEVER hard-codes model names — all models come from env vars via ProviderRegistry.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import List, Optional, Dict, Any, Set

from app.core.config import settings
from app.services.ai.provider_registry import (
    ModelCapability, CostClass, LatencyClass, ProviderEntry, provider_registry
)
from app.services.ai.provider_health import provider_health, ProviderHealthState

logger = logging.getLogger("ai_backend.model_router")


# ── Task Requirement Descriptor ───────────────────────────────────────────────

@dataclass
class TaskRequirement:
    """
    Describes what a task needs from a provider.
    
    Filled by each agent or the ChatEngine based on actual task properties.
    Never filled by an LLM.
    """
    task_type: str                      # "planning"|"data"|"analytics"|"validation"|"form"|"knowledge"|"response"|"general"
    complexity: str = "moderate"        # "simple"|"moderate"|"complex"
    requires_tools: bool = False
    requires_structured_output: bool = False
    requires_vision: bool = False
    requires_reasoning: bool = False
    requires_embeddings: bool = False
    latency_priority: str = "medium"    # "low"|"medium"|"high"
    quality_priority: str = "medium"    # "low"|"medium"|"high"
    preferred_provider: Optional[str] = None   # Explicit role override from env var
    agent_name: Optional[str] = None   # For observability

    @property
    def required_capabilities(self) -> Set[ModelCapability]:
        caps = {ModelCapability.GENERAL_CHAT}
        if self.requires_tools:
            caps.add(ModelCapability.TOOL_CALLING)
        if self.requires_structured_output:
            caps.add(ModelCapability.STRUCTURED_OUTPUT)
        if self.requires_vision:
            caps.add(ModelCapability.VISION)
        if self.requires_reasoning:
            caps.add(ModelCapability.REASONING)
        if self.requires_embeddings:
            caps.add(ModelCapability.EMBEDDINGS)
        return caps


# ── Role → Default Provider Mapping ──────────────────────────────────────────

_ROLE_DEFAULTS: Dict[str, str] = {
    "planning":   "AI_PLANNER_PROVIDER",
    "supervisor": "AI_SUPERVISOR_PROVIDER",
    "data":       "AI_DATA_PROVIDER",
    "analytics":  "AI_ANALYTICS_PROVIDER",
    "form":       "AI_FORM_PROVIDER",
    "validation": "AI_VALIDATION_PROVIDER",
    "knowledge":  "AI_KNOWLEDGE_PROVIDER",
    "response":   "AI_DATA_PROVIDER",
    "general":    "AI_DEFAULT_PROVIDER",
}


def _role_override(task_type: str) -> Optional[str]:
    """
    Check if an env-var override forces a specific provider for this task type.
    Returns provider name string (e.g., "gemini") or None.
    Priority: AI_ROLE_<TYPE>_PROVIDER > AI_<TYPE>_PROVIDER > None
    """
    # First check role-specific override
    role_key = f"AI_ROLE_{task_type.upper()}_PROVIDER"
    role_val = getattr(settings, role_key, "") or ""
    if role_val.strip():
        return role_val.strip()
    
    # Then check default assignment
    default_key = _ROLE_DEFAULTS.get(task_type)
    if default_key:
        default_val = getattr(settings, default_key, "") or ""
        if default_val.strip():
            return default_val.strip()
    
    return None


# ── Scoring ───────────────────────────────────────────────────────────────────

def _score_entry(entry: ProviderEntry, req: TaskRequirement) -> float:
    """
    Score a provider entry for a given task requirement.
    Higher = better.
    
    Never calls an LLM. Purely algorithmic.
    """
    score = 100.0

    # 1. Capability bonus (beyond required, extra capabilities are a plus)
    all_caps = entry.capabilities
    required_caps = req.required_capabilities
    matched = len(required_caps & all_caps)
    score += matched * 5.0

    # 2. Quality priority alignment
    if req.quality_priority == "high":
        # Prefer reasoning-capable models for high-quality tasks
        if ModelCapability.REASONING in all_caps:
            score += 20.0
        if ModelCapability.PLANNING in all_caps:
            score += 10.0
    elif req.quality_priority == "low":
        # Low quality → fast response preferred
        if ModelCapability.FAST_RESPONSE in all_caps:
            score += 15.0

    # 3. Latency priority
    if req.latency_priority == "high":
        if entry.latency_class == LatencyClass.VERY_FAST:
            score += 25.0
        elif entry.latency_class == LatencyClass.FAST:
            score += 15.0
        elif entry.latency_class == LatencyClass.SLOW:
            score -= 20.0
    elif req.latency_priority == "low":
        # Low latency priority = we can afford slower, higher quality
        if entry.latency_class in (LatencyClass.VERY_FAST, LatencyClass.FAST):
            score += 5.0

    # 4. Cost class (prefer free)
    if entry.cost_class == CostClass.FREE:
        score += 10.0
    elif entry.cost_class == CostClass.LOW:
        score += 5.0
    elif entry.cost_class == CostClass.HIGH:
        score -= 10.0

    # 5. Complexity alignment
    if req.complexity == "complex":
        if ModelCapability.REASONING in all_caps:
            score += 15.0
        if ModelCapability.LONG_CONTEXT in all_caps:
            score += 5.0
    elif req.complexity == "simple":
        if ModelCapability.FAST_RESPONSE in all_caps:
            score += 10.0

    # 6. Provider priority (lower priority number = configured as better)
    score -= entry.priority * 2.0

    # 7. Health state penalty
    state = provider_health.get_state(entry.provider)
    if state == ProviderHealthState.DEGRADED:
        score -= 15.0
    elif state == ProviderHealthState.RATE_LIMITED:
        score -= 1000.0  # Effectively remove from selection
    elif state == ProviderHealthState.TIMEOUT:
        score -= 50.0
    elif state == ProviderHealthState.UNAVAILABLE:
        score -= 1000.0  # Effectively remove
    elif state == ProviderHealthState.DISABLED:
        score -= 10000.0  # Hard exclude

    return score


# ── Router ────────────────────────────────────────────────────────────────────

class ModelRouter:
    """
    Intelligent multi-provider model router.
    
    All routing decisions are deterministic and server-side.
    No LLM is called to decide which LLM to call.
    """

    def select(self, req: TaskRequirement) -> Optional[ProviderEntry]:
        """Select the single best provider for a task requirement."""
        ranked = self.select_with_fallbacks(req)
        return ranked[0] if ranked else None

    def select_with_fallbacks(self, req: TaskRequirement) -> List[ProviderEntry]:
        """
        Return an ordered list of providers to try (primary first, then fallbacks).
        
        Algorithm:
          1. Check for explicit role override (env var)
          2. Hard-filter by required capabilities
          3. Hard-filter by health availability
          4. Score and rank remaining candidates
          5. Append final safety net (openrouter) if not already present
        """
        all_entries = provider_registry.get_all()
        
        # 1. Check for role override
        override_provider = req.preferred_provider or _role_override(req.task_type)
        
        if override_provider:
            override_entries = [e for e in all_entries if e.provider == override_provider and e.enabled]
            if override_entries:
                # Check the override provider actually has required capabilities
                override_with_caps = [
                    e for e in override_entries
                    if req.required_capabilities.issubset(e.capabilities)
                    and provider_health.is_available(e.provider)
                ]
                if override_with_caps:
                    # Log and use override
                    logger.info(
                        f"[ModelRouter] task={req.task_type} → override provider={override_provider} "
                        f"(model={override_with_caps[0].model})"
                    )
                    # Still compute fallbacks from remaining providers
                    fallbacks = self._rank_fallbacks(all_entries, req, exclude_provider=override_provider)
                    return override_with_caps + fallbacks
                else:
                    logger.warning(
                        f"[ModelRouter] Override provider '{override_provider}' lacks required capabilities "
                        f"{req.required_capabilities} — falling back to auto-routing"
                    )

        # 2. Filter by required capabilities
        capable_entries = [
            e for e in all_entries
            if e.enabled and req.required_capabilities.issubset(e.capabilities)
        ]
        
        if not capable_entries:
            # Degrade gracefully: relax structured_output requirement if it's the only blocker
            logger.warning(
                f"[ModelRouter] No providers with full capabilities {req.required_capabilities} for task={req.task_type}. "
                f"Relaxing requirements."
            )
            capable_entries = [e for e in all_entries if e.enabled]
        
        # 3. Filter by health availability
        available_entries = [
            e for e in capable_entries
            if provider_health.is_available(e.provider)
        ]
        
        if not available_entries:
            # All providers with required caps are down — use anything available
            logger.error(f"[ModelRouter] All capable providers unavailable for task={req.task_type}. Using any available provider.")
            available_entries = [e for e in all_entries if e.enabled and provider_health.is_available(e.provider)]
        
        # 4. Score and rank
        scored = sorted(available_entries, key=lambda e: _score_entry(e, req), reverse=True)
        
        # 5. Ensure OpenRouter is in fallback chain as last resort
        openrouter_entries = [e for e in all_entries if e.provider == "openrouter" and e.enabled]
        if openrouter_entries and scored and scored[-1].provider != "openrouter":
            # Add it if not already in list
            scored_ids = {e.id for e in scored}
            for or_entry in openrouter_entries:
                if or_entry.id not in scored_ids:
                    scored.append(or_entry)

        if scored:
            logger.info(
                f"[ModelRouter] task={req.task_type} complexity={req.complexity} "
                f"→ primary={scored[0].provider}:{scored[0].model} "
                f"(fallbacks={len(scored)-1})"
            )
        else:
            logger.error(f"[ModelRouter] No providers available for task={req.task_type}")
        
        return scored

    def _rank_fallbacks(
        self, all_entries: List[ProviderEntry], req: TaskRequirement, exclude_provider: str
    ) -> List[ProviderEntry]:
        """Score and rank all entries EXCEPT the excluded provider."""
        candidates = [
            e for e in all_entries
            if e.enabled and e.provider != exclude_provider
            and provider_health.is_available(e.provider)
        ]
        return sorted(candidates, key=lambda e: _score_entry(e, req), reverse=True)

    def get_provider_for_role(self, role: str) -> Optional[str]:
        """Return configured provider name for a given agent role."""
        return _role_override(role)

    def get_routing_summary(self) -> Dict[str, Any]:
        """Return current routing configuration for status endpoints."""
        return {
            "registered_providers": [
                {
                    "provider": e.provider,
                    "model": e.model,
                    "capabilities": [c.value for c in e.capabilities],
                    "cost_class": e.cost_class,
                    "latency_class": e.latency_class,
                    "priority": e.priority,
                    "health": provider_health.get_state(e.provider).value,
                    "available": provider_health.is_available(e.provider),
                }
                for e in provider_registry.get_all()
            ],
            "role_assignments": {
                role: _role_override(role) or "auto"
                for role in _ROLE_DEFAULTS.keys()
            },
        }


# ── Singleton ─────────────────────────────────────────────────────────────────

model_router = ModelRouter()
