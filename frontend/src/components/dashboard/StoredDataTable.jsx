import React, { useState } from "react";
import Modal from "../common/Modal";
import { updateActivity, deleteActivity } from "../../services/api";

/**
 * StoredDataTable — renders all stored activity records in a table.
 *
 * Props:
 *  flatSections  - [{ fileName, section, index, row }]
 *  onRefresh     - () => void  called after a successful edit or delete
 *  showToast     - (message, type?) => void
 */
function StoredDataTable({ flatSections, onRefresh, showToast }) {
  const [editingRow,  setEditingRow]  = useState(null); // { fileName, section, index, values }
  const [deletingRow, setDeletingRow] = useState(null); // { fileName, section, index }
  const [fadeOutRow,  setFadeOutRow]  = useState(null); // rowKey
  const [currentPage, setCurrentPage] = useState(1);
  const rowsPerPage = 50;

  // ---------------------------------------------------------------------------
  // Edit
  // ---------------------------------------------------------------------------
  const handleEditStart = (fileName, section, index, row) => {
    setEditingRow({ fileName, section, index, values: [...row] });
  };

  const handleEditSave = async () => {
    if (!editingRow) return;
    try {
      await updateActivity(
        editingRow.fileName,
        editingRow.section,
        editingRow.index,
        editingRow.values
      );
      showToast("Record updated");
      setEditingRow(null);
      onRefresh();
    } catch (err) {
      showToast("Update failed: " + (err.response?.data?.error || err.message), "error");
    }
  };

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------
  const requestDelete = (fileName, section, index) => {
    setDeletingRow({ fileName, section, index });
  };

  const confirmDelete = async () => {
    if (!deletingRow) return;
    const { fileName, section, index } = deletingRow;
    const rowKey = `${fileName}_${section}_${index}`;
    setDeletingRow(null);
    setFadeOutRow(rowKey);

    setTimeout(async () => {
      try {
        await deleteActivity(fileName, section, index);
        showToast("Record deleted successfully");
        onRefresh();
      } catch (err) {
        showToast("Delete failed: " + (err.response?.data?.error || err.message), "error");
      } finally {
        setFadeOutRow(null);
      }
    }, 250);
  };

  // ---------------------------------------------------------------------------
  // Helpers to extract readable columns from raw row arrays
  // ---------------------------------------------------------------------------
  const getDisplayValues = (section, row) => {
    const get = (i) => row[i] || "—";

    if (section.includes("Seed Money")) {
      return { faculty: get(2), dept: get(3), title: get(6) };
    }
    if (
      section.includes("E Content") ||
      section.includes("Sports") ||
      section.includes("Capacity") ||
      section.includes("Online Course") ||
      section.includes("Placement") ||
      section.includes("Professional Dev") ||
      section.includes("Faculty Dev")
    ) {
      return {
        faculty: get(1) || get(2),
        dept:    get(2) || get(3),
        title:   get(3) || get(4) || get(5),
      };
    }
    // Default
    let faculty = get(4);
    if (!faculty || faculty.trim() === "") faculty = get(1);
    return { faculty, dept: get(2), title: get(5) || get(6) || get(7) };
  };

  const truncate = (str, max) =>
    str && str.length > max ? str.slice(0, max) + "…" : str || "";

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  if (!flatSections || flatSections.length === 0) {
    return (
      <div className="empty-state">
        <p>No activity records stored yet.</p>
        <p>
          Click a module above to add records or use <strong>Import Excel</strong> to import data.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>File Name</th>
              <th>Section Name</th>
              <th>Faculty Name</th>
              <th>Department</th>
              <th>Activity Title</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {flatSections
              .slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage)
              .map(({ fileName, section, index, row }) => {
              const rowKey = `${fileName}_${section}_${index}`;
              const { faculty, dept, title } = getDisplayValues(section, row);

              return (
                <tr
                  key={rowKey}
                  className={`data-row ${fadeOutRow === rowKey ? "animate-fade-out" : ""}`}
                >
                  <td title={fileName}>{truncate(fileName, 20)}</td>
                  <td title={section}>{truncate(section, 25)}</td>
                  <td>{faculty}</td>
                  <td>{dept}</td>
                  <td title={title}>{truncate(title, 30)}</td>
                  <td className="action-cell">
                    <button
                      className="btn small-btn edit-btn"
                      onClick={() => handleEditStart(fileName, section, index, row)}
                    >
                      Edit
                    </button>
                    <button
                      className="btn small-btn delete-btn"
                      onClick={() => requestDelete(fileName, section, index)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      {flatSections.length > rowsPerPage && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1rem", padding: "0 10px" }}>
          <div>
            <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Showing {(currentPage - 1) * rowsPerPage + 1} to {Math.min(currentPage * rowsPerPage, flatSections.length)} of {flatSections.length}
            </span>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button 
              className="btn small-btn" 
              style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)" }}
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(p => p - 1)}
            >
              Previous
            </button>
            <button 
              className="btn small-btn" 
              style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)" }}
              disabled={currentPage * rowsPerPage >= flatSections.length}
              onClick={() => setCurrentPage(p => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingRow && (
        <Modal
          onClose={() => setEditingRow(null)}
          maxWidth="600px"
          style={{ maxHeight: "90vh", overflowY: "auto" }}
        >
          <h3>Edit Record</h3>
          <p style={{ marginBottom: "0.5rem", fontSize: "0.85rem", color: "var(--primary-color)" }}>
            File: <strong>{editingRow.fileName}</strong> | Section:{" "}
            <strong>{editingRow.section}</strong>
          </p>
          <div style={{ display: "grid", gap: "10px", marginTop: "1rem" }}>
            {(editingRow.values || []).map((val, ci) => (
              <div key={ci} className="input-field">
                <label>Column {ci + 1}</label>
                <input
                  className="modal-input"
                  value={val}
                  onChange={(e) => {
                    const newVals = [...editingRow.values];
                    newVals[ci] = e.target.value;
                    setEditingRow({ ...editingRow, values: newVals });
                  }}
                />
              </div>
            ))}
          </div>
          <div className="modal-actions" style={{ marginTop: "2rem" }}>
            <button className="btn small-btn cancel-btn" onClick={() => setEditingRow(null)}>
              Cancel
            </button>
            <button className="btn primary-btn small-btn" onClick={handleEditSave}>
              Save Changes
            </button>
          </div>
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
      {deletingRow && (
        <Modal onClose={() => setDeletingRow(null)}>
          <h3>Confirm Deletion</h3>
          <p>
            Are you sure you want to delete this record from{" "}
            <strong>{deletingRow.section}</strong>?
          </p>
          <div className="modal-actions" style={{ marginTop: "2rem" }}>
            <button className="btn small-btn cancel-btn" onClick={() => setDeletingRow(null)}>
              Cancel
            </button>
            <button
              className="btn primary-btn small-btn"
              style={{ background: "#ef4444" }}
              onClick={confirmDelete}
            >
              Delete
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export default StoredDataTable;
