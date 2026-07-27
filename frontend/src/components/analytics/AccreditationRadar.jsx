import React from "react";
import {
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import "./AccreditationRadar.css";

/**
 * AccreditationRadar — Recharts-powered radar chart showing criterion coverage
 * for NAAC/NBA/NIRF accreditation frameworks.
 */
export default function AccreditationRadar({ framework, criteria = [], overallScore = 0, color = "#6366f1" }) {
  const data = criteria.map(c => ({
    subject: c.id || c.name?.split(" ")[0],
    fullName: c.name,
    score: c.readinessScore || 0,
    fullMark: 100,
  }));

  const getStatusColor = (score) => {
    if (score >= 80) return "#10b981";
    if (score >= 50) return "#f59e0b";
    return "#ef4444";
  };

  if (data.length === 0) {
    return (
      <div className="accreditation-radar empty">
        <p>No criteria data available</p>
      </div>
    );
  }

  return (
    <div className="accreditation-radar">
      <div className="radar-header">
        <div>
          <h4 className="radar-title">{framework}</h4>
          <span className="radar-subtitle">Readiness Coverage</span>
        </div>
        <div className="radar-score" style={{ color: getStatusColor(overallScore) }}>
          {overallScore}
          <span className="radar-score-label">/100</span>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={240}>
        <RadarChart data={data} margin={{ top: 8, right: 20, bottom: 8, left: 20 }}>
          <PolarGrid stroke="var(--border-light)" />
          <PolarAngleAxis
            dataKey="subject"
            tick={{ fill: "var(--text-secondary)", fontSize: 11, fontWeight: 500 }}
          />
          <Radar
            name={framework}
            dataKey="score"
            stroke={color}
            fill={color}
            fillOpacity={0.18}
            strokeWidth={2}
            dot={{ r: 3, fill: color }}
            activeDot={{ r: 5 }}
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload;
              return (
                <div className="radar-tooltip">
                  <p className="tt-name">{d.fullName}</p>
                  <p className="tt-score" style={{ color: getStatusColor(d.score) }}>
                    {d.score}% coverage
                  </p>
                </div>
              );
            }}
          />
        </RadarChart>
      </ResponsiveContainer>

      {/* Criterion status pills */}
      <div className="radar-pills">
        {criteria.slice(0, 7).map(c => (
          <span
            key={c.id}
            className={`radar-pill ${c.status || "gap"}`}
            title={c.name}
          >
            {c.id} — {c.readinessScore ?? 0}%
          </span>
        ))}
      </div>
    </div>
  );
}
