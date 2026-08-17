"""
app/services/verification/retry_executor.py — Step 10: Retry Executor

Bounded retry loop with circuit breaker logic.
Enforces limits from TaskBudget.
"""

from __future__ import annotations

import logging
import asyncio
from typing import Callable, Any, Dict, Awaitable, Optional

from app.services.verification.models import RetryDecision, RepairAttempt, ErrorCategory

logger = logging.getLogger("ai_backend.verification.retry_executor")

# After this many consecutive failures, trip the circuit breaker and stop.
CIRCUIT_BREAKER_THRESHOLD = 3


class RetryExecutor:
    """
    Executes a function with bounded retries, backoff, and circuit breaking.
    """

    def __init__(self):
        self._consecutive_failures = 0

    async def execute_with_retry(
        self,
        task_id: str,
        step_name: str,
        func: Callable[..., Awaitable[Any]],
        args: Dict[str, Any],
        max_attempts: int,
        planner_func: Callable[[str, int, int], Tuple[RetryDecision, ErrorCategory]],
        # The planner_func should be repair_planner.plan_repair (bound or wrapper)
    ) -> Any:
        """
        Execute an async function, applying the repair planner's retry logic if it fails.
        """
        attempt = 1
        current_args = args.copy()

        while attempt <= max_attempts:
            if self._consecutive_failures >= CIRCUIT_BREAKER_THRESHOLD:
                logger.error("[RetryExecutor] Circuit breaker tripped! Aborting execution.")
                raise Exception("Circuit breaker tripped due to excessive consecutive failures.")

            try:
                logger.info("[RetryExecutor] task=%s step=%s attempt=%d/%d", task_id, step_name, attempt, max_attempts)
                result = await func(**current_args)

                # Reset circuit breaker on success
                self._consecutive_failures = 0
                return result

            except Exception as e:
                self._consecutive_failures += 1
                error_msg = str(e)
                logger.warning("[RetryExecutor] Execution failed: %s", error_msg)

                # Consult planner
                decision, category = planner_func(error_msg, attempt, max_attempts)

                # Record attempt (in a full implementation, this might be saved to a DB)
                repair_attempt = RepairAttempt(
                    task_id=task_id,
                    step_name=step_name,
                    attempt_number=attempt,
                    strategy=decision,
                    error_category=category,
                    original_error=error_msg,
                )
                logger.info("[RetryExecutor] Logged repair attempt: %s", repair_attempt.model_dump_json())

                if decision == RetryDecision.STOP:
                    logger.error("[RetryExecutor] Planner decided to STOP.")
                    raise e
                elif decision == RetryDecision.ASK_USER:
                    logger.info("[RetryExecutor] Planner decided to ASK_USER.")
                    raise Exception(f"Action requires user clarification: {error_msg}")
                elif decision == RetryDecision.REPLAN:
                    logger.info("[RetryExecutor] Planner decided to REPLAN.")
                    raise Exception(f"Action requires replanning: {error_msg}")
                elif decision == RetryDecision.RETRY_SAME:
                    # Exponential backoff: 1s, 2s, 4s...
                    backoff = 2 ** (attempt - 1)
                    logger.info("[RetryExecutor] Retrying same args in %d seconds...", backoff)
                    await asyncio.sleep(backoff)
                elif decision == RetryDecision.RETRY_MODIFIED:
                    # In a complete implementation, we would invoke an LLM to fix the args here.
                    # For this step, we'll just log and try again (or fail if we can't fix them).
                    logger.warning("[RetryExecutor] RETRY_MODIFIED requested but auto-fix not implemented inline. Halting.")
                    raise e

            attempt += 1

        raise Exception(f"Max retries ({max_attempts}) exceeded for step {step_name}.")


# ── Singleton ─────────────────────────────────────────────────────────────────

retry_executor = RetryExecutor()
