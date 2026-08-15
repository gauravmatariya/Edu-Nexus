import React from 'react';
import { useIntelligence } from '../../contexts/IntelligenceContext';
import IntelligenceChat from './IntelligenceChat';
import './GlobalAIChat.css';

/**
 * GlobalAIChat — Step 2 update.
 *
 * Now builds a structured locationContext from IntelligenceContext
 * (which App.js keeps in sync with currentView on every navigation).
 *
 * User identity hints (name, role) are read from localStorage for UX only.
 * They are NEVER used for authorization — the backend JWT is the authority.
 */
export default function GlobalAIChat() {
  const {
    isChatOpen, toggleChat,
    workspaceState, currentView, pageName, academicYear,
  } = useIntelligence();

  // Build structured locationContext for every chat request.
  // This is sent as a hint to the backend — backend JWT is still authoritative for auth.
  const locationContext = {
    route:        currentView   || null,         // view key (e.g. "excelManager")
    page:         pageName      || null,         // human label (e.g. "Data Manager")
    moduleId:     workspaceState?.module_id  || null,
    formId:       workspaceState?.form_id    || null,
    sectionId:    workspaceState?.section_id || null,
    academicYear: academicYear  || null,
  };

  return (
    <>
      <IntelligenceChat
        isOpen={isChatOpen}
        onClose={toggleChat}
        locationContext={locationContext}
      />
    </>
  );
}
