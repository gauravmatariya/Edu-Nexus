import React, { useState, useEffect } from "react";
import Modal from "../common/Modal";
import { fetchUsers, createUser, deleteUser, updateUserRole } from "../../lib/api";

/**
 * UserManagement — RBAC administration panel.
 *
 * Visible only to Admin and Super Admin roles.
 *
 * Props:
 *  currentUser - { role, username } of the logged-in admin
 */
function UserManagement({ currentUser }) {
  const [users,    setUsers]    = useState([]);
  const [pageTotal, setPageTotal] = useState(0);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState("");

  // Create user modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUserData,     setNewUserData]     = useState({
    fullName: "", username: "", email: "", mobile: "", password: "", role: "student",
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    loadUsers();
  }, []);

  const loadUsers = async () => {
    try {
      setLoading(true);
      const payload = await fetchUsers(1, 50); // Using limit 50 for now
      setUsers(payload.data || payload); // Handle both formats in case backend hasn't restarted
      setPageTotal(payload.total || payload.length || 0);
      setError("");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to fetch users");
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createUser(newUserData);
      setShowCreateModal(false);
      setNewUserData({
        fullName: "", username: "", email: "", mobile: "", password: "", role: "student",
      });
      loadUsers();
    } catch (err) {
      alert("Error: " + (err.response?.data?.error || err.message));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async (id, username) => {
    if (!window.confirm(`Are you sure you want to delete user '${username}'?`)) return;
    try {
      await deleteUser(id);
      loadUsers();
    } catch (err) {
      alert("Error: " + (err.response?.data?.error || err.message));
    }
  };

  const handleRoleChange = async (id, newRole) => {
    if (!window.confirm(`Change role to ${newRole}?`)) return;
    try {
      await updateUserRole(id, newRole);
      loadUsers();
    } catch (err) {
      alert("Role update failed: " + (err.response?.data?.error || err.message));
    }
  };

  // Update a single field in the new-user form
  const setField = (field, value) =>
    setNewUserData((prev) => ({ ...prev, [field]: value }));

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  if (loading) {
    return (
      <div className="glass-form module-form" style={{ padding: "2rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "1.5rem" }}>
          <div className="skeleton-box" style={{ width: 140, height: 32 }} />
          <div className="skeleton-box" style={{ width: 150, height: 36, borderRadius: 8 }} />
        </div>
        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th><div className="skeleton-box" style={{ width: 80, height: 20 }} /></th>
                <th><div className="skeleton-box" style={{ width: 80, height: 20 }} /></th>
                <th><div className="skeleton-box" style={{ width: 80, height: 20 }} /></th>
                <th><div className="skeleton-box" style={{ width: 120, height: 20 }} /></th>
                <th><div className="skeleton-box" style={{ width: 60, height: 20 }} /></th>
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3, 4, 5].map((i) => (
                <tr key={i}>
                  <td><div className="skeleton-box" style={{ width: '80%', height: 20 }} /></td>
                  <td><div className="skeleton-box" style={{ width: '70%', height: 20 }} /></td>
                  <td><div className="skeleton-box" style={{ width: 80, height: 24, borderRadius: 50 }} /></td>
                  <td><div className="skeleton-box" style={{ width: '90%', height: 20 }} /></td>
                  <td><div className="skeleton-box" style={{ width: 60, height: 28 }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (error) {
    return <div className="login-error shake">⚠️ {error}</div>;
  }

  return (
    <div className="glass-form module-form" style={{ padding: "2rem" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
        <h3 style={{ margin: 0, color: "var(--primary-color)" }}>System Users</h3>
        <button
          className="btn primary-btn small-btn"
          onClick={() => setShowCreateModal(true)}
        >
          + Create New User
        </button>
      </div>

      {/* Users Table */}
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Role</th>
              <th>Email</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u._id}>
                <td>{u.fullName || "—"}</td>
                <td>{u.username}</td>
                <td>
                  {currentUser.role === "super_admin" && u.role !== "super_admin" ? (
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u._id, e.target.value)}
                      style={{ padding: "0.2rem", borderRadius: "4px" }}
                    >
                      <option value="admin">Admin</option>
                      <option value="faculty">Faculty</option>
                      <option value="student">Student</option>
                    </select>
                  ) : (
                    <span className={`role-badge ${u.role}`}>{u.role}</span>
                  )}
                </td>
                <td>{u.email}</td>
                <td className="action-cell">
                  {u.role !== "super_admin" && (
                    <button
                      className="btn small-btn delete-btn"
                      onClick={() => handleDeleteUser(u._id, u.username)}
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create User Modal */}
      {showCreateModal && (
        <Modal onClose={() => setShowCreateModal(false)} maxWidth="500px">
          <h3 style={{ marginBottom: "1.5rem" }}>Create New User</h3>
          <form onSubmit={handleCreateUser} className="input-grid" style={{ gap: "15px" }}>

            <div className="input-field" style={{ gridColumn: "1 / -1" }}>
              <label>Full Name</label>
              <input
                required
                className="modal-input"
                value={newUserData.fullName}
                onChange={(e) => setField("fullName", e.target.value)}
              />
            </div>

            <div className="input-field">
              <label>Username</label>
              <input
                required
                className="modal-input"
                value={newUserData.username}
                onChange={(e) => setField("username", e.target.value)}
              />
            </div>

            <div className="input-field">
              <label>Email</label>
              <input
                type="email"
                required
                className="modal-input"
                value={newUserData.email}
                onChange={(e) => setField("email", e.target.value)}
              />
            </div>

            <div className="input-field">
              <label>Password</label>
              <input
                type="password"
                required
                className="modal-input"
                value={newUserData.password}
                onChange={(e) => setField("password", e.target.value)}
              />
            </div>

            <div className="input-field">
              <label>Phone</label>
              <input
                required
                className="modal-input"
                value={newUserData.mobile}
                onChange={(e) => setField("mobile", e.target.value)}
              />
            </div>

            <div className="input-field" style={{ gridColumn: "1 / -1" }}>
              <label>Role</label>
              <select
                required
                className="modal-input"
                value={newUserData.role}
                onChange={(e) => setField("role", e.target.value)}
              >
                {currentUser.role === "super_admin" && (
                  <option value="admin">Admin</option>
                )}
                <option value="faculty">Faculty</option>
                <option value="student">Student</option>
              </select>
            </div>

            <div className="modal-actions" style={{ gridColumn: "1 / -1", marginTop: "1rem" }}>
              <button
                type="button"
                className="btn small-btn cancel-btn"
                onClick={() => setShowCreateModal(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn primary-btn small-btn"
                disabled={submitting}
              >
                {submitting ? "Creating…" : "Create User"}
              </button>
            </div>

          </form>
        </Modal>
      )}
    </div>
  );
}

export default UserManagement;
