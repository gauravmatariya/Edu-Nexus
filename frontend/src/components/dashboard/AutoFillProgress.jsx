/**
 * AutoFillProgress.jsx — Animated progress stepper for AI auto-fill.
 *
 * Displays 11 intelligent processing phases with animated indicators.
 * Never freezes UI — all animation is CSS-based.
 */

import React, { useState, useEffect, useRef } from "react";

const PHASES = [
  { label: "Uploading Template",        icon: "📤" },
  { label: "Reading Document",          icon: "📖" },
  { label: "Analyzing Layout",          icon: "🔍" },
  { label: "Searching Knowledge Base",  icon: "🧠" },
  { label: "Comparing Existing Records",icon: "📊" },
  { label: "Matching Fields",           icon: "🔗" },
  { label: "Auto Filling",             icon: "✨" },
  { label: "Validating Information",    icon: "✅" },
  { label: "Learning New Data",         icon: "📚" },
  { label: "Saving Results",           icon: "💾" },
  { label: "Completed",                icon: "🎉" },
];

export default function AutoFillProgress({ onComplete, isRunning }) {
  const [currentPhase, setCurrentPhase] = useState(0);
  const [progress, setProgress] = useState(0);
  const intervalRef = useRef(null);

  useEffect(() => {
    if (!isRunning) return;

    let phaseIdx = 0;
    let pct = 0;

    intervalRef.current = setInterval(() => {
      pct = Math.min(100, pct + 3 + Math.random() * 5);
      phaseIdx = Math.min(PHASES.length - 1, Math.floor((pct / 100) * PHASES.length));

      setProgress(pct);
      setCurrentPhase(phaseIdx);

      if (pct >= 100) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }, 300);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isRunning]);

  // When progress hits 100 and we have a complete callback, fire it
  useEffect(() => {
    if (progress >= 100 && onComplete) {
      const t = setTimeout(onComplete, 600);
      return () => clearTimeout(t);
    }
  }, [progress, onComplete]);

  const completeProgress = Math.round(progress);

  return (
    <div className="autofill-progress-container">
      <div className="autofill-progress-visual">
        <div className="autofill-progress-ring">
          <div className="autofill-progress-ring-inner" />
          <span className="autofill-progress-ring-icon">
            {PHASES[currentPhase]?.icon || "🤖"}
          </span>
        </div>
      </div>

      <h3 className="autofill-progress-title">AI Auto Fill in Progress</h3>

      <div className="autofill-progress-bar-wrap">
        <div className="autofill-progress-bar">
          <div
            className="autofill-progress-bar-fill"
            style={{ width: `${completeProgress}%` }}
          />
        </div>
        <span className="autofill-progress-pct">{completeProgress}%</span>
      </div>

      <p className="autofill-progress-phase">
        {PHASES[currentPhase]?.label || "Processing..."}
      </p>

      <div className="autofill-progress-steps">
        {PHASES.map((phase, idx) => {
          const isDone = idx < currentPhase;
          const isActive = idx === currentPhase;
          return (
            <div
              key={phase.label}
              className={`autofill-step ${isDone ? "done" : ""} ${isActive ? "active" : ""}`}
            >
              <span className="autofill-step-dot">
                {isDone ? "✓" : isActive ? phase.icon : (idx + 1)}
              </span>
              <span className="autofill-step-label">{phase.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
