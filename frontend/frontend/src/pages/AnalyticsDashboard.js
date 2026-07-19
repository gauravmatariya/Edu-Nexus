import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import KpiCard from "./KpiCard";
import Sparkline from "./Sparkline";
import Chart from "./Chart";
import AdvancedChart from "./AdvancedChart";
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

  // Sample chart data
  const revenueChartData = [
    { name: "Jan", value: 120 },
    { name: "Feb", value: 135 },
    { name: "Mar", value: 148 },
    { name: "Apr", value: 160 },
    { name: "May", value: 175 },
    { name: "Jun", value: 190 },
    { name: "Jul", value: 205 },
    { name: "Aug", value: 220 },
    { name: "Sep", value: 230 },
    { name: "Oct", value: 245 },
    { name: "Nov", value: 250 },
    { name: "Dec", value: 260 }
  ];

  const userGrowthData = [
    { name: "Jan", value: 8500 },
    { name: "Feb", value: 9200 },
    { name: "Mar", value: 9800 },
    { name: "Apr", value: 10500 },
    { name: "May", value: 11000 },
    { name: "Jun", value: 11800 },
    { name: "Jul", value: 12100 },
    { name: "Aug", value: 12300 },
    { name: "Sep", value: 12400 },
    { name: "Oct", value: 12450 },
    { name: "Nov", value: 12500 },
    { name: "Dec", value: 12600 }
  ];

  const conversionRateData = [
    { name: "Jan", value: 4.2 },
    { name: "Feb", value: 4.0 },
    { name: "Mar", value: 3.8 },
    { name: "Apr": value: 3.5 },
    { name: "May", value: 3.3 },
    { name: "Jun", value: 3.1 },
    { name: "Jul", value: 3.0 },
    { name: "Aug", value: 3.1 },
    { name: "Sep", value: 3.2 },
    { name: "Oct", value: 3.2 },
    { name: "Nov", value: 3.3 },
    { name: "Dec", value: 3.4 }
  ];

  const supportTicketsData = [
    { name: "Jan", value: 650 },
    { name: "Feb", value: 600 },
    { name: "Mar", value: 550 },
    { name: "Apr", value: 500 },
    { name: "May", value: 480 },
    { name: "Jun", value: 460 },
    { name: "Jul", value: 440 },
    { name: "Aug", value: 430 },
    { name: "Sep", value: 425 },
    { name: "Oct", value: 425 },
    { name: "Nov", value: 420 },
    { name: "Dec", value: 415 }
  ];

  // Multi-series data for more complex charts
  const multiSeriesData = [
    { name: "Jan", revenue: 120, users: 8500, conversions: 4.2 },
    { name: "Feb", revenue: 135, users: 9200, conversions: 4.0 },
    { name: "Mar", revenue: 148, users: 9800, conversions: 3.8 },
    { name: "Apr", revenue: 160, users: 10500, conversions: 3.5 },
    { name: "May", revenue: 175, users: 11000, conversions: 3.3 },
    { name: "Jun", revenue: 190, users: 11800, conversions: 3.1 },
    { name: "Jul", revenue: 205, users: 12100, conversions: 3.0 },
    { name: "Aug", revenue: 220, users: 12300, conversions: 3.1 },
    { name: "Sep", revenue: 230, users: 12400, conversions: 3.2 },
    { name: "Oct", revenue: 245, users: 12450, conversions: 3.2 },
    { name: "Nov", revenue: 250, users: 12500, conversions: 3.3 },
    { name: "Dec", revenue: 260, users: 12600, conversions: 3.4 }
  ];

  // State for dashboard controls
  const [dateRange, setDateRange] = useState("30d");
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [showExportMenu, setShowExportMenu] = useState(false);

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

  // Format date for display
  const formatDate = (date) => {
    return new Date(date).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  // Export data as CSV
  const exportDataAsCSV = (data, filename) => {
    const csvRows = [];
    const headers = Object.keys(data[0]);
    csvRows.push(headers.join(','));

    data.forEach(row => {
      const values = headers.map(header => {
        const val = row[header];
        return typeof val === 'string' && val.includes(',') ? `"${val}"` : val;
      });
      csvRows.push(values.join(','));
    });

    const csvString = csvRows.join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Handle date range change
  const handleDateRangeChange = (range) => {
    setDateRange(range);
    setShowDatePicker(false);
  };

  // Handle date selection
  const handleDateSelect = (date) => {
    setSelectedDate(date);
    setShowDatePicker(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2, duration: 0.8 }}
      className="analytics-dashboard"
    >
      <div className="dashboard-header">
        <div className="header-left">
          <h1>Analytics Dashboard</h1>
          <div className="date-range-selector">
            <button
              className={`btn btn-sm btn-outline ${dateRange === '7d' ? 'active' : ''}`}
              onClick={() => handleDateRangeChange('7d')}
            >
              7D
            </button>
            <button
              className={`btn btn-sm btn-outline ${dateRange === '30d' ? 'active' : ''}`}
              onClick={() => handleDateRangeChange('30d')}
            >
              30D
            </button>
            <button
              className={`btn btn-sm btn-outline ${dateRange === '90d' ? 'active' : ''}`}
              onClick={() => handleDateRangeChange('90d')}
            >
              90D
            </button>
            <button
              className="btn btn-sm btn-outline"
              onClick={() => setShowDatePicker(true)}
            >
              Custom
            </button>
          </div>
        </div>

        <div className="header-right">
          <div className="dashboard-actions">
            <button
              className="btn btn-sm btn-icon"
              onClick={() => setShowExportMenu(true)}
              title="Export"
            >
              ⬇️
            </button>
            <button className="btn btn-sm btn-outline">Refresh</button>
          </div>
        </div>
      </div>

      {/* Date Picker Popup */}
      {showDatePicker && (
        <div className="date-picker-overlay" onClick={() => setShowDatePicker(false)}>
          <div className="date-picker-content" onClick={(e) => e.stopPropagation()}>
            <h3>Select Date Range</h3>
            <div className="date-picker-options">
              <button
                className={`date-picker-option ${dateRange === '7d' ? 'active' : ''}`}
                onClick={() => handleDateRangeChange('7d')}
              >
                Last 7 Days
              </button>
              <button
                className={`date-picker-option ${dateRange === '30d' ? 'active' : ''}`}
                onClick={() => handleDateRangeChange('30d')}
              >
                Last 30 Days
              </button>
              <button
                className={`date-picker-option ${dateRange === '90d' ? 'active' : ''}`}
                onClick={() => handleDateRangeChange('90d')}
              >
                Last 90 Days
              </button>
              <button
                className="date-picker-option"
                onClick={() => {
                  // In a real app, this would open a calendar picker
                  // For now, we'll just close it
                  setShowDatePicker(false);
                }}
              >
                Custom Range
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export Menu Popup */}
      {showExportMenu && (
        <div className="export-menu-overlay" onClick={() => setShowExportMenu(false)}>
          <div className="export-menu-content" onClick={(e) => e.stopPropagation()}>
            <h3>Export Data</h3>
            <div className="export-options">
              <button
                className="btn btn-block btn-outline mb-2"
                onClick={() => {
                  exportDataAsCSV(revenueChartData, 'revenue-data.csv');
                  setShowExportMenu(false);
                }}
              >
                Export Revenue Data (CSV)
              </button>
              <button
                className="btn btn-block btn-outline mb-2"
                onClick={() => {
                  exportDataAsCSV(userGrowthData, 'user-growth-data.csv');
                  setShowExportMenu(false);
                }}
              >
                Export User Growth Data (CSV)
              </button>
              <button
                className="btn btn-block btn-outline mb-2"
                onClick={() => {
                  exportDataAsCSV(conversionRateData, 'conversion-rate-data.csv');
                  setShowExportMenu(false);
                }}
              >
                Export Conversion Rate Data (CSV)
              </button>
              <button
                className="btn btn-block btn-outline"
                onClick={() => {
                  // In a real app, this would export the chart as an image
                  alert('Chart export functionality would be implemented here');
                  setShowExportMenu(false);
                }}
              >
                Export Chart as Image
              </button>
            </div>
          </div>
        </div>
      )}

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
            <div className="chart-header">
              <h3>Revenue Trend</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={revenueChartData}
              type="line"
              dataKey="value"
              nameKey="name"
              color="var(--color-success)"
              label="Revenue ($)"
              unit="$"
              height={250}
              showLegend={false}
            />
          </div>

          <div className="chart-card">
            <div className="chart-header">
              <h3>User Growth</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={userGrowthData}
              type="line"
              dataKey="value"
              nameKey="name"
              color="var(--color-primary)"
              label="Users"
              unit=""
              height={250}
              showLegend={false}
            />
          </div>

          <div className="chart-card">
            <div className="chart-header">
              <h3>Conversion Rate</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={conversionRateData}
              type="area"
              dataKey="value"
              nameKey="name"
              color="var(--color-warning)"
              label="Conversion Rate"
              unit="%"
              height={250}
              showLegend={false}
            />
          </div>

          <div className="chart-card">
            <div className="chart-header">
              <h3>Support Tickets</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={supportTicketsData}
              type="bar"
              dataKey="value"
              nameKey="name"
              color="var(--color-error)"
              label="Support Tickets"
              unit=""
              height={250}
              showLegend={false}
            />
          </div>
        </div>
      </div>

      {/* Advanced multi-series charts section */}
      <div className="dashboard-charts">
        <h2>Advanced Analytics</h2>
        <div className="charts-grid">
          <div className="chart-card">
            <div className="chart-header">
              <h3>Multi-Series Revenue</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={multiSeriesData}
              type="line"
              dataKey="revenue"
              nameKey="name"
              color="var(--color-success)"
              label="Revenue Trend"
              unit="$"
              height={250}
              showLegend={true}
            />
          </div>

          <div className="chart-card">
            <div className="chart-header">
              <h3>User Growth Bar Chart</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={multiSeriesData}
              type="bar"
              dataKey="users"
              nameKey="name"
              color="var(--color-primary)"
              label="User Growth"
              unit=""
              height={250}
              showLegend={true}
            />
          </div>

          <div className="chart-card">
            <div className="chart-header">
              <h3>Revenue Distribution</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={[
                { name: "Q1", value: 30 },
                { name: "Q2", value: 50 },
                { name: "Q3", value: 70 },
                { name: "Q4", value: 90 }
              ]}
              type="pie"
              dataKey="value"
              nameKey="name"
              color="var(--color-info)"
              label="Revenue Distribution"
              unit=""
              height={250}
              showLegend={true}
            />
          </div>

          <div className="chart-card">
            <div className="chart-header">
              <h3>Product Performance</h3>
              <button
                className="btn-icon-chart-settings"
                onClick={() => {
                  // In a real app, this would open chart settings
                  alert('Chart settings would be opened here');
                }}
              >
                ⋮
              </button>
            </div>
            <AdvancedChart
              data={[
                { name: "Speed", value: 85 },
                { name: "Reliability", value: 92 },
                { name: "Features", value: 78 },
                { name: "Support", value: 88 },
                { name: "UX", value: 95 }
              ]}
              type="radar"
              dataKey="value"
              nameKey="name"
              color="var(--color-primary)"
              label="Product Performance"
              unit=""
              height={250}
              showLegend={true}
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