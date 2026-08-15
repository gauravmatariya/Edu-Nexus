/**
 * agent/registry/AgentCapabilities.js — Agent Capability Constants
 *
 * Step 3: Defines all capability strings that agents may declare.
 *
 * Rules:
 *   - Every agent MUST declare only capabilities it actually implements
 *   - PlanValidator checks required_capabilities against context.capabilities
 *   - New capabilities must be added here before any agent may claim them
 *   - NEVER add capabilities that bypass PermissionResolver
 */

"use strict";

// ── Capability Registry ───────────────────────────────────────────────────
const CAPABILITIES = Object.freeze({
  // Supervisor / Planner
  UNDERSTAND_REQUEST:    "understand_request",
  ROUTE_TASKS:           "route_tasks",
  MANAGE_PLAN:           "manage_plan",
  CLASSIFY_INTENT:       "classify_intent",
  DETECT_CONFLICT:       "detect_conflict",

  // Data (read-only, authorized scope only)
  READ_AUTHORIZED_DATA:  "read_authorized_data",
  ANALYZE_RECORDS:       "analyze_records",
  COUNT_RECORDS:         "count_records",
  SEARCH_RECORDS:        "search_records",

  // Form / Module
  INSPECT_FORM_SCHEMA:   "inspect_form_schema",
  MAP_FIELDS:            "map_fields",
  GENERATE_AUTOFILL:     "generate_autofill",
  VALIDATE_FORM_DATA:    "validate_form_data",

  // File / Document
  GENERATE_FILE:         "generate_file",
  READ_FILE:             "read_file",
  PARSE_DOCUMENT:        "parse_document",

  // Analytics
  COMPUTE_ANALYTICS:     "compute_analytics",
  GENERATE_REPORT:       "generate_report",

  // User context
  READ_USER_CONTEXT:     "read_user_context",

  // ── INTENTIONALLY ABSENT (added in future steps) ──
  // WRITE_RECORD, SEND_NOTIFICATION, DELETE_RECORD,
  // CHANGE_CREDENTIAL, CREATE_MODULE, MUTATE_FORM
});

// ── Capability → Required User Capability Mapping ─────────────────────────
// Maps an agent capability to the context.capabilities field that must be true.
// PlanValidator uses this to verify the CURRENT user can support the step.
const CAPABILITY_USER_REQUIREMENT = Object.freeze({
  [CAPABILITIES.READ_AUTHORIZED_DATA]: "canReadData",
  [CAPABILITIES.ANALYZE_RECORDS]:      "canReadData",
  [CAPABILITIES.COUNT_RECORDS]:        "canReadData",
  [CAPABILITIES.SEARCH_RECORDS]:       "canReadData",
  [CAPABILITIES.INSPECT_FORM_SCHEMA]:  "canReadData",
  [CAPABILITIES.MAP_FIELDS]:           "canReadData",
  [CAPABILITIES.GENERATE_AUTOFILL]:    "canWriteData",
  [CAPABILITIES.VALIDATE_FORM_DATA]:   "canReadData",
  [CAPABILITIES.GENERATE_FILE]:        "canGenerateFiles",
  [CAPABILITIES.COMPUTE_ANALYTICS]:    "canViewAnalytics",
  [CAPABILITIES.GENERATE_REPORT]:      "canGenerateFiles",
  // These capabilities have no user-capability gate (always allowed for authenticated users)
  [CAPABILITIES.UNDERSTAND_REQUEST]:   null,
  [CAPABILITIES.ROUTE_TASKS]:          null,
  [CAPABILITIES.MANAGE_PLAN]:          null,
  [CAPABILITIES.CLASSIFY_INTENT]:      null,
  [CAPABILITIES.DETECT_CONFLICT]:      null,
  [CAPABILITIES.READ_USER_CONTEXT]:    null,
  [CAPABILITIES.READ_FILE]:            null,
  [CAPABILITIES.PARSE_DOCUMENT]:       null,
});

module.exports = { CAPABILITIES, CAPABILITY_USER_REQUIREMENT };
