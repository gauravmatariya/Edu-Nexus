import { useContext } from "react";
import { AICopilotContext } from "../context/AICopilotContext";

export function useCopilotContext() {
  const context = useContext(AICopilotContext);
  if (!context) {
    throw new Error("useCopilotContext must be used within an AICopilotProvider");
  }
  return context;
}

export default useCopilotContext;
