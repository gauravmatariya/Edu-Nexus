import React from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell
} from "recharts";
import "./DepartmentHeatmap.css";

const getBarColor = (rate) => {
  if (rate >= 75) return "#10b981";
  if (rate >= 50) return "#6366f1";
  if (rate >= 25) return "#f59e0b";
  return "#ef4444";
};

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="dept-tooltip">
      <p className="dt-dept">{d.department}</p>
      <p className="dt-row">👨‍🏫 Faculty: <strong>{d.faculty}</strong></p>
      <p className="dt-row">🎓 Students: <strong>{d.students}</strong></p>
      <p className="dt-row">📬 Submissions: <strong>{d.submissionRate}%</strong></p>
      <p className="dt-row">📚 KB Records: <strong>{d.knowledgeRecords}</strong></p>
    </div>
  );
};

/**
 * DepartmentHeatmap — Bar chart showing department submission rates
 * with color bands for visual benchmarking.
 */
export default function DepartmentHeatmap({ departments = [], onSelect }) {
  if (departments.length === 0) {
    return (
      <div className="dept-empty">
        <span>🏢</span>
        <p>No department data available. Ensure users have departments assigned.</p>
      </div>
    );
  }

  const sorted = [...departments].sort((a, b) => b.submissionRate - a.submissionRate);

  return (
    <div className="dept-heatmap">
      <ResponsiveContainer width="100%" height={Math.max(200, sorted.length * 42)}>
        <BarChart
          layout="vertical"
          data={sorted}
          margin={{ top: 0, right: 60, bottom: 0, left: 20 }}
        >
          <CartesianGrid horizontal={false} stroke="var(--border-light)" />
          <XAxis
            type="number"
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: "var(--text-tertiary)" }}
            tickFormatter={v => `${v}%`}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="department"
            width={130}
            tick={{ fontSize: 11, fill: "var(--text-secondary)", fontWeight: 500 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: "rgba(99,102,241,0.06)" }} />
          <Bar
            dataKey="submissionRate"
            radius={[0, 6, 6, 0]}
            maxBarSize={28}
            label={{ position: "right", formatter: v => `${v}%`, fontSize: 11, fill: "var(--text-secondary)", fontWeight: 600 }}
            style={{ cursor: onSelect ? "pointer" : "default" }}
            onClick={onSelect ? (data) => onSelect(data) : undefined}
          >
            {sorted.map((entry, i) => (
              <Cell key={i} fill={getBarColor(entry.submissionRate)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      {/* Legend */}
      <div className="dept-legend">
        {[["≥75% — Excellent", "#10b981"], ["50–74% — Good", "#6366f1"], ["25–49% — Needs Work", "#f59e0b"], ["<25% — Critical", "#ef4444"]].map(([l, c]) => (
          <span key={l} className="dept-legend-item">
            <span className="dl-dot" style={{ background: c }} />{l}
          </span>
        ))}
      </div>
    </div>
  );
}
