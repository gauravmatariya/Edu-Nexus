"""
app/services/actions/action_definitions.py — All ActionToolDefinition instances.

Each definition reflects what ACTUALLY EXISTS in the Node.js backend, as confirmed
by the Step 8 audit.  No speculative or invented operations are registered.

Node endpoints are in backend/routes/internalAIActions.js (created in Step 8).
"""

from __future__ import annotations

from app.schemas.action_schemas import ActionToolDefinition, RiskLevel
from .action_registry import action_registry


# ── MODULE ACTIONS ─────────────────────────────────────────────────────────────
# Source: backend/routes/modules.js
# Required role: super_admin, institute_admin, university_admin

MODULE_CREATE = ActionToolDefinition(
    name="module.create",
    version="1.0",
    description=(
        "Create a new EduNexus module (form collection) for an institute. "
        "Requires: name and at least one valid field. "
        "Side effects: notifications sent to all institute faculty."
    ),
    category="MODULE",
    read_only=False,
    risk_level=RiskLevel.HIGH,
    required_capabilities=["module.write", "institute_admin_or_above"],
    requires_confirmation=True,
    supports_dry_run=True,
    supports_idempotency=True,
    supports_rollback=False,   # Node has no transaction; deletion after create is possible but needs human review
    max_bulk_records=None,
    node_action_endpoint="/internal/ai/action/module/create",
    node_dry_run_endpoint="/internal/ai/action/dry-run/module-create",
    input_schema={
        "name":         {"type": "string", "required": True, "maxLength": 200},
        "icon":         {"type": "string", "required": False, "default": "📋"},
        "fields":       {"type": "array",  "required": True, "minItems": 1},
        "role_access":  {"type": "array",  "required": False, "default": ["faculty", "student"]},
        "description":  {"type": "string", "required": False},
        "year":         {"type": "integer","required": False},
    },
    output_schema={
        "moduleId":     {"type": "string"},
        "name":         {"type": "string"},
        "lifecycleStatus": {"type": "string"},
    },
)

MODULE_UPDATE = ActionToolDefinition(
    name="module.update",
    version="1.0",
    description=(
        "Update an existing EduNexus module's name, icon, description, or role_access. "
        "Field edits cascade to all existing AssignedModule records. "
        "Only custom (non-default) modules can be updated."
    ),
    category="MODULE",
    read_only=False,
    risk_level=RiskLevel.MEDIUM,
    required_capabilities=["module.write", "institute_admin_or_above"],
    requires_confirmation=True,
    supports_dry_run=True,
    supports_idempotency=True,
    supports_rollback=False,
    max_bulk_records=None,
    node_action_endpoint="/internal/ai/action/module/update",
    node_dry_run_endpoint="/internal/ai/action/dry-run/module-update",
    input_schema={
        "module_id":    {"type": "string", "required": True},
        "name":         {"type": "string", "required": False},
        "icon":         {"type": "string", "required": False},
        "description":  {"type": "string", "required": False},
        "role_access":  {"type": "array",  "required": False},
        "fields":       {"type": "array",  "required": False},
    },
    output_schema={
        "moduleId":     {"type": "string"},
        "name":         {"type": "string"},
        "version":      {"type": "integer"},
    },
)

MODULE_SEND = ActionToolDefinition(
    name="module.send",
    version="1.0",
    description=(
        "Assign (send) a specific module to all eligible users in the institute. "
        "Skips users who already have the module assigned. "
        "Sends one notification per new assignment. "
        "This is a bulk operation — confirmation is always required."
    ),
    category="MODULE",
    read_only=False,
    risk_level=RiskLevel.HIGH,
    required_capabilities=["module.write", "institute_admin_or_above"],
    requires_confirmation=True,
    supports_dry_run=True,
    supports_idempotency=True,   # Existing assignments are skipped (server-side dedup)
    supports_rollback=False,
    max_bulk_records=500,        # Bounded by institute size
    node_action_endpoint="/internal/ai/action/module/send",
    node_dry_run_endpoint="/internal/ai/action/dry-run/module-send",
    input_schema={
        "module_id":    {"type": "string", "required": True},
        "target_roles": {"type": "array",  "required": False, "default": ["faculty"]},
    },
    output_schema={
        "assigned":     {"type": "integer"},
        "skipped":      {"type": "integer"},
    },
)


