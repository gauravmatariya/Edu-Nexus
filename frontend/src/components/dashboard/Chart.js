import React, { useState, useEffect, useRef } from "react";
import "./Chart.css";

const Chart = ({
  data, // Array of objects with x and y values: [{ x: 'Jan', y: 100 }, ...]
  type = "line", // line, bar, area
  width,
  height = 200,
  color = "var(--color-primary)",
  secondaryColor = "var(--color-secondary)",
  showGrid = true,
  showPoints = true,
  showTooltip = true,
  animate = true,
  className = "",
  ...props
}) => {
  const [chartDimensions, setChartDimensions] = useState({ width: 0, height: 0 });
  const [tooltip, setTooltip] = useState({ show: false, x: 0, y: 0, data: null });
  const chartRef = useRef(null);

  // Update dimensions when component mounts or resizes
  useEffect(() => {
    const updateDimensions = () => {
      if (chartRef.current) {
        const rect = chartRef.current.getBoundingClientRect();
        setChartDimensions({
          width: rect.width || width || 400,
          height: rect.height || height || 200
        });
      }
    };

    // Initial measurement
    updateDimensions();

    // Update on resize
    window.addEventListener("resize", updateDimensions);
    return () => window.removeEventListener("resize", updateDimensions);
  }, [width, height]);

  if (!data || data.length === 0) {
    return (
      <div className={`chart-container ${className}`} ref={chartRef}>
        <div className="chart-content">
          <div className="chart-title">{props.title || "Chart"}</div>
          <p className="text-center text-muted py-4">No data available</p>
        </div>
      </div>
    );
  }

  // Extract x and y values
  const xValues = data.map(d => d.x);
  const yValues = data.map(d => d.y);

  // Calculate scales
  const xScale = (index) =>
    (chartDimensions.width * (index / (data.length - 1))) || 0;

  const yScale = (value) => {
    const minY = Math.min(...yValues);
    const maxY = Math.max(...yValues);
    const range = maxY - minY || 1;
    return chartDimensions.height - ((value - minY) / range * chartDimensions.height);
  };

  // Generate path for line/area chart
  const getPath = () => {
    if (data.length === 0) return "";

    const points = data.map((d, i) => {
      const x = xScale(i);
      const y = yScale(d.y);
      return `${x},${y}`;
    }).join(" ");

    return `M${points}`;
  };

  // Generate bars for bar chart
  const getBars = () => {
    if (data.length === 0) return [];

    const barWidth = Math.max(10, (chartDimensions.width * 0.8) / data.length);
    const barSpacing = (chartDimensions.width * 0.2) / data.length;

    return data.map((d, i) => {
      const x = (i * (barWidth + barSpacing)) + barSpacing/2;
      const height = chartDimensions.height - yScale(d.y);
      const y = yScale(d.y);

      return (
        <rect
          key={i}
          x={x}
          y={y}
          width={barWidth}
          height={height}
          fill={color}
          rx={2}
        >
          {animate && (
            <>
              <animate
                attributeName="height"
                from="0"
                to={height}
                begin="0s"
                dur="0.8s"
                fill="freeze"
                easing="ease-out"
              />
              <animate
                attributeName="y"
                from={chartDimensions.height}
                to={y}
                begin="0s"
                dur="0.8s"
                fill="freeze"
                easing="ease-out"
              />
            </>
          )}
        </rect>
      );
    });
  };

  // Handle mouse move for tooltip
  const handleMouseMove = (e) => {
    if (!showTooltip || !chartRef.current) return;

    const rect = chartRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Find closest data point
    const closestIndex = Math.round(
      (x / chartDimensions.width) * (data.length - 1)
    );
    const clampedIndex = Math.max(0, Math.min(data.length - 1, closestIndex));

    setTooltip({
      show: true,
      x: x,
      y: y,
      data: data[clampedIndex],
      index: clampedIndex
    });
  };

  // Handle mouse leave
  const handleMouseLeave = () => {
    if (showTooltip) {
      setTooltip(prev => ({ ...prev, show: false }));
    }
  };

  return (
    <div
      className={`chart-container ${className}`}
      ref={chartRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{ width, height }}
    >
      {showGrid && (
        <svg className="chart-grid" width="100%" height="100%">
          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((position, index) => (
            <line
              key={`h-${index}`}
              className="chart-grid-line"
              x1="0"
              y1={position * 100 + "%"}
              x2="100%"
              y2={position * 100 + "%"}
            />
          ))}

          {/* Vertical grid lines */}
          {data.map((_, index) => (
            <line
              key={`v-${index}`}
              className="chart-grid-line"
              x1={`${(index / (data.length - 1)) * 100}%`}
              y1="0"
              x2={`${(index / (data.length - 1)) * 100}%`}
              y2="100%"
            />
          ))}
        </svg>
      )}

      <svg className="chart-content" width="100%" height="100%">
        {/* Axes */}
        <line
          className="chart-axis"
          x1="0"
          y1={chartDimensions.height}
          x2={chartDimensions.width}
          y2={chartDimensions.height}
        />
        <line
          className="chart-axis"
          x1="0"
          y1="0"
          x2="0"
          y2={chartDimensions.height}
        />

        {/* Chart content */}
        {type === "bar" && getBars()}
        {type === "line" && (
          <path
            d={getPath()}
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {animate && (
              <animateTransform
                attributeName="transform"
                type="scale"
                from="0 1"
                to="1 1"
                begin="0s"
                dur="0.8s"
                fill="freeze"
              />
            )}
          </path>
        )}
        {type === "area" && (
          <>
            <path
              d={`${getPath()} L${chartDimensions.width} ${chartDimensions.height} L0 ${chartDimensions.height} Z`}
              fill={color}
              fillOpacity="0.1"
            >
              {animate && (
                <animateTransform
                  attributeName="transform"
                  type="scale"
                  from="0 1"
                  to="1 1"
                  begin="0s"
                  dur="0.8s"
                  fill="freeze"
                />
              )}
            </path>
            <path
              d={getPath()}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {animate && (
                <animateTransform
                  attributeName="transform"
                  type="scale"
                  from="0 1"
                  to="1 1"
                  begin="0s"
                  dur="0.8s"
                  fill="freeze"
                />
              )}
            </path>
          </>
        )}

        {/* Points for line/area charts */}
        {(type === "line" || type === "area") && showPoints && (
          <g>
            {data.map((d, i) => {
              const x = xScale(i);
              const y = yScale(d.y);

              return (
                <circle
                  key={i}
                  cx={x}
                  cy={y}
                  r="4"
                  fill={color}
                >
                  {animate && (
                    <animate
                      attributeName="r"
                      from="0"
                      to="4"
                      begin={`${i * 0.1}s`}
                      dur="0.3s"
                      fill="freeze"
                    />
                  )}
                </circle>
              );
            })}
          </g>
        )}

        {/* Tooltip */}
        {showTooltip && tooltip.show && tooltip.data && (
          <foreignObject x="0" y="0" width="100%" height="100%">
            <div
              className="chart-tooltip show"
              style={{
                left: `${tooltip.x}px`,
                top: `${tooltip.y}px`
              }}
            >
              <div>
                <strong>{tooltip.data.x}</strong>: <span>{tooltip.data.y}</span>
              </div>
            </div>
          </foreignObject>
        )}
      </svg>

      <div className="chart-title">{props.title || "Chart"}</div>
    </div>
  );
};

Chart.defaultProps = {
  data: [],
  type: "line",
  width: 400,
  height: 200,
  color: "var(--color-primary)",
  secondaryColor: "var(--color-secondary)",
  showGrid: true,
  showPoints: true,
  showTooltip: true,
  animate: true,
  className: "",
  title: "Chart"
};

export default Chart;