"""
app/services/agents/task_graph.py — DAG-Based Task Execution Engine

Runs a directed acyclic graph (DAG) of agent tasks.

Features:
  - Dependency resolution (topological sort)
  - Parallel execution for independent nodes (bounded by AGENT_MAX_PARALLEL_TASKS)
  - Loop detection (A→B→A raises CycleError before execution)
  - Budget enforcement per step via TaskContext.budget
  - Structured event emission throughout execution
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Set

from app.core.config import settings
from app.services.agents.agent_context import (
    AgentMessage, AgentOutput, TaskContext, AgentEventType, BudgetExceededError
)
from app.services.ai.model_router import model_router, TaskRequirement
from app.services.verification import (
    verification_engine,
    retry_executor,
    checkpoint_manager,
    repair_planner,
    reconciliation_engine,
    TaskCheckpoint,
    CheckpointStatus,
    VerificationStatus,
)

logger = logging.getLogger("ai_backend.agents.task_graph")


# ── Task Node ─────────────────────────────────────────────────────────────────

class NodeStatus(str, Enum):
    PENDING    = "pending"
    WAITING    = "waiting"      # Blocked on a dependency
    RUNNING    = "running"
    COMPLETED  = "completed"
    FAILED     = "failed"
    SKIPPED    = "skipped"      # Skipped because a dependency failed


@dataclass
class TaskNode:
    """
    A single node in the task graph.
    
    Each node corresponds to one agent call.
    Dependencies are declared by node_id references.
    """
    node_id: str
    task_type: str                          # Maps to an agent via AgentRegistry
    purpose: str
    input_data: Dict[str, Any]
    depends_on: List[str] = field(default_factory=list)   # node_ids that must complete first
    
    # Execution state
    status: NodeStatus = NodeStatus.PENDING
    result: Optional[AgentOutput] = None
    started_at: Optional[float] = None
    completed_at: Optional[float] = None
    
    @property
    def elapsed_ms(self) -> Optional[float]:
        if self.started_at and self.completed_at:
            return round((self.completed_at - self.started_at) * 1000, 1)
        return None


# ── Cycle Detection ───────────────────────────────────────────────────────────

class CycleError(Exception):
    """Raised when a dependency cycle is detected in the task graph."""
    pass


def _detect_cycles(nodes: List[TaskNode]) -> None:
    """
    Detect cycles using DFS.
    Raises CycleError if any cycle is found.
    """
    node_map = {n.node_id: n for n in nodes}
    visited: Set[str] = set()
    rec_stack: Set[str] = set()  # Recursion stack

    def dfs(node_id: str):
        visited.add(node_id)
        rec_stack.add(node_id)
        node = node_map.get(node_id)
        if node:
            for dep_id in node.depends_on:
                if dep_id not in visited:
                    dfs(dep_id)
                elif dep_id in rec_stack:
                    raise CycleError(
                        f"Dependency cycle detected: {node_id} → {dep_id}. "
                        f"This is a loop protection violation."
                    )
        rec_stack.discard(node_id)

    for node in nodes:
        if node.node_id not in visited:
            dfs(node.node_id)


def _topological_sort(nodes: List[TaskNode]) -> List[List[TaskNode]]:
    """
    Topological sort returning layers of nodes that can run in parallel.
    Nodes in the same layer have no inter-dependencies.
    """
    node_map = {n.node_id: n for n in nodes}
    # Count incoming edges
    in_degree = {n.node_id: 0 for n in nodes}
    for node in nodes:
        for dep_id in node.depends_on:
            if dep_id in in_degree:
                in_degree[node.node_id] += 1

    layers: List[List[TaskNode]] = []
    processed: Set[str] = set()
    
    while len(processed) < len(nodes):
        # Find all nodes with 0 in-degree that haven't been processed
        layer = [
            n for n in nodes
            if n.node_id not in processed and
               all(dep in processed for dep in n.depends_on)
        ]
        if not layer:
            # This shouldn't happen if cycle detection passed
            remaining = [n.node_id for n in nodes if n.node_id not in processed]
            raise CycleError(f"Could not complete topological sort. Remaining nodes: {remaining}")
        
        layers.append(layer)
        for node in layer:
            processed.add(node.node_id)
    
    return layers


# ── Task Graph ────────────────────────────────────────────────────────────────

@dataclass
class TaskGraph:
    """
    A DAG of TaskNodes to be executed by the TaskGraph engine.
    
    Create with: TaskGraph.build(nodes)
    Execute with: await TaskGraph.execute(ctx)
    """
    nodes: List[TaskNode]
    
    @staticmethod
    def build(nodes: List[TaskNode]) -> "TaskGraph":
        """Validate and return a TaskGraph. Raises CycleError on dependency cycles."""
        _detect_cycles(nodes)
        return TaskGraph(nodes=nodes)
    
    async def execute(self, ctx: TaskContext) -> Dict[str, AgentOutput]:
        """
        Execute all nodes respecting dependencies.
        
        Returns: dict of node_id → AgentOutput
        
        - Independent nodes run in parallel (bounded by AGENT_MAX_PARALLEL_TASKS)
        - If a node fails, dependent nodes are SKIPPED
        - BudgetExceededError halts the entire graph
        """
        max_parallel = settings.AGENT_MAX_PARALLEL_TASKS
        
        # Get execution layers (each layer can run in parallel)
        layers = _topological_sort(self.nodes)
        node_map = {n.node_id: n for n in self.nodes}
        results: Dict[str, AgentOutput] = {}
        failed_nodes: Set[str] = set()
        
        ctx.emit(AgentEventType.TASK_STARTED, "TaskGraph", {
            "node_count": len(self.nodes),
            "layer_count": len(layers),
        })
        
        for layer_idx, layer in enumerate(layers):
            logger.info(f"[TaskGraph] Layer {layer_idx+1}/{len(layers)}: {[n.node_id for n in layer]}")
            
            # Filter out nodes whose dependencies failed
            nodes_to_run = []
            for node in layer:
                deps_failed = any(dep in failed_nodes for dep in node.depends_on)
                if deps_failed:
                    node.status = NodeStatus.SKIPPED
                    logger.warning(f"[TaskGraph] Skipping {node.node_id} — dependency failed")
                    ctx.emit(AgentEventType.AGENT_FAILED, node.task_type, {
                        "node_id": node.node_id, "reason": "dependency_failed"
                    })
                    results[node.node_id] = AgentOutput.failure(
                        node.task_type, ctx.task_id,
                        f"Skipped: dependency {node.depends_on} failed"
                    )
                else:
                    nodes_to_run.append(node)
            
            if not nodes_to_run:
                continue
            
            # Run layer in parallel (bounded)
            semaphore = asyncio.Semaphore(max_parallel)
            
            async def run_node(node: TaskNode) -> tuple[str, AgentOutput]:
                async with semaphore:
                    return node.node_id, await self._execute_node(node, ctx, results)
            
            try:
                layer_results = await asyncio.gather(
                    *[run_node(n) for n in nodes_to_run],
                    return_exceptions=True,
                )
            except BudgetExceededError:
                raise  # Propagate budget exceeded to supervisor
            
            for outcome in layer_results:
                if isinstance(outcome, BudgetExceededError):
                    raise outcome
                elif isinstance(outcome, Exception):
                    logger.error(f"[TaskGraph] Unexpected layer error: {outcome}")
                elif isinstance(outcome, tuple):
                    node_id, output = outcome
                    results[node_id] = output
                    if not output.success:
                        failed_nodes.add(node_id)
        
        ctx.emit(AgentEventType.TASK_COMPLETED, "TaskGraph", {
            "successful": sum(1 for r in results.values() if r.success),
            "failed": sum(1 for r in results.values() if not r.success),
            "total": len(results),
        })
        
        return results
    
    async def _execute_node(
        self, node: TaskNode, ctx: TaskContext, prior_results: Dict[str, AgentOutput]
    ) -> AgentOutput:
        """Execute a single node with retry and verification."""
        
        async def _run_agent() -> AgentOutput:
            agent = agent_registry.get_agent(node.task_type)
            if agent is None:
                raise Exception(f"No agent registered for task_type='{node.task_type}'")
            
            # Enrich input_data with dependency results
            enriched_input = dict(node.input_data)
            for dep_id in node.depends_on:
                dep_result = prior_results.get(dep_id)
                if dep_result and dep_result.success and dep_result.data:
                    enriched_input[f"dep_{dep_id}"] = dep_result.data
            
            message = AgentMessage.create(
                task_id=ctx.task_id,
                from_agent="TaskGraph",
                to_agent=agent.name,
                purpose=node.purpose,
                input_data=enriched_input,
            )
            
            node.status = NodeStatus.RUNNING
            node.started_at = time.time()
            ctx.budget.consume_agent_call()
            ctx.emit(AgentEventType.AGENT_STARTED, agent.name, {"node_id": node.node_id})
            
            # Create checkpoint
            checkpoint = TaskCheckpoint(
                task_id=ctx.task_id,
                step_name=node.node_id,
                status=CheckpointStatus.RUNNING,
            )
            await checkpoint_manager.save_checkpoint(checkpoint)
            
            try:
                output = await agent.execute(message, ctx)
                
                # --- Step 10: Verification ---
                # Only verify if it's not a failure
                if output.success:
                    verification_res = await verification_engine.verify(
                        task_id=ctx.task_id,
                        task_type=node.task_type,
                        execution_result=output.data or {},
                        expected_state={"node_id": node.node_id},
                        context=ctx.agent_context,
                        evidence_list=[],  # In real system, agent would return evidence
                    )
                    
                    if verification_res.status == VerificationStatus.FAILED_VERIFICATION:
                        raise Exception(f"Verification failed: {', '.join(verification_res.errors)}")
                        
                    if verification_res.warnings:
                        output.warnings.extend(verification_res.warnings)
                
                node.status = NodeStatus.COMPLETED if output.success else NodeStatus.FAILED
                node.result = output
                node.completed_at = time.time()
                
                # Update checkpoint
                checkpoint.status = CheckpointStatus.COMPLETED if output.success else CheckpointStatus.FAILED
                if output.warnings:
                    checkpoint.warnings.extend(output.warnings)
                if not output.success and output.error:
                    checkpoint.errors.append(output.error)
                await checkpoint_manager.save_checkpoint(checkpoint)
                
                event_type = AgentEventType.AGENT_COMPLETED if output.success else AgentEventType.AGENT_FAILED
                ctx.emit(event_type, agent.name, {
                    "node_id": node.node_id,
                    "success": output.success,
                    "elapsed_ms": node.elapsed_ms,
                    "confidence": output.confidence,
                })
                return output
                
            except BudgetExceededError:
                node.status = NodeStatus.FAILED
                node.completed_at = time.time()
                checkpoint.status = CheckpointStatus.FAILED
                checkpoint.errors.append("BudgetExceededError")
                await checkpoint_manager.save_checkpoint(checkpoint)
                ctx.emit(AgentEventType.AGENT_FAILED, agent.name, {
                    "node_id": node.node_id, "reason": "budget_exceeded"
                })
                raise  # Let it propagate to halt the entire graph
            
            except Exception as e:
                node.status = NodeStatus.FAILED
                node.completed_at = time.time()
                error_msg = f"{type(e).__name__}: {str(e)[:120]}"
                checkpoint.status = CheckpointStatus.FAILED
                checkpoint.errors.append(error_msg)
                await checkpoint_manager.save_checkpoint(checkpoint)
                ctx.emit(AgentEventType.AGENT_FAILED, agent.name, {
                    "node_id": node.node_id, "error": error_msg
                })
                raise e

        # Execute via RetryExecutor
        try:
            return await retry_executor.execute_with_retry(
                task_id=ctx.task_id,
                step_name=node.node_id,
                func=_run_agent,
                args={},
                max_attempts=ctx.budget.max_repair_attempts + 1,
                planner_func=repair_planner.plan_repair,
            )
        except Exception as e:
            logger.error(f"[TaskGraph] Node {node.node_id} failed after retries: {e}")
            return AgentOutput.failure("TaskGraph", ctx.task_id, str(e))
