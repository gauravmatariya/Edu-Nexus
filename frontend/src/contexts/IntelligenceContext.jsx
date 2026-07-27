import React, { createContext, useState, useContext, useEffect, useMemo, useCallback } from 'react';

const IntelligenceContext = createContext();

export function IntelligenceProvider({ children }) {
  const [workspaceState, setWorkspaceState] = useState({
    module_id: null,
    form_id: null,
    section_id: null,
    status: null,
    completion_percentage: 0
  });

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [anomalies] = useState([]);
  const [predictions] = useState([]);

  // Real-time anomaly/prediction updates can be wired here via SSE or polling
  useEffect(() => {}, []);

  const toggleChat = useCallback(() => setIsChatOpen(v => !v), []);

  const updateWorkspace = useCallback((newState) => {
    setWorkspaceState(prev => ({ ...prev, ...newState }));
  }, []);

  const contextValue = useMemo(() => ({
    workspaceState,
    updateWorkspace,
    isChatOpen,
    toggleChat,
    anomalies,
    predictions,
    setIsChatOpen
  }), [workspaceState, isChatOpen, anomalies, predictions, toggleChat, updateWorkspace]);

  return (
    <IntelligenceContext.Provider value={contextValue}>
      {children}
    </IntelligenceContext.Provider>
  );
}

export const useIntelligence = () => {
  const context = useContext(IntelligenceContext);
  if (!context) {
    throw new Error('useIntelligence must be used within an IntelligenceProvider');
  }
  return context;
};
