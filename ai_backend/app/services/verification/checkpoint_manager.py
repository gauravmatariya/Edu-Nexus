"""
app/services/verification/checkpoint_manager.py — Step 10: Checkpoint Manager

Persists workflow progress to MongoDB.
Allows deterministic calculation of final task status based on actual execution history.
"""

from __future__ import annotations

import logging
from typing import List, Dict, Any

from app.services.verification.models import TaskCheckpoint, CheckpointStatus, TaskFinalStatus

logger = logging.getLogger("ai_backend.verification.checkpoint_manager")


class CheckpointManager:
    """
    Manages persistence and retrieval of task step checkpoints.
    """

    def __init__(self):
        # In-memory store for demonstration/testing.
        # In a real system, this writes to MongoDB (ai_audit_logs or a dedicated collection).
        self._checkpoints: Dict[str, List[TaskCheckpoint]] = {}

    async def save_checkpoint(self, checkpoint: TaskCheckpoint) -> None:
        """
        Save or update a checkpoint in the database.
        """
        if checkpoint.task_id not in self._checkpoints:
            self._checkpoints[checkpoint.task_id] = []

        # Update if exists, else append
        existing = [c for c in self._checkpoints[checkpoint.task_id] if c.step_name == checkpoint.step_name]
        if existing:
            idx = self._checkpoints[checkpoint.task_id].index(existing[0])
            self._checkpoints[checkpoint.task_id][idx] = checkpoint
        else:
            self._checkpoints[checkpoint.task_id].append(checkpoint)

        logger.debug(
            "[CheckpointManager] Saved checkpoint for task_id=%s, step=%s, status=%s",
            checkpoint.task_id, checkpoint.step_name, checkpoint.status.value
        )

    async def get_checkpoints(self, task_id: str) -> List[TaskCheckpoint]:
        """
        Retrieve all checkpoints for a task.
        """
        return self._checkpoints.get(task_id, [])

    def get_task_final_status(self, checkpoints: List[TaskCheckpoint]) -> TaskFinalStatus:
        """
        Determine the final task status deterministically from a list of its checkpoints.
        This prevents the LLM from fabricating a successful final status.
        """
        if not checkpoints:
            return TaskFinalStatus.NOT_VERIFIED

        total_steps = len(checkpoints)
        completed_steps = sum(1 for c in checkpoints if c.status in (CheckpointStatus.COMPLETED, CheckpointStatus.RECONCILED))
        failed_steps = sum(1 for c in checkpoints if c.status == CheckpointStatus.FAILED)
        blocked_steps = sum(1 for c in checkpoints if c.status == CheckpointStatus.BLOCKED)
        has_warnings = any(c.has_warnings() for c in checkpoints)

        if completed_steps == total_steps:
            return TaskFinalStatus.COMPLETED_WITH_WARNINGS if has_warnings else TaskFinalStatus.COMPLETED
        elif failed_steps == total_steps:
            return TaskFinalStatus.FAILED
        elif blocked_steps > 0:
            return TaskFinalStatus.BLOCKED
        elif completed_steps > 0:
            return TaskFinalStatus.PARTIALLY_COMPLETED
        elif failed_steps > 0:
            return TaskFinalStatus.FAILED

        return TaskFinalStatus.NOT_VERIFIED


# ── Singleton ─────────────────────────────────────────────────────────────────

checkpoint_manager = CheckpointManager()
