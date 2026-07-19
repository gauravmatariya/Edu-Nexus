import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import KpiCard from "../components/dashboard/KpiCard";
import Sparkline from "../components/dashboard/Sparkline";
import Chart from "../components/dashboard/Chart";
import "./AnalyticsDashboard.css";

const AnalyticsDashboard = () => {
  // Sample data - in a real app, this would come from an API
  const [stats, setStats] = useState([
    {
      id: 1,
      title: "Total Revenue",
      value: 245670,
      prefix: "$",
      suffix: "",
      trend: 12.5,
      goal: 300000,
      status: "success",
      trendData: [120, 135, 148, 160, 175, 190, 205, 220, 230, 245],
      icon: "💰"
    },
    {
      id: 2,
      title: "Active Users",
      value: 12450,
      prefix: "",
      suffix: "",
      trend: 8.3,
      goal: 15000,
      status: "success",
      trendData: [8500, 9200, 9800, 10500, 11000, 11800, 12100, 12300, 12400, 12450],
      icon: "👥"
    },
    {
      id: 3,
      title: "Conversion Rate",
      value: 3.2,
      prefix: "",
      suffix: "%",
      trend: -0.5,
      goal: 5.0,
      status: "warning",
      trendData: [4.2, 4.0, 3.8, 3.5, 3.3, 3.1, 3.0, 3.1, 3.2, 3.2],
      icon: "📈"
    },
    {
      id: 4,
      title: "Support Tickets",
      value: 425,
      prefix: "",
      suffix: "",
      trend: -15.2,
      goal: 500,
      status: "success", // Lower is better for tickets
      trendData: [650, 600, 550, 500, 480, 460, 440, 430, 425, 425],
      icon: "🎫"
    }
  ]);

  // Chart data
  const revenueChartData = [
    { x: "Jan", y: 120 },
    { x: "Feb", y: 135 },
    { x: "Mar", y: 148 },
    { x: "Apr", y: 160 },
    { x: "May", y: 175 },
    { x: "Jun", y: 190 },
    { x: "Jul", y: 205 },
    { x: "Aug", y: 220 },
    { x: "Sep", y: 230 },
    { x: "Oct", y: 245 },
    { x: "Nov", y: 250 },
    { x: "Dec", y: 260 }
  ];

  const userGrowthData = [
    { x: "Jan", y: 8500 },
    { x: "Feb", y: 9200 },
    { x: "Mar", y: 9800 },
    { x: "Apr", y: 10500 },
    { x: "May", y: 11000 },
    { x: "Jun", y: 11800 },
    { x: "Jul", y: 12100 },
    { x: "Aug", y: 12300 },
    { x: "Sep", y: 12400 },
    { x: "Oct", y: 12450 },
    { x: "Nov", y: 12500 },
    { x: "Dec", y: 12600 }
  ];

  const conversionRateData = [
    { x: "Jan", y: 4.2 },
    { x: "Feb", y: 4.0 },
    { x: "Mar", y: 3.8 },
    { x: "Apr", y: 3.5 },
    { x: "May", y: 3.3 },
    { x: "Jun", y: 3.1 },
    { x: "Jul", y: 3.0 },
    { x: "Aug", y: 3.1 },
    { x: "Sep", y: 3.2 },
    { x: "Oct", y: 3.2 },
    { x: "Nov", y: 3.3 },
    { x: "Dec", y: 3.4 }
  ];

  // Simulate data updates
  useEffect(() => {
    const interval = setInterval(() => {
      // Update stats with slight variations to simulate live data
      setStats(prevStats =>
        prevStats.map(stat => ({
          ...stat,
          value: Math.max(0, stat.value + (Math.random() - 0.5) * (stat.value * 0.02)),
          trend: ((Math.random() - 0.5) * 2).toFixed(1),
          trendData: [
            ...stat.trendData.slice(1),
            Math.max(0, stat.value + (Math.random() - 0.5) * (stat.value * 0.05))
          ].slice(-10) // Keep last 10 points
        }))
      );
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2, duration: 0.8 }}
      className="analytics-dashboard"
    >
      <div className="dashboard-header">
        <h1>Analytics Dashboard</h1>
        <div className="dashboard-controls">
          <button className="btn btn-sm btn-outline">Refresh</button>
          <select className="select select-sm">
            <option value="7d">Last 7 Days</option>
            <option value="30d" selected>Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
          </select>
        </div>
      </div>

      <div className="dashboard-grid">
        {stats.map(stat => (
          <motion.div
            key={stat.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 * stat.id, duration: 0.6 }}
          >
            <KpiCard
              title={stat.title}
              value={stat.value}
              prefix={stat.prefix}
              suffix={stat.suffix}
              trend={stat.trend}
              goal={stat.goal}
              status={stat.status}
              icon={stat.icon}
              trendData={stat.trendData}
              showTrend={true}
              showGoal={true}
              animateCount={true}
              duration={1500}
            />
          </motion.div>
        ))}
      </div>

      {/* Advanced charts section */}
      <div className="dashboard-charts">
        <h2>Performance Trends</h2>
        <div className="charts-grid">
          <div className="chart-card">
            <Chart
              data={revenueChartData}
              type="line"
              color="var(--color-success)"
              title="Revenue Trend"
              showPoints
              showTooltip
              animate
              height={250}
            />
          </div>

          <div className="chart-card">
            <Chart
              data={userGrowthData}
              type="line"
              color="var(--color-primary)"
              title="User Growth"
              showPoints
              showTooltip
              animate
              height={250}
            />
          </div>

          <div className="chart-card">
            <Chart
              data={conversionRateData}
              type="area"
              color="var(--color-warning)"
              title="Conversion Rate"
              showPoints
              showTooltip
              animate
              height={250}
            />
          </div>

          <div className="chart-card">
            <Chart
              data={[
                { x: "Jan", y: 650 },
                { x: "Feb", y: 600 },
                { x: "Mar", y: 550 },
                { x: "Apr", y: 500 },
                { x: "May", y: 480 },
                { x: "Jun", y: 460 },
                { x: "Jul", y: 440 },
                { x: "Aug", y: 430 },
                { x: "Sep", y: 425 },
                { x: "Oct", y: 425 },
                { x: "Nov", y: 420 },
                { x: "Dec", y: 415 }
              ]}
              type="bar"
              color="var(--color-error)"
              title="Support Tickets"
              showTooltip
              animate
              height={250}
            />
          </div>
        </div>
      </div>

      {/* Additional insights section */}
      <div className="dashboard-insights">
        <h2>Key Insights</h2>
        <div className="insights-grid">
          <div className="insight-card">
            <h3>Revenue Forecast</h3>
            <p className="text-muted">Based on current trends, revenue is projected to reach $320K by Q1 next year.</p>
            <div className="insight-metric">
              <span className="text-success">+12.5%</span> MoM growth
            </div>
          </div>

          <div className="insight-card">
            <h3>User Engagement</h3>
            <p className="text-muted">User retention has improved by 8% this month, indicating improved product-market fit.</p>
            <div className="insight-metric">
              <span className="text-success">+8.3%</span> YoY growth
            </div>
          </div>

          <div className="insight-card">
            <h3>System Performance</h3>
            <p className="text-muted">Average response time has decreased by 15% following infrastructure optimizations.</p>
            <div className="insight-metric">
              <span className="text-success">-15%</span> latency improvement
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

export default AnalyticsDashboard;