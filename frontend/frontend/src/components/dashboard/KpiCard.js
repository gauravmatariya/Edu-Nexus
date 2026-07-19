import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { motion } from "framer-motion";
import Sparkline from "./Sparkline";
import "./KpiCard.css";

const KpiCard = ({
  title,
  value,
  prefix = "",
  suffix = "",
  trendData, // array of numbers for sparkline
  goal, // target value
  status, // "success", "warning", "error", "info"
  showTrend = true,
  showGoal = true,
  animateCount = true,
  duration = 2000,
  className,
  isUpdating = false, // New prop to indicate when data is updating
  ...props
}) => {
  const [animatedValue, setAnimatedValue] = useState(0);
  const [hasAnimated, setHasAnimated] = useState(false);

  // Animate the counter when value changes or when updating
  useEffect(() => {
    if (animateCount && !hasAnimated) {
      setHasAnimated(true);
      const start = 0;
      const end = value;
      const startTime = performance.now();

      const step = (currentTime) => {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = 1 - Math.pow(1 - progress, 3); // easeOutCubic
        const currentValue = start + (end - start) * easedProgress;
        setAnimatedValue(currentValue);

        if (progress < 1) {
          requestAnimationFrame(step);
        }
      };

      requestAnimationFrame(step);
    } else if (!animateCount) {
      setAnimatedValue(value);
    }
  }, [value, animateCount, duration, hasAnimated]);

  // Format number with commas
  const formatNumber = (num) => {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  };

  // Calculate progress percentage towards goal
  const progress = goal && value !== undefined ? Math.min((value / goal) * 100, 100) : 0;

  // Determine trend direction
  let trendDirection = "neutral";
  if (trendData && trendData.length >= 2) {
    const last = trendData[trendData.length - 1];
    const prev = trendData[trendData.length - 2];
    trendDirection = last > prev ? "up" : (last < prev ? "down" : "equal");
  }

  return (
    <motion.div
      whileHover={{ scale: 1.02, y: -4 }}
      whileTap={{ scale: 0.98 }}
      className={`kpi-card ${status || ""} ${className} ${isUpdating ? 'updating' : ''}`}
      {...props}
      style={{
        transform: isUpdating ? 'scale(1.02)' : 'scale(1)',
        transition: 'transform 0.3s ease'
      }}
    >
      <div className="kpi-card-content">
        {/* Header with title and status/badge */}
        <div className="kpi-card-header">
          <h3 className="kpi-card-title">{title}</h3>
          {status && (
            <span className={`kpi-status-badge status-${status}`}>
              {status.charAt(0).toUpperCase() + status.slice(1)}
            </span>
          )}
        </div>

        {/* Main value */}
        <div className="kpi-card-value">
          {prefix}{formatNumber(Math.round(animatedValue))}{suffix}
        </div>

        {/* Sub-info: goal progress or trend */}
        <div className="kpi-card-sub-info">
          {showGoal && goal !== undefined && (
            <div className="kpi-goal-progress">
              <span className="kpi-goal-text">Goal: {formatNumber(goal)}</span>
              <div className="kpi-progress-bar">
                <div
                  className="kpi-progress-fill"
                  style={{ width: `${progress}%` }}
                ></div>
              </div>
            </div>
          )}

          {showTrend && trendData && trendData.length > 0 && (
            <div className="kpi-trend">
              <span className={`kpi-trend-direction trend-${trendDirection}`}>
                {trendDirection === "up" ? "▲" : trendDirection === "down" ? "▼" : "―"}
              </span>
              <Sparkline
                data={trendData}
                color="var(--color-text-secondary)"
                height={20}
                showPoints={false}
                className="sparkline"
              />
            </div>
          )}
        </div>
      </div>

      {/* Optional decorative element for 3D effect */}
      <div className="kpi-card-glow"></div>
    </motion.div>
  );
};

KpiCard.propTypes = {
  title: PropTypes.string.isRequired,
  value: PropTypes.number,
  prefix: PropTypes.string,
  suffix: PropTypes.string,
  trendData: PropTypes.arrayOf(PropTypes.number),
  goal: PropTypes.number,
  status: PropTypes.oneOf(["success", "warning", "error", "info"]),
  showTrend: PropTypes.bool,
  showGoal: PropTypes.bool,
  animateCount: PropTypes.bool,
  duration: PropTypes.number,
  className: PropTypes.string,
  isUpdating: PropTypes.bool
};

KpiCard.defaultProps = {
  value: 0,
  prefix: "",
  suffix: "",
  trendData: [],
  goal: null,
  status: null,
  showTrend: true,
  showGoal: true,
  animateCount: true,
  duration: 2000,
  className: "",
  isUpdating: false
};

export default KpiCard;