import { createContext } from "react";
import { AI_COPILOT_FEATURE_FLAGS } from "../config/featureFlags";

export const AI_COPILOT_CONTEXT_DEFAULTS = Object.freeze({
  enabled: false,
  flags: AI_COPILOT_FEATURE_FLAGS,
  messages: [],
  documentContext: null,
  suggestions: [],
});

export const AICopilotContext = createContext(AI_COPILOT_CONTEXT_DEFAULTS);

export default AICopilotContext;
