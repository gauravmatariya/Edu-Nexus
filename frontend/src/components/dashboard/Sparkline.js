import React from "react";
import "./Sparkline.css";

const Sparkline = ({
  data,
  width = 100,
  height = 30,
  color = "currentColor",
  lineWidth = 2,
  pointSize = 4,
  showPoints = false,
  smooth = true,
  className = "",
  fillArea = false,
  fillOpacity = 0.05,
  ...props
}) => {
  if (!data || data.length === 0) {
    return null;
  }

  const [minVal, maxVal] = [Math.min(...data), Math.max(...data)];
  const range = maxVal - minVal || 1; // Avoid division by zero

  // Normalize data to 0-1 range
  const normalized = data.map(val => (val - minVal) / range);

  // Create points for the line
  const points = normalized.map((val, index) => {
    const x = (index / (data.length - 1)) * width;
    const y = height - (val * height);
    return `${x},${y}`;
  }).join(" ");

  // Create the path
  const path = `M${points}`;

  // For smooth curve, we'll use a simple interpolation approach
  // In a production app, you might want to use a library like recharts or d3
  // For now, we'll use polyline but could enhance with curve smoothing

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`sparkline ${className}`}
      {...props}
    >
      {/* Optional: background area */}
      {fillArea && (
        <path
          d={
            `M0 ${height} L${points} L${width} ${height} Z`
          }
          fill="currentColor"
          fillOpacity={fillOpacity}
        />
      )}

      {/* The line */}
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={lineWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Optional: data points */}
      {showPoints && (
        <>
          {normalized.map((val, index) => {
            const x = (index / (data.length - 1)) * width;
            const y = height - (val * height);
            return (
              <circle
                key={index}
                cx={x}
                cy={y}
                r={pointSize}
                fill={color}
              />
            );
          })}
        </>
      )}
    </svg>
  );
};

Sparkline.defaultProps = {
  data: [],
  width: 100,
  height: 30,
  color: "currentColor",
  lineWidth: 2,
  pointSize: 4,
  showPoints: false,
  smooth: true,
  className: "",
  fillArea: false,
  fillOpacity: 0.05,
};

export default Sparkline;