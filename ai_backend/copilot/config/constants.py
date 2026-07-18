const AI_COPILOT_MODULE_ID = "ai-naac-copilot";

const AI_COPILOT_EVENT_NAMES = Object.freeze({
  chat: "ai_copilot_chat",
  responseTime: "ai_copilot_response_time",
  error: "ai_copilot_error",
  usage: "ai_copilot_usage",
});

const AI_LIFECYCLE_STATES = Object.freeze({
  IDLE: "idle",
  PROCESSING: "processing",
  COMPLETED: "completed",
  FAILED: "failed"
});

const PIPELINE_STAGES = Object.freeze({
  VALIDATION: "validation",
  RETRIEVAL: "retrieval",
  GENERATION: "generation",
  POST_PROCESSING: "post_processing"
});

const NAAC_SECTION_KEYS = Object.freeze([
  "curricular_aspects",
  "teaching_learning_evaluation",
  "research_innovations_extension",
  "infrastructure_learning_resources",
  "student_support_progression",
  "governance_leadership_management",
  "institutional_values_best_practices",
]);

# module.exports removed{
  AI_COPILOT_MODULE_ID,
  AI_COPILOT_EVENT_NAMES,
  AI_LIFECYCLE_STATES,
  PIPELINE_STAGES,
  NAAC_SECTION_KEYS,
