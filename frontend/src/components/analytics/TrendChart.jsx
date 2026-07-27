import React from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import "./TrendChart.css";

const COLORS = {
  institutionalHealthScore: "#6366f1",
  submissionRate: "#10b981",
  dataQualityScore: "#f59e0b",
  knowledgeGrowth: "#ec4899",
  aiSuccessRate: "#3b82f6",
};

const LABELS = {
  institutionalHealthScore: "Health Score",
  submissionRate: "Submission Rate",
  dataQualityScore: "Data Quality",
  knowledgeGrowth: "KB Growth",
  aiSuccessRate: "AI Success",
};

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="trend-tooltip">
      <p className="tt-period">{label}</p>
      {payload.map(entry => (
        <p key={entry.dataKey} style={{ color: entry.color }} className="tt-entry">
          <span className="tt-dot" style={{ background: entry.color }} />
          {LABELS[entry.dataKey] || entry.dataKey}: <strong>{Math.round(entry.value)}%</strong>
        </p>
      ))}
    </div>
  );
};

/**
 * TrendChart — Multi-series trend visualizer with selectable metrics.
 */
export default function TrendChart({ data = [], metrics = ["institutionalHealthScore", "submissionRate"] }) {
  if (data.length === 0) {
    return (
      <div className="trend-chart-empty">
        <span>📈</span>
        <p>Trend data will appear after the first monthly snapshot is computed.</p>
      </div>
    );
  }

  return (
    <div className="trend-chart">
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={data} margin={{ top: 8, right: 16, left: -10, bottom: 0 }}>
          <defs>
            {metrics.map(m => (
              <linearGradient key={m} id={`grad-${m}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={COLORS[m] || "#6366f1"} stopOpacity={0.25} />
                <stop offset="95%" stopColor={COLORS[m] || "#6366f1"} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" vertical={false} />
          <XAxis
            dataKey="period"
            tick={{ fontSize: 11, fill: "var(--text-tertiary)" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: "var(--text-tertiary)" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={v => `${v}%`}
          />
          <Tooltip content={<CustomTooltip />} />
          <Legend
            formatter={(value) => <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>{LABELS[value] || value}</span>}
          />
          {metrics.map(m => (
            <Area
              key={m}
              type="monotone"
              dataKey={m}
              name={m}
              stroke={COLORS[m] || "#6366f1"}
              strokeWidth={2.5}
              fill={`url(#grad-${m})`}
              dot={{ r: 3, fill: COLORS[m] || "#6366f1", strokeWidth: 0 }}
              activeDot={{ r: 5 }}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
