import React from "react";
import { motion } from "framer-motion";
import "./InsightCard.css";

const CATEGORY_META = {
  strength:    { icon: "🏆", color: "#10b981", bg: "rgba(16, 185, 129, 0.08)" },
  risk:        { icon: "⚠️", color: "#ef4444", bg: "rgba(239, 68, 68, 0.08)"  },
  opportunity: { icon: "💡", color: "#6366f1", bg: "rgba(99, 102, 241, 0.08)" },
  warning:     { icon: "🔔", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.08)" },
};

const IMPACT_COLORS = {
  high:   "#ef4444",
  medium: "#f59e0b",
  low:    "#10b981",
};

/**
 * InsightCard — Displays a single AI-generated institutional insight.
 */
export default function InsightCard({ insight, index = 0 }) {
  const meta = CATEGORY_META[insight.category] || CATEGORY_META.opportunity;
  const impactColor = IMPACT_COLORS[insight.impact] || "#6366f1";

  return (
    <motion.div
      className="insight-card"
      style={{ borderLeftColor: meta.color }}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.1, duration: 0.4 }}
    >
      <div className="insight-card-header">
        <div className="insight-icon" style={{ background: meta.bg }}>
          {meta.icon}
        </div>
        <div className="insight-meta">
          <h4 className="insight-title">{insight.title}</h4>
          <div className="insight-tags">
            <span className="insight-tag category" style={{ color: meta.color, background: meta.bg }}>
              {insight.category}
            </span>
            <span className="insight-tag impact" style={{ color: impactColor }}>
              {insight.impact?.toUpperCase()} IMPACT
            </span>
            {insight.confidence != null && (
              <span className="insight-tag confidence">
                {insight.confidence}% confidence
              </span>
            )}
          </div>
        </div>
      </div>

      <p className="insight-finding">{insight.finding}</p>

      <div className="insight-recommendation">
        <span className="rec-label">→ Recommended Action</span>
        <p>{insight.recommendation}</p>
      </div>
    </motion.div>
  );
}
