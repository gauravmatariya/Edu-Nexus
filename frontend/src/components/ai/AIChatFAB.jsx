import React from 'react';
import './AIChatFAB.css';
import { useIntelligence } from '../../contexts/IntelligenceContext';

export default function AIChatFAB() {
  const { toggleChat } = useIntelligence();

  return (
    <button className="ai-chat-fab" onClick={toggleChat} aria-label="Launch AI Copilot">
      <div className="fab-glow-backdrop"></div>
      <div className="fab-glass-sphere">
        <div className="fab-inner-universe">
          {/* Central Sunstone Gold Core */}
          <div className="fab-core-star">
            <svg viewBox="0 0 100 100" className="fab-sparkle-svg">
              <path d="M50 0 L55 40 L95 50 L55 60 L50 100 L45 60 L5 50 L45 40 Z" fill="url(#sunstone-grad)" />
              <defs>
                <radialGradient id="sunstone-grad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fff7d6" />
                  <stop offset="40%" stopColor="#f5d76e" />
                  <stop offset="80%" stopColor="#d4af37" />
                  <stop offset="100%" stopColor="#9a7b20" />
                </radialGradient>
              </defs>
            </svg>
          </div>
          {/* Orbiting particles */}
          <div className="fab-particles-orbit">
            <div className="fab-particle p1"></div>
            <div className="fab-particle p2"></div>
            <div className="fab-particle p3"></div>
            <div className="fab-particle p4"></div>
          </div>
          <div className="fab-particles-orbit-reverse">
            <div className="fab-particle p5"></div>
            <div className="fab-particle p6"></div>
          </div>
        </div>
      </div>
    </button>
  );
}
