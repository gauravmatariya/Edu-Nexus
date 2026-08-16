"""
app/services/analytics/data_analyzer.py — Safe Analytics Engine

Step 4: Performs analytics on pre-authorized datasets returned by tools.

Design:
  - Receives already-authorized data (no direct DB access)
  - Pure Python for small datasets (≤ 20 rows)
  - Uses Pandas for larger datasets when available
  - Never connects to any database
  - All operations are read-only on the input data
  - Returns structured dicts suitable for LLM grounding injection

Supported operations:
  - summarize(records)              — total + status breakdown
  - count(records, field, value)    — count matching
  - group_by(records, field)        — group records by field
  - compare(a, b)                   — compare two datasets
  - find_missing(records, fields)   — records with empty required fields
  - detect_duplicates(records, key) — detect duplicate entries
  - completion_percentage(records)  — calculate completion rate
"""

from __future__ import annotations

import logging
from collections import Counter, defaultdict
from typing import Any, Dict, List, Optional, Union

logger = logging.getLogger(__name__)

# ── Pandas: optional for large datasets ──────────────────────────────────
try:
    import pandas as pd
    _PANDAS_AVAILABLE = True
except ImportError:
    pd = None
    _PANDAS_AVAILABLE = False

_LARGE_DATASET_THRESHOLD = 20  # Use pandas above this size


