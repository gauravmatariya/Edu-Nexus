import React from 'react';
import { useIntelligence } from '../../contexts/IntelligenceContext';
import IntelligenceChat from './IntelligenceChat';
import './GlobalAIChat.css';

export default function GlobalAIChat() {
  const { isChatOpen, toggleChat, workspaceState } = useIntelligence();

  return (
    <>
      <button 
        className="global-ai-fab" 
        onClick={toggleChat}
        aria-label="Toggle Copilot"
      >
        <span className="fab-icon">✨</span>
      </button>

      <IntelligenceChat 
        isOpen={isChatOpen} 
        onClose={toggleChat} 
        contextData={{ workspace_state: workspaceState }} 
      />
    </>
  );
}
