import React, { useMemo } from "react";
import { AICopilotContext } from "./AICopilotContext";
import { useCopilotState } from "../hooks/useCopilotState";

export function AICopilotProvider({ children }) {
  const state = useCopilotState();

  const contextValue = useMemo(() => ({
    ...state
  }), [state]);

  return (
    <AICopilotContext.Provider value={contextValue}>
      {children}
    </AICopilotContext.Provider>
  );
}

export default AICopilotProvider;
