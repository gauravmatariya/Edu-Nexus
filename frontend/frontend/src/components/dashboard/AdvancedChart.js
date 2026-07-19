import React from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  RadarChart,
  PolarAngleAxis,
  PolarRadiusAxis,
  ComposedChart
} from "recharts";
import "./AdvancedChart.css";

const COLORS = ["#8884d8", "#82ca9d", "#ffc658"];

const COLORS_MAP = {
  primary: "var(--color-primary)",
  secondary: "var(--color-secondary)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  error: "var(--color-error)",
  info: "var(--color-info)"
};

const getColor = (color) => {
  return COLORS_MAP[color] || color || COLORS[0];
};

const AdvancedChart = ({
  data,
  type = "line", // line, bar, pie, radar, radialBar
  width,
  height = 300,
  color = "var(--color-primary)",
  dataKey,
  nameKey = "name",
  label,
  unit = "",
  showLegend = true,
  showTooltip = true,
  gridShown = true,
  barelyVisible = false,
  curve = "natural",
  ...props
}) => {
  const resolvedColor = getColor(color);

  // Handle empty data
  if (!data || data.length === 0) {
    return (
      <div className="chart-placeholder">
        <div className="chart-placeholder-content">
          <p className="text-muted">No data available</p>
        </div>
      </div>
    );
  }

  // Base chart styles
  const baseStyle = {
    fontFamily: "'Inter', sans-serif",
    fontSize: 12
  };

  return (
    <div className="advanced-chart-container" style={{ width, height }}>
      <ResponsiveContainer width="100%" height="100%">
        {type === "line" && (
          <LineChart
            data={data}
            margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
          >
            {/* Cartesian grid */}
            {gridShown && <CartesianGrid strokeDasharray="3 3" />}

            {/* X Axis */}
            <XAxis
              dataKey={nameKey}
              tick={false}
              axisLine={false}
              tickLine={false}
            />

            {/* Y Axis */}
            <YAxis
              tick={false}
              axisLine={false}
              tickLine={false}
              width={40}
            />

            {/* Tooltip */}
            {showTooltip && (
              <Tooltip
                separator=" : "
                contentStyle={{ background: "rgba(0,0,0,0.8)", color: "white", padding: "8px 12px", borderRadius: "4px" }}
                labelStyle={{ color: "#fff", fontSize: 12 }}
                wrapperStyle={{ pointerEvents: "none" }}
              />
            )}

            {/* Legend */}
            {showLegend && <Legend
              verticalAlign="top"
              horizontalAlign="right"
            />}

            {/* Line */}
            <Line
              type={type}
              dataKey={dataKey}
              stroke={resolvedColor}
              strokeWidth={2}
              isAnimationActive={true}
              animationBegin={400}
              animationDuration={1000}
              easement="ease-out"
              dot={false}
            />
          </LineChart>
        )}

        {type === "bar" && (
          <BarChart
            data={data}
            margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
          >
            {/* Cartesian grid */}
            {gridShown && <CartesianGrid strokeDasharray="3 3" />}

            {/* X Axis */}
            <XAxis
              dataKey={nameKey}
              tick={false}
              axisLine={false}
              tickLine={false}
            />

            {/* Y Axis */}
            <YAxis
              tick={false}
              axisLine={false}
              tickLine={false}
              width={40}
            />

            {/* Tooltip */}
            {showTooltip && (
              <Tooltip
                separator=" : "
                contentStyle={{ background: "rgba(0,0,0,0.8)", color: "white", padding: "8px 12px", borderRadius: "4px" }}
                labelStyle={{ color: "#fff", fontSize: 12 }}
                wrapperStyle={{ pointerEvents: "none" }}
              />
            )}

            {/* Legend */}
            {showLegend && <Legend
              verticalAlign="top"
              horizontalAlign="right"
            />}

            {/* Bars */}
            <Bar
              dataKey={dataKey}
              fill={resolvedColor}
              radius={[6, 6, 0, 0]}
              isAnimationActive={true}
              animationBegin={400}
              animationDuration={1000}
              easement="ease-out"
            />
          </BarChart>
        )}

        {type === "pie" && (
          <PieChart>
            <Pie
              data={data}
              dataKey={dataKey}
              nameKey={nameKey}
              cx="50%"
              cy="50%"
              innerRadius={60}
              outerRadius={80}
              labelLine={false}
              label={false}
            >
              {data.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
              ))}
            </Pie>
          </PieChart>
        )}

        {type === "radar" && (
          <RadarChart
            data={data}
            margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
          >
            {/* Polar angle axis */}
            <PolarAngleAxis dataKey={nameKey} />

            {/* Polar radius axis */}
            <PolarRadiusAxis />

            {/* Polygon points polygon points */}
            {/* Radar */}
            <Polygon points={{ points: data.map((entry, index) =>
                ({ x: 100 + Math.cos((index * 2 * Math.PI) / data.length) * 50,
                   y: 100 + Math.sin((index * 2 * Math.PI) / data.length) * 50 })
            ) }} stroke={resolvedColor} fill={resolvedColor} fillOpacity="0.1" />

            {/* Radar line */}
            <Radar
              dataKey={dataKey}
              stroke={resolvedColor}
              fill={resolvedColor}
              fillOpacity="0.2"
              isAnimationActive={true}
              animationBegin={400}
              animationDuration={1000}
              easement="ease-out"
            />

            {/* Tooltip */}
            {showTooltip && (
              <Tooltip
                separator=" : "
                contentStyle={{ background: "rgba(0,0,0,0.8)", color: "white", padding: "8px 12px", borderRadius: "4px" }}
                labelStyle={{ color: "#fff", fontSize: 12 }}
                wrapperStyle={{ pointerEvents: "none" }}
              />
            )}

            {/* Legend */}
            {showLegend && <Legend
              verticalAlign="top"
              horizontalAlign="right"
            />}
          </RadarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
};

export default AdvancedChart;