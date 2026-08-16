from typing import Any, List, Optional
from datetime import datetime
import dateutil.parser

class FieldTransformationEngine:
    """
    Safely transforms data before injection.
    No arbitrary Python code execution. Uses a strict whitelist of operations.
    """

    @classmethod
    def apply_transform(cls, value: Any, transform_rule: str) -> Any:
        if value is None or not transform_rule:
            return value

        try:
            if transform_rule == "uppercase":
                return str(value).upper()
            elif transform_rule == "lowercase":
                return str(value).lower()
            elif transform_rule == "capitalize":
                return str(value).capitalize()
            elif transform_rule == "title":
                return str(value).title()
            elif transform_rule.startswith("date_format:"):
                fmt = transform_rule.split(":", 1)[1]
                return cls._format_date(value, fmt)
            elif transform_rule == "boolean_yes_no":
                return "Yes" if cls._is_truthy(value) else "No"
            elif transform_rule == "boolean_true_false":
                return "True" if cls._is_truthy(value) else "False"
            elif transform_rule == "count":
                if isinstance(value, (list, tuple)):
                    return len(value)
                return 1 if value else 0
            elif transform_rule == "sum":
                if isinstance(value, (list, tuple)):
                    return sum(float(v) for v in value if cls._is_number(v))
                return float(value) if cls._is_number(value) else 0
            elif transform_rule == "join_comma":
                if isinstance(value, (list, tuple)):
                    return ", ".join(str(v) for v in value)
                return str(value)
            
            # If not matching known rule, return original
            return value
        except Exception:
            # Safe fallback
            return value

    @classmethod
    def _is_truthy(cls, value: Any) -> bool:
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            return value.lower() in ["true", "yes", "1", "y", "t"]
        return bool(value)

    @classmethod
    def _is_number(cls, value: Any) -> bool:
        try:
            float(value)
            return True
        except (ValueError, TypeError):
            return False

    @classmethod
    def _format_date(cls, value: Any, fmt: str) -> str:
        if isinstance(value, str):
            try:
                dt = dateutil.parser.parse(value)
                return dt.strftime(fmt)
            except Exception:
                return value
        elif isinstance(value, datetime):
            return value.strftime(fmt)
        return str(value)
