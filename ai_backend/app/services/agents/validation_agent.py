"""
app/services/agents/validation_agent.py — Independent Validation Agent

Independently verifies outputs from other agents.
Uses a different provider than the primary planner where possible.

Validates:
  - Mathematical consistency (totals, averages, percentages)
  - Logical consistency (no contradictions in findings)
  - Completeness (all required fields accounted for)

Does NOT fabricate confidence — derives from actual verification results.
Only activated for complex/critical tasks (not every request).
"""

from __future__ import annotations

import json
import logging
import math
from typing import Any, Dict, List, Set

from app.services.agents.base_agent import BaseAgent
from app.services.agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType
from app.services.ai.provider_registry import ModelCapability

logger = logging.getLogger("ai_backend.agents.validation")


class ValidationAgent(BaseAgent):
    """
    Validation Agent: independently verifies outputs from other agents.
    
    Activated by the SupervisorAgent for:
    - Complex tasks with numeric calculations
    - Form filling verification
    - Multi-step analytical results
    
    Uses a DIFFERENT provider than the planner agent (via role config: AI_VALIDATION_PROVIDER).
    """
    
    name = "ValidationAgent"
    version = "1.0"
    task_types = ["validation", "verify", "check"]
    required_model_capabilities = {
        ModelCapability.GENERAL_CHAT,
        ModelCapability.REASONING,
    }
    preferred_complexity = "moderate"
    prefers_reasoning = True

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": message.purpose})
        
        input_data = message.input_data
        
        # 1. Check if this is an artifact validation task
        if input_data.get("artifact_validation"):
            programmatic_results = self._validate_artifact(input_data)
        else:
            # 1. Programmatic validation (fast, no model call)
            programmatic_results = self._validate_programmatically(input_data)
        
        # 2. Model-assisted validation for complex cases (if budget allows and needed)
        model_results = {}
        if ctx.budget.can_model_call() and programmatic_results.get("needs_semantic_check", False):
            try:
                model_results = await self._validate_with_model(input_data, programmatic_results, ctx)
            except Exception as e:
                logger.warning(f"[ValidationAgent] Model validation skipped: {e}")
                model_results = {"model_validation": "skipped", "reason": str(e)[:80]}
        
        # 3. Aggregate results
        all_issues = programmatic_results.get("issues", []) + model_results.get("issues", [])
        all_confirmations = programmatic_results.get("confirmed", []) + model_results.get("confirmed", [])
        
        # 4. Compute confidence from validation results
        confidence = self._compute_confidence(programmatic_results, model_results)
        is_valid = len([i for i in all_issues if i.get("severity") == "error"]) == 0
        
        result_data = {
            "is_valid": is_valid,
            "issues": all_issues,
            "confirmations": all_confirmations,
            "programmatic_checks": programmatic_results.get("checks_run", []),
            "model_validation": model_results,
        }
        
        findings = self._build_findings(all_issues, all_confirmations)
        warnings = [i["message"] for i in all_issues if i.get("severity") in ("warning", "error")]
        
        return AgentOutput.success_result(
            agent=self.name,
            task_id=ctx.task_id,
            summary=(
                f"Validation {'PASSED' if is_valid else 'FAILED'}: "
                f"{len(all_issues)} issues found, {len(all_confirmations)} confirmations."
            ),
            data=result_data,
            findings=findings,
            warnings=warnings,
            confidence=confidence,
        )

    def _validate_programmatically(self, input_data: Dict) -> Dict[str, Any]:
        """
        Run programmatic checks without a model call.
        
        Checks:
          1. Numeric consistency (totals, percentages)
          2. Non-negative counts
          3. Percentage bounds (0-100)
          4. Record count consistency
        """
        issues = []
        confirmed = []
        checks_run = []
        needs_semantic = False
        
        # Extract data to validate
        data_to_check = input_data.get("data_to_validate") or input_data
        
        # Remove meta keys
        skip_keys = {"purpose", "task_id", "from_agent", "agent_context"}
        
        def check_dict(d: Dict, path: str = ""):
            nonlocal needs_semantic
            for key, val in d.items():
                if key in skip_keys:
                    continue
                full_key = f"{path}.{key}" if path else key
                
                # Numeric validation
                if isinstance(val, (int, float)) and not isinstance(val, bool):
                    checks_run.append(f"numeric:{full_key}")
                    
                    # Percentage bounds
                    if any(k in key.lower() for k in ("pct", "percent", "percentage", "rate")):
                        if val < 0 or val > 100:
                            issues.append({
                                "field": full_key,
                                "severity": "error",
                                "message": f"{full_key}={val} is outside 0-100 range (percentage field)"
                            })
                        else:
                            confirmed.append(f"{full_key}={val} is a valid percentage")
                    
                    # Non-negative counts
                    if any(k in key.lower() for k in ("count", "total", "sum", "num")):
                        if val < 0:
                            issues.append({
                                "field": full_key,
                                "severity": "error",
                                "message": f"{full_key}={val} is negative (count/total field)"
                            })
                        else:
                            confirmed.append(f"{full_key}={val} is non-negative")
                    
                    # NaN/Inf check
                    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
                        issues.append({
                            "field": full_key,
                            "severity": "error",
                            "message": f"{full_key} is NaN or Infinity"
                        })
                
                elif isinstance(val, dict):
                    check_dict(val, full_key)
                    needs_semantic = True
                
                elif isinstance(val, list):
                    checks_run.append(f"list_len:{full_key}")
        
        # Check total vs sum consistency if both present
        total = data_to_check.get("total") or data_to_check.get("total_records")
        sub_counts = []
        for key, val in data_to_check.items():
            if "count" in key.lower() and isinstance(val, int) and key not in ("total", "total_records"):
                sub_counts.append(val)
        
        if total and sub_counts and len(sub_counts) > 1:
            checks_run.append("sum_consistency")
            computed_sum = sum(sub_counts)
            # Allow for some overlap — just warn if wildly off
            if computed_sum > total * 1.5:
                issues.append({
                    "field": "totals",
                    "severity": "warning",
                    "message": f"Sub-counts sum ({computed_sum}) exceeds total ({total}) by >50%"
                })
        
        check_dict(data_to_check)
        
        return {
            "issues": issues,
            "confirmed": confirmed,
            "checks_run": checks_run,
            "needs_semantic_check": needs_semantic or len(data_to_check) > 5,
        }
        
    def _validate_artifact(self, input_data: Dict) -> Dict[str, Any]:
        """Validate generated artifact against original template."""
        issues = []
        confirmed = []
        checks_run = ["artifact_structure", "format_preservation"]
        
        original_stream = input_data.get("template_stream")
        exported_stream = input_data.get("generated_stream")
        format_type = input_data.get("format_type", "xlsx")
        
        if not original_stream or not exported_stream:
            issues.append({"field": "streams", "severity": "error", "message": "Missing streams for validation"})
            return {"issues": issues, "confirmed": confirmed, "checks_run": checks_run, "needs_semantic_check": False}
            
        from app.services.export.validation import ExportValidationEngine
        
        # We need to make sure streams are at position 0
        original_stream.seek(0)
        exported_stream.seek(0)
        
        validation_result = ExportValidationEngine.validate(
            original_stream, exported_stream, [], format_type
        )
        
        if validation_result.formatting_warnings:
            for w in validation_result.formatting_warnings:
                issues.append({"field": "format_diff", "severity": "warning", "message": w})
        else:
            confirmed.append("No formatting differences detected.")
            
        return {
            "issues": issues,
            "confirmed": confirmed,
            "checks_run": checks_run,
            "needs_semantic_check": False,
        }

    async def _validate_with_model(
        self, input_data: Dict, programmatic: Dict, ctx: TaskContext
    ) -> Dict:
        """Model-based validation for semantic/logical consistency."""
        data_preview = json.dumps(input_data.get("data_to_validate") or input_data, default=str)[:2000]
        issues_so_far = json.dumps(programmatic.get("issues", []))
        
        system = (
            "You are an independent validator. Check the provided data for logical consistency, "
            "contradictions, or suspicious values. "
            "Return JSON with keys: 'issues' (list of {field, severity, message}) "
            "and 'confirmed' (list of strings). "
            "severity must be one of: 'info', 'warning', 'error'. "
            "Only report genuine issues. Do not fabricate problems."
        )
        user = (
            f"Data to validate:\n{data_preview}\n\n"
            f"Programmatic issues already found:\n{issues_so_far}"
        )
        
        response = await self.call_model(
            system, user, ctx, 
            task_type_override="validation",
            force_structured=True
        )
        
        try:
            clean = response.strip()
            if "```" in clean:
                parts = clean.split("```")
                for p in parts:
                    if p.startswith("json"):
                        clean = p[4:]
                        break
                    elif "{" in p:
                        clean = p
                        break
            return json.loads(clean.strip())
        except Exception:
            return {"issues": [], "confirmed": ["Model response could not be parsed"]}

    def _build_findings(self, issues: List, confirmations: List) -> List[str]:
        findings = []
        errors = [i for i in issues if i.get("severity") == "error"]
        warnings = [i for i in issues if i.get("severity") == "warning"]
        
        if errors:
            findings.append(f"{len(errors)} validation ERROR(S) found")
            for e in errors[:3]:
                findings.append(f"  ERROR: {e['message']}")
        if warnings:
            findings.append(f"{len(warnings)} validation WARNING(S)")
            for w in warnings[:2]:
                findings.append(f"  WARN: {w['message']}")
        if confirmations:
            findings.append(f"{len(confirmations)} values confirmed valid")
        if not issues:
            findings.append("All programmatic checks passed")
        return findings

    def _compute_confidence(self, programmatic: Dict, model: Dict) -> float:
        """Confidence is based on how thorough the validation was and how many issues were found."""
        checks_run = len(programmatic.get("checks_run", []))
        issues = len(programmatic.get("issues", [])) + len(model.get("issues", []))
        errors = len([i for i in programmatic.get("issues", []) if i.get("severity") == "error"])
        
        if checks_run == 0:
            return 0.5  # No checks = uncertain
        
        base = 0.9
        if errors > 0:
            base -= 0.3  # Known errors reduce confidence in the data
        if issues > 0:
            base -= 0.1 * min(issues, 3)
        
        return max(0.2, round(base, 2))

    # ── Step 8: Action Validation ─────────────────────────────────────────

    async def validate_action_preconditions(
        self,
        action_name: str,
        arguments: Dict[str, Any],
        user_context: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Pre-execution precondition checks for write actions.

        Returns { valid: bool, issues: List[str], warnings: List[str] }
        """
        issues: List[str] = []
        warnings: List[str] = []

        try:
            from app.services.tools.node_client import node_client

            if action_name == "module.update":
                module_id = arguments.get("module_id", "")
                if not module_id:
                    issues.append("module_id is missing from update arguments.")
                else:
                    try:
                        resp = await node_client.get_module(module_id, user_context)
                        if not resp.get("module"):
                            issues.append(f"Module '{module_id}' not found or not accessible.")
                        elif resp.get("module", {}).get("isDefault"):
                            issues.append(f"Module '{module_id}' is a default system module and cannot be updated by AI.")
                    except Exception:
                        warnings.append(f"Could not verify module '{module_id}' existence (precondition check skipped).")

            elif action_name in ("submission.save_progress", "submission.submit"):
                assignment_id = arguments.get("assignment_id", "")
                if not assignment_id:
                    issues.append("assignment_id is missing from submission arguments.")

            elif action_name == "notification.announce":
                message = arguments.get("message", "")
                if not message or not message.strip():
                    issues.append("Announcement message cannot be empty.")
                elif len(message) > 1000:
                    issues.append("Announcement message exceeds 1000 character limit.")

            elif action_name == "module.create":
                name   = arguments.get("name", "")
                fields = arguments.get("fields", [])
                if not name or not name.strip():
                    issues.append("Module name is required.")
                if not isinstance(fields, list) or len(fields) == 0:
                    issues.append("At least one field is required.")

        except Exception as exc:
            logger.warning("[ValidationAgent] Precondition check error: %s", exc)
            warnings.append("Precondition checks could not complete fully.")

        return {
            "valid":    len(issues) == 0,
            "issues":   issues,
            "warnings": warnings,
        }

    def validate_action_arguments(
        self,
        action_name: str,
        arguments: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Validate argument types and presence against the action schema.

        Returns { valid: bool, issues: List[str] }

        This is a static check — no DB calls.
        """
        from app.services.actions.action_registry import action_registry

        issues: List[str] = []
        tool = action_registry.get(action_name)
        if not tool:
            return {"valid": False, "issues": [f"Unknown action: {action_name}"]}

        schema = tool.input_schema or {}
        for field_name, field_spec in schema.items():
            if isinstance(field_spec, dict) and field_spec.get("required"):
                if field_name not in arguments:
                    issues.append(f"Required argument '{field_name}' is missing.")
                elif arguments[field_name] is None:
                    issues.append(f"Required argument '{field_name}' cannot be null.")

        # Type-specific validations
        if action_name in ("submission.save_progress", "submission.submit"):
            form_data = arguments.get("form_data", {})
            if not isinstance(form_data, dict):
                issues.append("form_data must be a dictionary.")

        if action_name in ("module.create", "module.send"):
            role_access = arguments.get("role_access") or arguments.get("target_roles", [])
            invalid_roles = [r for r in role_access if r not in ("faculty", "student", "admin", "institute_admin")]
            if invalid_roles:
                issues.append(f"Invalid roles: {invalid_roles}. Valid: faculty, student, admin, institute_admin.")

        return {"valid": len(issues) == 0, "issues": issues}

    async def verify_post_action_state(
        self,
        action_name: str,
        resource_id: str,
        expected_state: Dict[str, Any],
        user_context: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Post-action verification: read-back resource and confirm expected state.

        Returns { verified: bool, actual_state: dict, mismatches: list }
        """
        mismatches: List[str] = []
        actual_state: Dict[str, Any] = {}

        try:
            from app.services.tools.node_client import node_client

            if action_name in ("module.create", "module.update"):
                resp = await node_client.get_module(resource_id, user_context)
                mod = resp.get("module", {})
                actual_state = {
                    "moduleId": mod.get("moduleId"),
                    "name":     mod.get("name"),
                    "icon":     mod.get("icon"),
                }
                for key, expected_val in expected_state.items():
                    actual_val = mod.get(key)
                    if actual_val != expected_val:
                        mismatches.append(
                            f"Field '{key}': expected={expected_val!r}, actual={actual_val!r}"
                        )
            else:
                # For other actions, trust Node's 200 response
                actual_state = {"trusted_node_response": True}

        except Exception as exc:
            logger.warning("[ValidationAgent] Post-action verify error: %s", exc)
            return {
                "verified":    False,
                "actual_state": {},
                "mismatches":  [f"Verification failed: {exc}"],
            }

        return {
            "verified":     len(mismatches) == 0,
            "actual_state": actual_state,
            "mismatches":   mismatches,
        }

