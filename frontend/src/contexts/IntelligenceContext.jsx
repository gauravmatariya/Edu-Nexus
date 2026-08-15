import React, { createContext, useState, useContext, useEffect, useMemo, useCallback } from 'react';

const IntelligenceContext = createContext();

export function IntelligenceProvider({ children }) {
  // ── Workspace state (module/form currently open) ──────────────────────────
  const [workspaceState, setWorkspaceState] = useState({
    module_id: null,
    form_id: null,
    section_id: null,
    status: null,
    completion_percentage: 0,
  });

  // ── Step 2: Application navigation context ────────────────────────────────
  // currentView is the App.js view key (e.g. "excelManager")
  // pageName is the human-readable label (e.g. "Data Manager")
  // academicYear is set by pages that know the active year
  const [currentView, setCurrentView]     = useState(null);
  const [pageName, setPageName]           = useState(null);
  const [academicYear, setAcademicYear]   = useState(null);

  // ── Chat state ────────────────────────────────────────────────────────────
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [anomalies] = useState([]);
  const [predictions] = useState([]);

  // ── updateWorkspace — called by Data Manager, AssignedModulesView, etc. ──
  const updateWorkspace = useCallback((newState) => {
    setWorkspaceState(prev => ({ ...prev, ...newState }));
  }, []);

  // ── updatePage — called by App.js on every view change ───────────────────
  // Step 2: App.js calls this to keep Copilot aware of current page
  const updatePage = useCallback((viewKey, humanLabel) => {
    setCurrentView(viewKey || null);
    setPageName(humanLabel || null);
  }, []);

  // ── updateAcademicYear — called by pages that select an academic year ────
  const updateAcademicYear = useCallback((year) => {
    setAcademicYear(year || null);
  }, []);

  // ── toggleChat ────────────────────────────────────────────────────────────
  const toggleChat = useCallback(() => setIsChatOpen(v => !v), []);

  const contextValue = useMemo(() => ({
    // Workspace
    workspaceState,
    updateWorkspace,
    // Page/navigation (Step 2)
    currentView,
    pageName,
    academicYear,
    updatePage,
    updateAcademicYear,
    // Chat
    isChatOpen,
    toggleChat,
    setIsChatOpen,
    // Legacy
    anomalies,
    predictions,
  }), [
    workspaceState, isChatOpen, anomalies, predictions,
    currentView, pageName, academicYear,
    toggleChat, updateWorkspace, updatePage, updateAcademicYear,
  ]);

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