class DataAnalyzer:
    """
    Safe analytics on pre-authorized datasets.

    All methods are static — no state, no DB connections.
    Operates on plain Python lists of dicts (as returned by tools).
    """

    @staticmethod
    def summarize(records: List[Dict[str, Any]]) -> Dict[str, Any]:
        """
        Summarize a list of records.

        For submissions: counts by status.
        For modules: count by category or lifecycle_status.
        Generic: total count + field value distribution for common fields.

        Returns:
            Dict with total, breakdown dict, and any detected patterns.
        """
        if not records:
            return {"total": 0, "breakdown": {}, "note": "No records to summarize"}

        total = len(records)

        # Detect record type by keys
        if "status" in records[0]:
            # Submission/assignment records — group by status
            breakdown = dict(Counter(r.get("status", "unknown") for r in records))
            incomplete_statuses = {"pending", "in_progress", "assigned"}
            incomplete_count = sum(v for k, v in breakdown.items() if k in incomplete_statuses)
            submitted_count  = breakdown.get("submitted", 0)

            return {
                "total":              total,
                "breakdown_by_status": breakdown,
                "submitted":          submitted_count,
                "incomplete":         incomplete_count,
                "completion_pct":     round(submitted_count / total * 100, 1) if total > 0 else 0.0,
            }

        elif "module_id" in records[0] or "moduleId" in records[0]:
            # Module records — group by lifecycle_status or category
            status_key = "lifecycle_status" if "lifecycle_status" in records[0] else "lifecycleStatus"
            breakdown = dict(Counter(r.get(status_key, "unknown") for r in records))
            return {
                "total":     total,
                "breakdown": breakdown,
                "module_names": [r.get("name") or r.get("module_name") or r.get("moduleName", "?") for r in records[:10]],
            }

        elif "user_id" in records[0] or "userId" in records[0]:
            # Faculty/user records
            dept_key = "department"
            breakdown = dict(Counter(r.get(dept_key, "unknown") for r in records))
            return {
                "total":               total,
                "breakdown_by_dept":   breakdown,
            }

        # Generic: just total
        return {"total": total, "note": "Generic record set"}

    @staticmethod
    def count(
        records: List[Dict[str, Any]],
        field: str,
        value: Any,
    ) -> int:
        """Count records where records[field] == value."""
        return sum(1 for r in records if r.get(field) == value)

    @staticmethod
    def group_by(
        records: List[Dict[str, Any]],
        field: str,
        *,
        max_groups: int = 20,
    ) -> Dict[str, List[Dict[str, Any]]]:
        """
        Group records by a field value.

        Returns:
            Dict mapping field_value → list of records (capped at max_groups)
        """
        groups: Dict[str, List] = defaultdict(list)
        for r in records:
            key = str(r.get(field, "unknown"))
            groups[key].append(r)

        # Cap to max_groups
        if len(groups) > max_groups:
            sorted_groups = sorted(groups.items(), key=lambda x: len(x[1]), reverse=True)
            groups = dict(sorted_groups[:max_groups])
            groups["_other"] = []  # Indicate truncation

        return dict(groups)

    @staticmethod
    def compare(
        records_a: List[Dict[str, Any]],
        records_b: List[Dict[str, Any]],
        *,
        label_a: str = "A",
        label_b: str = "B",
    ) -> Dict[str, Any]:
        """
        Compare two datasets of the same type.

        Returns:
            Comparison dict with totals, overlap analysis, and delta.
        """
        total_a = len(records_a)
        total_b = len(records_b)
        delta   = total_b - total_a
        pct_change = round((delta / total_a * 100), 1) if total_a > 0 else 0.0

        return {
            f"total_{label_a}":   total_a,
            f"total_{label_b}":   total_b,
            "delta":              delta,
            "percentage_change":  pct_change,
            "direction":          "increase" if delta > 0 else ("decrease" if delta < 0 else "no change"),
        }

    @staticmethod
    def find_missing(
        records: List[Dict[str, Any]],
        required_fields: List[str],
    ) -> Dict[str, Any]:
        """
        Find records with missing or empty values for required fields.

        Returns:
            Dict with total_missing, missing_by_field, records_with_any_missing count.
        """
        missing_by_field: Dict[str, int] = {}
        records_with_missing = 0

        for field in required_fields:
            count = sum(1 for r in records if not r.get(field))
            missing_by_field[field] = count

        # Records with any missing field
        records_with_missing = sum(
            1 for r in records
            if any(not r.get(f) for f in required_fields)
        )

        return {
            "total_records":           len(records),
            "records_with_any_missing": records_with_missing,
            "missing_by_field":        missing_by_field,
        }

    @staticmethod
    def detect_duplicates(
        records: List[Dict[str, Any]],
        key_field: str,
    ) -> Dict[str, Any]:
        """
        Detect records with duplicate values for key_field.

        Returns:
            Dict with duplicate_count, duplicated_values list.
        """
        value_counts: Counter = Counter(
            str(r.get(key_field, "")) for r in records
        )
        duplicated = {k: v for k, v in value_counts.items() if v > 1 and k}
        return {
            "duplicate_count":   len(duplicated),
            "duplicated_values": list(duplicated.keys())[:20],
            "total_extra_records": sum(v - 1 for v in duplicated.values()),
        }

    @staticmethod
    def completion_percentage(
        records: List[Dict[str, Any]],
        *,
        status_field: str = "status",
        completed_value: str = "submitted",
    ) -> Dict[str, Any]:
        """
        Calculate completion rate for a list of records.

        Returns:
            Dict with total, completed, incomplete, percentage.
        """
        if not records:
            return {"total": 0, "completed": 0, "incomplete": 0, "percentage": 0.0}

        total     = len(records)
        completed = DataAnalyzer.count(records, status_field, completed_value)
        incomplete = total - completed
        percentage = round(completed / total * 100, 1) if total > 0 else 0.0

        return {
            "total":      total,
            "completed":  completed,
            "incomplete": incomplete,
            "percentage": percentage,
        }

    @staticmethod
    def to_pandas(records: List[Dict[str, Any]]):
        """
        Convert records to a Pandas DataFrame.
        Only called when _PANDAS_AVAILABLE and len(records) > threshold.

        Returns: pd.DataFrame or None if pandas unavailable.
        """
        if not _PANDAS_AVAILABLE or not records:
            return None
        try:
            return pd.DataFrame(records)
        except Exception as e:
            logger.debug("[DataAnalyzer] Failed to create DataFrame: %s", e)
            return None
