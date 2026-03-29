import React from "react";

// This component is a placeholder that renders the Excel Manager
// The actual Excel Manager logic is passed as a prop from App.js
function FacultyData({ renderExcelManager }) {
  return (
    <div className="role-dashboard animate-fade-in">
      {renderExcelManager ? renderExcelManager() : (
        <div className="dashboard-loading">Loading data manager...</div>
      )}
    </div>
  );
}

export default FacultyData;
