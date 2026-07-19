import React, { useState, useEffect, useCallback } from "react";
import Modal from "../common/Modal";
import { fetchUsers, fetchFaculty, fetchStudents, createUser, deleteUser, updateUserRole } from "../../services/api";
import useToast from "../../hooks/useToast";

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

  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState("");

  // Create user modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUserData,     setNewUserData]     = useState({
    fullName: "", username: "", email: "", mobile: "", password: "", role: "student", department: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const { showToast } = useToast();

  const loadUsers = useCallback(async () => {
    try {
      setLoading(true);
      const searchParams = new URLSearchParams(window.location.search);
      const queryRole = searchParams.get('role');
      const path = window.location.pathname;
      let payload;
      
      if (queryRole === "faculty" || path === "/faculty") {
        payload = await fetchFaculty();
      } else if (queryRole === "student" || path === "/students") {
        // Option to pass status="active" if needed
        payload = await fetchStudents();
      } else {
        payload = await fetchUsers(1, 200); // Fetch up to backend maximum (200)
      }
      
      let fetchedUsers = payload.data || payload; 
      
      // Strict frontend filtering (as required)
      if (queryRole === "faculty" || path === "/faculty") {
         fetchedUsers = fetchedUsers.filter(u => u.role === "faculty");
      } else if (queryRole === "student" || path === "/students") {
         fetchedUsers = fetchedUsers.filter(u => u.role === "student");
      }
      
      setUsers(fetchedUsers);

      setError("");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to fetch users");
      showToast(err.response?.data?.error || "Failed to fetch users", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createUser(newUserData);
      setShowCreateModal(false);
      setNewUserData({
        fullName: "", username: "", email: "", mobile: "", password: "", role: "student", department: "",
      });
      loadUsers();
    } catch (err) {
      showToast(err.response?.data?.error || "Failed to create user", "error");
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
      showToast(err.response?.data?.error || "Failed to delete user", "error");
    }
  };

  const handleRoleChange = async (id, newRole) => {
    if (!window.confirm(`Change role to ${newRole}?`)) return;
    try {
      await updateUserRole(id, newRole);
      loadUsers();
    } catch (err) {
      showToast(err.response?.data?.error || "Failed to update role", "error");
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
      <div className="um-container">
        <div className="um-header">
          <div className="skeleton-box" style={{ width: 160, height: 32 }} />
          <div className="skeleton-box" style={{ width: 160, height: 40, borderRadius: 50 }} />
        </div>
        <div className="um-table-wrapper">
          <table className="um-table">
            <thead>
              <tr>
                <th><div className="skeleton-box" style={{ width: 80, height: 20 }} /></th>
                <th><div className="skeleton-box" style={{ width: 80, height: 20 }} /></th>
                <th><div className="skeleton-box" style={{ width: 120, height: 20 }} /></th>
                <th style={{ textAlign: "right" }}><div className="skeleton-box" style={{ width: 60, height: 20, display: "inline-block" }} /></th>
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3, 4, 5].map((i) => (
                <tr key={i} className="um-row">
                  <td>
                    <div className="um-user-info">
                      <div className="skeleton-box" style={{ width: 120, height: 22, marginBottom: 4 }} />
                      <div className="skeleton-box" style={{ width: 80, height: 16 }} />
                    </div>
                  </td>
                  <td><div className="skeleton-box" style={{ width: 80, height: 26, borderRadius: 20 }} /></td>
                  <td><div className="skeleton-box" style={{ width: '90%', height: 20 }} /></td>
                  <td>
                    <div className="um-actions">
                      <div className="skeleton-box" style={{ width: 32, height: 32, borderRadius: "50%" }} />
                    </div>
                  </td>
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

  const searchParams = new URLSearchParams(window.location.search);
  const queryRole = searchParams.get('role');
  const path = window.location.pathname;
  let pageTitle = "System Users";
  let countLabel = "Total Users";
  if (queryRole === "faculty" || path === "/faculty") {
     pageTitle = "Faculty Members";
     countLabel = "Faculty Count";
  } else if (queryRole === "student" || path === "/students") {
     pageTitle = "Active Students";
     countLabel = "Students Count";
  }

  return (
    <div className="um-container">
      {/* Header */}
      <div className="um-header">
        <h3 className="um-title">
          {pageTitle}
          <span style={{ fontSize: "0.6em", fontWeight: "normal", color: "var(--text-muted)", marginLeft: "12px", background: "var(--surface)", padding: "4px 10px", borderRadius: "12px", border: "1px solid var(--border)" }}>
            {countLabel}: {users.length}
          </span>
        </h3>
        <button
          className="um-create-btn"
          onClick={() => setShowCreateModal(true)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          Create New User
        </button>
      </div>

      {/* Users Table */}
      <div className="um-table-wrapper">
        <table className="um-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              {(queryRole === "faculty" || path === "/faculty") && <th>Department</th>}
              <th>Email</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u._id} className="um-row">
                <td>
                  <div className="um-user-info">
                    <span className="um-name">{u.name || u.fullName || "—"}</span>
                    <span className="um-username">@{u.username}</span>
                  </div>
                </td>
                <td>
                  {currentUser.role === "super_admin" && u.role !== "super_admin" ? (
                    <div className="um-role-edit-wrapper">
                      <select
                        className="um-role-select"
                        value={u.role}
                        onChange={(e) => handleRoleChange(u._id, e.target.value)}
                      >
                        <option value="admin">Admin</option>
                        <option value="faculty">Faculty</option>
                        <option value="student">Student</option>
                      </select>
                      <svg className="um-role-select-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                    </div>
                  ) : (
                    <span className={`um-role-badge um-role-${u.role}`}>{u.role.replace('_', ' ')}</span>
                  )}
                </td>
                <td className="um-email">{u.email}</td>
                  {(queryRole === "faculty" || path === "/faculty") && (
                    <td>
                      <span style={{ fontSize: "0.82rem", color: u.department ? "var(--text-primary)" : "var(--text-muted)", background: u.department ? "rgba(99,102,241,0.1)" : "transparent", padding: u.department ? "2px 8px" : "0", borderRadius: "12px", border: u.department ? "1px solid rgba(99,102,241,0.25)" : "none" }}>
                        {u.department || "—"}
                      </span>
                    </td>
                  )}
                <td>
                  <div className="um-actions">
                    {u.role !== "super_admin" && (
                      <button
                        className="um-icon-btn delete"
                        onClick={() => handleDeleteUser(u._id, u.username)}
                        title="Delete User"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
                      </button>
                    )}
                  </div>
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

            {/* Department — required for faculty */}
            {newUserData.role === "faculty" && (
              <div className="input-field" style={{ gridColumn: "1 / -1" }}>
                <label>Department <span style={{ color: "var(--error)" }}>*</span></label>
                <select
                  required
                  className="modal-input"
                  value={newUserData.department}
                  onChange={(e) => setField("department", e.target.value)}
                >
                  <option value="">Select Department</option>
                  <option value="CE">CE – Computer Engineering</option>
                  <option value="IT">IT – Information Technology</option>
                  <option value="Civil">Civil – Civil Engineering</option>
                </select>
              </div>
            )}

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