# ── SUBMISSION ACTIONS ────────────────────────────────────────────────────────
# Source: backend/routes/assignedModules.js
# Required: authenticated user owns the assignment

SUBMISSION_SAVE_PROGRESS = ActionToolDefinition(
    name="submission.save_progress",
    version="1.0",
    description=(
        "Save partial form data for a module the current user has been assigned. "
        "Status transitions: pending → in_progress. "
        "Cannot be used on already-submitted assignments. "
        "Low-risk: no notifications, no irreversible changes."
    ),
    category="SUBMISSION",
    read_only=False,
    risk_level=RiskLevel.LOW,
    required_capabilities=["submission.write.own"],
    requires_confirmation=False,
    supports_dry_run=False,
    supports_idempotency=True,   # Repeated saves are safe; latest value wins
    supports_rollback=False,
    max_bulk_records=None,
    node_action_endpoint="/internal/ai/action/submission/save-progress",
    input_schema={
        "assignment_id": {"type": "string", "required": True},
        "form_data":     {"type": "object", "required": True},
    },
    output_schema={
        "assignment_id": {"type": "string"},
        "status":        {"type": "string", "enum": ["in_progress"]},
    },
)

SUBMISSION_SUBMIT = ActionToolDefinition(
    name="submission.submit",
    version="1.0",
    description=(
        "Submit a completed module assignment. "
        "Status transitions: pending|in_progress → submitted. "
        "IRREVERSIBLE: once submitted, cannot be un-submitted via AI. "
        "Node runs intelligent validation and returns warnings. "
        "Confirmation is required before submission."
    ),
    category="SUBMISSION",
    read_only=False,
    risk_level=RiskLevel.MEDIUM,
    required_capabilities=["submission.write.own"],
    requires_confirmation=True,
    supports_dry_run=False,       # Submission is inherently final
    supports_idempotency=True,    # Idempotent: Node blocks re-submission of submitted records
    supports_rollback=False,      # No un-submit operation exists
    max_bulk_records=None,
    node_action_endpoint="/internal/ai/action/submission/submit",
    input_schema={
        "assignment_id": {"type": "string", "required": True},
        "form_data":     {"type": "object", "required": True},
    },
    output_schema={
        "assignment_id": {"type": "string"},
        "status":        {"type": "string", "enum": ["submitted"]},
        "submitted_at":  {"type": "string"},
        "warnings":      {"type": "array"},
    },
)


# ── NOTIFICATION ACTIONS ─────────────────────────────────────────────────────
# Source: backend/routes/notifications.js → POST /api/notifications/announce
# Required role: super_admin, university_admin, institute_admin

NOTIFICATION_ANNOUNCE = ActionToolDefinition(
    name="notification.announce",
    version="1.0",
    description=(
        "Send a general announcement notification to institute users. "
        "Recipients are resolved from existing users — never invented. "
        "Not idempotent: each call creates new notification records. "
        "Confirmation is always required. "
        "Dry-run shows recipient count and message preview."
    ),
    category="NOTIFICATION",
    read_only=False,
    risk_level=RiskLevel.HIGH,
    required_capabilities=["notification.write", "institute_admin_or_above"],
    requires_confirmation=True,
    supports_dry_run=True,
    supports_idempotency=False,   # Notifications are not deduplicated by default
    supports_rollback=False,
    max_bulk_records=1000,
    node_action_endpoint="/internal/ai/action/notification/announce",
    node_dry_run_endpoint="/internal/ai/action/dry-run/notification-announce",
    input_schema={
        "title":        {"type": "string", "required": False, "default": "Announcement"},
        "message":      {"type": "string", "required": True, "maxLength": 1000},
        "target_roles": {"type": "array",  "required": False, "default": ["faculty", "student"]},
    },
    output_schema={
        "recipients_count": {"type": "integer"},
        "notifications_created": {"type": "integer"},
    },
)


