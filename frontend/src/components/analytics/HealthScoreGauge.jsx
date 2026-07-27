import React, { useEffect, useRef } from "react";
import "./HealthScoreGauge.css";

/**
 * HealthScoreGauge — Animated circular gauge showing Institutional Health Score.
 * Uses SVG stroke-dashoffset animation for smooth rendering.
 */
export default function HealthScoreGauge({ score = 0, size = 180, label = "Health Score" }) {
  const circleRef = useRef(null);

  const radius = (size / 2) - 16;
  const circumference = 2 * Math.PI * radius;
  const clampedScore = Math.max(0, Math.min(100, score));

  // Color based on score range
  const getColor = (s) => {
    if (s >= 75) return "#10b981"; // green
    if (s >= 50) return "#f59e0b"; // amber
    if (s >= 25) return "#f97316"; // orange
    return "#ef4444";              // red
  };

  const getLabel = (s) => {
    if (s >= 75) return "Excellent";
    if (s >= 50) return "Good";
    if (s >= 25) return "Needs Attention";
    return "Critical";
  };

  const color = getColor(clampedScore);
  const offset = circumference - (clampedScore / 100) * circumference;

  useEffect(() => {
    if (!circleRef.current) return;
    // Animate from full offset (empty) to target
    circleRef.current.style.strokeDashoffset = circumference;
    requestAnimationFrame(() => {
      circleRef.current.style.transition = "stroke-dashoffset 1.4s cubic-bezier(0.4, 0, 0.2, 1)";
      circleRef.current.style.strokeDashoffset = offset;
    });
  }, [score, offset, circumference]);

  return (
    <div className="health-gauge" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Background track */}
        <circle
          cx={size / 2} cy={size / 2} r={radius}
          fill="none"
          stroke="var(--border-light)"
          strokeWidth="10"
        />
        {/* Progress arc */}
        <circle
          ref={circleRef}
          cx={size / 2} cy={size / 2} r={radius}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ filter: `drop-shadow(0 0 6px ${color}60)` }}
        />
      </svg>
      {/* Center text */}
      <div className="gauge-center">
        <span className="gauge-score" style={{ color }}>{clampedScore}</span>
        <span className="gauge-label">{getLabel(clampedScore)}</span>
        <span className="gauge-title">{label}</span>
      </div>
    </div>
  );
}
