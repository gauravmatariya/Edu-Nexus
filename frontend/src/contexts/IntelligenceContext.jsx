import React, { createContext, useState, useContext, useEffect, useMemo } from 'react';
import api from '../../services/api';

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
  const [anomalies, setAnomalies] = useState([]);
  const [predictions, setPredictions] = useState([]);

  // Mock fetching context-aware data
  useEffect(() => {
    // In a real app, you would fetch active anomalies and predictions periodically
    // or use Server-Sent Events for real-time updates.
  }, []);

  const toggleChat = () => setIsChatOpen(!isChatOpen);

  const updateWorkspace = (newState) => {
    setWorkspaceState(prev => ({ ...prev, ...newState }));
  };

  const contextValue = useMemo(() => ({
    workspaceState,
    updateWorkspace,
    isChatOpen,
    toggleChat,
    anomalies,
    predictions,
    setIsChatOpen
  }), [workspaceState, isChatOpen, anomalies, predictions]);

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
