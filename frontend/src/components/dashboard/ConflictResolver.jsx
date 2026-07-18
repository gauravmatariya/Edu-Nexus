/**
 * ConflictResolver.jsx — Shows conflicting values from multiple sources.
 *
 * When AI finds different values from multiple sources for the same field,
 * this component shows a side-by-side comparison so the user can pick.
 */

import React from "react";

const SOURCE_LABELS = {
  knowledge_base: "Knowledge Base",
  completed_form: "Previous Form",
  previous_module: "Previous Module",
  archived_history: "Archived History",
  user_profile: "User Profile",
};

export default function ConflictResolver({ conflicts, onResolve, onClose }) {
  if (!conflicts || conflicts.length === 0) return null;

  return (
    <div className="autofill-conflict-overlay" onClick={onClose}>
      <div className="autofill-conflict-popup" onClick={e => e.stopPropagation()}>
        <div className="autofill-conflict-header">
          <div className="autofill-conflict-icon-wrap">
            <span className="autofill-conflict-icon">⚖️</span>
          </div>
          <h3 className="autofill-conflict-title">Conflicting Values Found</h3>
          <p className="autofill-conflict-subtitle">
            The AI found different values from multiple sources for {conflicts.length} field{conflicts.length !== 1 ? "s" : ""}.
            Please choose which value to use.
          </p>
        </div>

        <div className="autofill-conflict-list">
          {conflicts.map((conflict, idx) => (
            <div key={conflict.fieldName + idx} className="autofill-conflict-item">
              <h4 className="autofill-conflict-field-name">
                {conflict.fieldLabel || conflict.fieldName}
              </h4>
              <div className="autofill-conflict-candidates">
                {conflict.candidates.map((candidate, cIdx) => (
                  <button
                    key={cIdx}
                    type="button"
                    className="autofill-conflict-candidate"
                    onClick={() => onResolve(conflict.fieldName, candidate.value)}
                  >
                    <div className="autofill-candidate-value">
                      {String(candidate.value)}
                    </div>
                    <div className="autofill-candidate-meta">
                      <span className="autofill-candidate-source">
                        {SOURCE_LABELS[candidate.source] || candidate.source}
                      </span>
                      <span className="autofill-candidate-confidence">
                        {candidate.confidence}% confidence
                      </span>
                      {candidate.sourceModule && (
                        <span className="autofill-candidate-module">
                          from {candidate.sourceModule}
                        </span>
                      )}
                    </div>
                    <span className="autofill-candidate-select">Select ↗</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="autofill-conflict-actions">
          <button type="button" className="btn icon-btn" onClick={onClose}>
            Use AI Recommendation for All
          </button>
        </div>
      </div>
    </div>
  );
}