# ── PROFILE ACTIONS ───────────────────────────────────────────────────────────
# Source: backend/routes/users.js
# Note: Only safe, non-sensitive fields are exposed.

PROFILE_UPDATE_SAFE = ActionToolDefinition(
    name="profile.update_safe_fields",
    version="1.0",
    description=(
        "Update safe profile fields for the current user: name, department. "
        "DOES NOT expose or handle: password, tokens, sessions, role. "
        "For password change, the AI redirects to the official UI flow. "
        "Low-risk: only affects the current user's own profile."
    ),
    category="PROFILE",
    read_only=False,
    risk_level=RiskLevel.LOW,
    required_capabilities=["profile.write.own"],
    requires_confirmation=False,
    supports_dry_run=True,
    supports_idempotency=True,
    supports_rollback=False,
    max_bulk_records=None,
    node_action_endpoint="/internal/ai/action/profile/update",
    input_schema={
        "name":       {"type": "string", "required": False, "maxLength": 100},
        "department": {"type": "string", "required": False},
    },
    output_schema={
        "user_id":    {"type": "string"},
        "name":       {"type": "string"},
        "department": {"type": "string"},
    },
)


# ── SECURITY-SENSITIVE — REDIRECT ONLY ────────────────────────────────────────
# These are registered so the system can respond intelligently to user requests,
# but they produce a UI-redirect response ONLY — the AI never handles the secret.

PASSWORD_INITIATE_CHANGE = ActionToolDefinition(
    name="password.initiate_change",
    version="1.0",
    description=(
        "Guide the user to the official password change flow. "
        "The AI NEVER handles the password value. "
        "This action returns a redirect URL only — no write operation is performed. "
        "Risk=CRITICAL: always surfaces guidance and redirects."
    ),
    category="SECURITY",
    read_only=False,  # False because it's an intentional AI action
    risk_level=RiskLevel.CRITICAL,
    required_capabilities=["self"],
    requires_confirmation=False,  # Redirects — no AI action to confirm
    supports_dry_run=False,
    supports_idempotency=True,
    supports_rollback=False,
    max_bulk_records=None,
    node_action_endpoint=None,    # NO Node endpoint — redirect only
    input_schema={},
    output_schema={
        "redirect_url":  {"type": "string"},
        "message":       {"type": "string"},
    },
)

ROLE_CHANGE_REDIRECT = ActionToolDefinition(
    name="role.change",
    version="1.0",
    description=(
        "Role changes are CRITICAL operations and require the official admin workflow. "
        "The AI does NOT directly change user roles. "
        "This action returns guidance to the admin interface only. "
        "Risk=CRITICAL."
    ),
    category="SECURITY",
    read_only=False,
    risk_level=RiskLevel.CRITICAL,
    required_capabilities=["admin_or_above"],
    requires_confirmation=False,   # No AI write to confirm
    supports_dry_run=False,
    supports_idempotency=True,
    supports_rollback=False,
    max_bulk_records=None,
    node_action_endpoint=None,     # NO Node endpoint — admin UI only
    input_schema={},
    output_schema={
        "message":       {"type": "string"},
        "admin_url":     {"type": "string"},
    },
)


# ── REGISTRATION ──────────────────────────────────────────────────────────────

def register_all_action_tools() -> None:
    """Register all action tool definitions into the singleton ActionRegistry."""
    tools = [
        MODULE_CREATE,
        MODULE_UPDATE,
        MODULE_SEND,
        SUBMISSION_SAVE_PROGRESS,
        SUBMISSION_SUBMIT,
        NOTIFICATION_ANNOUNCE,
        PROFILE_UPDATE_SAFE,
        PASSWORD_INITIATE_CHANGE,
        ROLE_CHANGE_REDIRECT,
    ]
    for tool in tools:
        action_registry.register(tool)
