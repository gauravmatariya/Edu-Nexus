import React, { useState, useEffect } from "react";
import axios from "axios";

const API_BASE_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

function StudentRecords() {
  const [storedData, setStoredData] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/activities`);
        setStoredData(res.data || {});
      } catch (err) {
        console.error("Failed to fetch records:", err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return <div className="dashboard-loading"><span className="spinner" /> Loading records...</div>;
  }

  const fileNames = Object.keys(storedData);
  const allRows = [];
  fileNames.forEach(fn => {
    const sections = storedData[fn] || {};
    Object.entries(sections).forEach(([section, rows]) => {
      (rows || []).forEach((row, idx) => {
        allRows.push({ fileName: fn, section, index: idx, row });
      });
    });
  });

  return (
    <div className="role-dashboard animate-fade-in">
      <div className="dashboard-header-section">
        <h2>📚 My Records</h2>
        <p className="dashboard-subtitle">{allRows.length} total records</p>
      </div>

      {allRows.length === 0 ? (
        <div className="empty-state glass-form" style={{ padding: "3rem", textAlign: "center" }}>
          <div style={{ fontSize: "3rem", marginBottom: "1rem" }}>📭</div>
          <h3>No Records Yet</h3>
          <p>You don't have any activity records submitted yet.</p>
        </div>
      ) : (
        <div className="glass-form" style={{ padding: "1.5rem" }}>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Section</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {allRows.map((item, i) => (
                  <tr key={`${item.fileName}_${item.section}_${item.index}`}>
                    <td>{i + 1}</td>
                    <td>{item.section.length > 35 ? item.section.slice(0, 35) + "..." : item.section}</td>
                    <td>
                      {item.row.slice(0, 4).filter(Boolean).join(" | ") || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default StudentRecords;
