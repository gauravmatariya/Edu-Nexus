"""
app/services/agents/analytics_agent.py — Analytics Agent

Performs statistical analysis on pre-authorized data received from DataAgent.
Never accesses the database directly.

Uses:
  - DataAnalyzer for pure-Python / Pandas analysis
  - Findings are derived from actual computation, not fabricated
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Set

from app.services.agents.base_agent import BaseAgent
from app.services.agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType
from app.services.ai.provider_registry import ModelCapability
from app.services.analytics.data_analyzer import DataAnalyzer

logger = logging.getLogger("ai_backend.agents.analytics")


class AnalyticsAgent(BaseAgent):
    """
    Analytics Agent: statistical analysis on pre-authorized data.
    
    Input: records list (from DataAgent via dep_* or direct input_data["records"])
    Output: AgentOutput with computed stats in data field
    
    No DB access. No direct model calls for basic analytics (uses DataAnalyzer).
    Model is called only for natural-language summary of findings when complexity > simple.
    """
    
    name = "AnalyticsAgent"
    version = "1.0"
    task_types = ["analytics", "analysis", "summarize"]
    required_model_capabilities = {ModelCapability.GENERAL_CHAT}
    preferred_complexity = "moderate"
    prefers_structured_output = True

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": message.purpose})
        
        # 1. Get records to analyze
        records = self._extract_records(message.input_data)
        if not records:
            return AgentOutput.failure(
                self.name, ctx.task_id,
                "No records provided for analytics. Expected 'records' in input_data."
            )
        
        # 2. Run analytics (pure computation, no model call)
        analytics_result = self._run_analytics(records, message.input_data)
        
        # 3. Build findings list from computed results
        findings = self._build_findings(analytics_result)
        warnings = self._build_warnings(analytics_result, records)
        
        # 4. Compute confidence from data quality
        confidence = self._compute_confidence(records, analytics_result)
        
        # Cache results for downstream agents
        cache_key = f"analytics:{message.purpose[:40]}"
        ctx.cache_set(cache_key, analytics_result)
        
        return AgentOutput.success_result(
            agent=self.name,
            task_id=ctx.task_id,
            summary=f"Analytics complete: {len(records)} records analyzed. {findings[0] if findings else 'No findings.'}",
            data=analytics_result,
            findings=findings,
            warnings=warnings,
            confidence=confidence,
        )
    
    def _extract_records(self, input_data: Dict[str, Any]) -> List[Dict]:
        """Extract records from input_data or from dependency results."""
        # Direct records
        if "records" in input_data and isinstance(input_data["records"], list):
            return input_data["records"]
        
        # From DataAgent dependency
        for key, val in input_data.items():
            if key.startswith("dep_") and isinstance(val, dict):
                if "records" in val:
                    return val["records"]
                # Also check for faculty/student/module lists
                for subkey in ("faculty", "students", "modules", "submissions", "data"):
                    if subkey in val and isinstance(val[subkey], list):
                        return val[subkey]
        
        return []
    
    def _run_analytics(self, records: List[Dict], input_data: Dict) -> Dict[str, Any]:
        """Run the full analytics suite on records."""
        result = {
            "total_records": len(records),
            "operations_run": [],
        }
        
        # Always: summary
        summary = DataAnalyzer.summarize(records)
        result["summary"] = summary
        result["operations_run"].append("summarize")
        
        # Missing fields analysis if requested or records have common research fields
        required_fields = input_data.get("required_fields")
        if not required_fields:
            # Auto-detect common fields from first record
            if records:
                sample_keys = list(records[0].keys())
                # Pick likely required fields
                required_fields = [k for k in sample_keys if k not in ("_id", "id", "created_at", "updated_at")][:6]
        
        if required_fields:
            missing = DataAnalyzer.find_missing(records, required_fields)
            result["missing_analysis"] = missing
            result["operations_run"].append("find_missing")
        
        # Duplicates if key_field provided
        key_field = input_data.get("key_field")
        if key_field and key_field in (records[0] if records else {}):
            dupes = DataAnalyzer.detect_duplicates(records, key_field)
            result["duplicates"] = dupes
            result["operations_run"].append("detect_duplicates")
        
        # Completion percentage if status field present
        if records and "status" in records[0]:
            completion = DataAnalyzer.completion_percentage(
                records,
                status_field=input_data.get("status_field", "status"),
                completed_value=input_data.get("completed_value", "submitted"),
            )
            result["completion"] = completion
            result["operations_run"].append("completion_percentage")
        
        # Group by if field specified
        group_by_field = input_data.get("group_by")
        if group_by_field and records and group_by_field in records[0]:
            groups = DataAnalyzer.group_by(records, group_by_field)
            result["groups"] = {k: len(v) for k, v in groups.items()}  # Counts only
            result["operations_run"].append("group_by")
        
        return result
    
    def _build_findings(self, analytics: Dict) -> List[str]:
        """Convert analytics dict into human-readable findings."""
        findings = []
        total = analytics.get("total_records", 0)
        findings.append(f"Total records: {total}")
        
        summary = analytics.get("summary", {})
        if "completion_pct" in summary:
            findings.append(f"Completion rate: {summary['completion_pct']}%")
        if "submitted" in summary:
            findings.append(f"Submitted: {summary['submitted']} / {total}")
        
        missing = analytics.get("missing_analysis", {})
        if missing:
            missing_count = missing.get("records_with_any_missing", 0)
            if missing_count > 0:
                findings.append(f"{missing_count} records have missing required fields")
                # Top missing fields
                missing_by = missing.get("missing_by_field", {})
                top_missing = sorted(missing_by.items(), key=lambda x: -x[1])[:3]
                for field, count in top_missing:
                    if count > 0:
                        findings.append(f"  • '{field}' missing in {count} records")
        
        dupes = analytics.get("duplicates", {})
        if dupes and dupes.get("duplicate_count", 0) > 0:
            findings.append(f"{dupes['duplicate_count']} duplicate values detected")
        
        completion = analytics.get("completion", {})
        if completion:
            findings.append(f"Task completion: {completion.get('percentage', 0)}%")
        
        return findings
    
    def _build_warnings(self, analytics: Dict, records: List[Dict]) -> List[str]:
        warnings = []
        if len(records) == 0:
            warnings.append("No records to analyze")
        elif len(records) < 5:
            warnings.append(f"Small sample size ({len(records)} records) — analytics may not be representative")
        
        missing = analytics.get("missing_analysis", {})
        if missing:
            pct_missing = missing.get("records_with_any_missing", 0) / max(len(records), 1) * 100
            if pct_missing > 50:
                warnings.append(f"Over {pct_missing:.0f}% of records have missing fields — data quality is low")
        
        return warnings
    
    def _compute_confidence(self, records: List[Dict], analytics: Dict) -> float:
        """Compute confidence from actual data quality metrics."""
        if not records:
            return 0.0
        
        base = 1.0
        
        # Penalize for small sample
        if len(records) < 3:
            base -= 0.3
        elif len(records) < 10:
            base -= 0.1
        
        # Penalize for high missing rate
        missing = analytics.get("missing_analysis", {})
        if missing:
            missing_pct = missing.get("records_with_any_missing", 0) / len(records)
            base -= missing_pct * 0.4
        
        return max(0.1, round(base, 2))
