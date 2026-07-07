import { useMemo } from "react";
import { AI_COPILOT_CONTEXT_DEFAULTS } from "../context/AICopilotContext";

export function useCopilotState() {
  return useMemo(() => AI_COPILOT_CONTEXT_DEFAULTS, []);
}

export default useCopilotState;
