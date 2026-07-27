import React from 'react';
import { useIntelligence } from '../../contexts/IntelligenceContext';
import './AIAssistantPanel.css';

export default function AIAssistantPanel() {
  const { workspaceState, toggleChat } = useIntelligence();

  // If no active module context, we might hide the panel or show general tips
  if (!workspaceState.module_id) {
    return null; 
  }

  return (
    <div className="ai-assistant-panel">
      <div className="assistant-header">
        <span className="ai-icon">✨</span>
        <h4>Contextual Suggestions</h4>
      </div>
      
      <div className="assistant-content">
        <p className="assistant-tip">
          Based on your work in Module {workspaceState.module_id}, Copilot has identified 2 missing fields.
        </p>
        
        <button className="action-btn" onClick={toggleChat}>
          Ask Copilot to Auto-fill
        </button>
      </div>
    </div>
  );
}
