import React, { useState, useEffect } from "react";
import axios from "axios";

const API = process.env.REACT_APP_API_URL || "http://localhost:5000";
const getHeaders = () => {
  const token = localStorage.getItem("auth_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

function UserPlusIcon() { return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>); }
function EditIcon() { return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>); }
function TrashIcon() { return (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>); }

function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [newUserData, setNewUserData] = useState({ fullName:"",username:"",email:"",mobile:"",password:"",role:"student" });
  const [editUserData, setEditUserData] = useState({ _id:"",fullName:"",email:"",mobile:"",role:"",dateOfBirth:"",enrollmentNumber:"" });
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState({ message:"",type:"success" });

  const currentRole = localStorage.getItem("auth_role");

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API}/api/users`, { headers: getHeaders() });
      setUsers(res.data || []);
      setError("");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to fetch users");
    } finally { setLoading(false); }
  };

  useEffect(() => { fetchUsers(); }, []);
  useEffect(() => {
    if (toast.message) { const t=setTimeout(()=>setToast({message:"",type:"success"}),3000); return ()=>clearTimeout(t); }
  }, [toast]);

  if (currentRole !== "super_admin") {
    return (
      <div className="dashboard-content-view animate-fade-in">
        <div className="access-denied-view">
          <div className="denied-icon">🚫</div>
          <h2>Restricted Access</h2>
          <p style={{color:"var(--text-secondary)"}}>This module is only accessible by the System Super Admin.</p>
        </div>
      </div>
    );
  }

  const showToast = (message,type="success") => setToast({message,type});

  const handleCreateUser = async (e) => {
    e.preventDefault(); setSubmitting(true);
    try {
      await axios.post(`${API}/api/users`, newUserData, { headers: getHeaders() });
      setShowCreateModal(false);
      setNewUserData({fullName:"",username:"",email:"",mobile:"",password:"",role:"student"});
      showToast("User successfully onboarded!");
      fetchUsers();
    } catch (err) { showToast(err.response?.data?.error||err.message,"error"); }
    finally { setSubmitting(false); }
  };

  const handleDeleteUser = async (id,username) => {
    if (!window.confirm(`Delete user '${username}'? This cannot be undone.`)) return;
    try {
      await axios.delete(`${API}/api/users/${id}`, { headers: getHeaders() });
      showToast("User account permanently removed");
      fetchUsers();
    } catch (err) { showToast(err.response?.data?.error||err.message,"error"); }
  };

  const handleRoleChange = async (id,newRole) => {
    try {
      await axios.patch(`${API}/api/users/${id}/role`, { role: newRole }, { headers: getHeaders() });
      showToast("Access permissions updated");
      fetchUsers();
    } catch (err) { showToast("Permission update failed: "+(err.response?.data?.error||err.message),"error"); }
  };

  const openEditModal = (user) => {
    setEditUserData({ _id:user._id, fullName:user.fullName||"", email:user.email||"", mobile:user.mobile||"", role:user.role, dateOfBirth:user.dateOfBirth||"", enrollmentNumber:user.enrollmentNumber||"" });
    setShowEditModal(true);
  };

  const handleEditUser = async (e) => {
    e.preventDefault(); setSubmitting(true);
    try {
      const { _id, ...updates } = editUserData;
      await axios.put(`${API}/api/users/${_id}`, updates, { headers: getHeaders() });
      setShowEditModal(false);
      showToast("User profile updated successfully");
      fetchUsers();
    } catch (err) { showToast(err.response?.data?.error||err.message,"error"); }
    finally { setSubmitting(false); }
  };

  const roleStats = {
    admin: users.filter(u=>u.role==="admin").length,
    faculty: users.filter(u=>u.role==="faculty").length,
    student: users.filter(u=>u.role==="student").length,
  };

  if (loading) return <div className="dashboard-loading"><span className="spinner"/><p>Securing User Data...</p></div>;

  return (
    <div className="dashboard-content-view animate-fade-in">
      <div className="dashboard-intro" style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'1rem'}}>
        <div>
          <h2>Staff & User Management</h2>
          <p>Maintain academic roles and system-wide security clearances.</p>
        </div>
        <button className="btn primary-btn small-btn" onClick={()=>setShowCreateModal(true)}>
          <UserPlusIcon /> Onboard New User
        </button>
      </div>

      <div className="stats-grid" style={{marginBottom:'1.5rem'}}>
        <div className="stat-card accent-indigo"><div className="stat-card-header"><span className="stat-label">System Admins</span></div><div className="stat-value">{roleStats.admin}</div></div>
        <div className="stat-card accent-cyan"><div className="stat-card-header"><span className="stat-label">Faculty Staff</span></div><div className="stat-value">{roleStats.faculty}</div></div>
        <div className="stat-card accent-blue"><div className="stat-card-header"><span className="stat-label">Active Students</span></div><div className="stat-value">{roleStats.student}</div></div>
      </div>

      <div className="table-container-glass">
        <div className="table-wrapper">
          <table className="data-table">
            <thead><tr><th>Identity</th><th>Access Level</th><th>Contact</th><th style={{textAlign:'right'}}>Operations</th></tr></thead>
            <tbody>
              {users.map(u=>(
                <tr key={u._id} className="data-row">
                  <td>
                    <div style={{display:'flex',flexDirection:'column'}}>
                      <span style={{fontWeight:700}}>{u.fullName||"Unnamed User"}</span>
                      <span style={{fontSize:'0.75rem',color:'var(--text-muted)'}}>@{u.username}</span>
                    </div>
                  </td>
                  <td>
                    {u.role!=="super_admin" ? (
                      <select value={u.role} onChange={e=>handleRoleChange(u._id,e.target.value)} className="role-select-premium">
                        <option value="admin">Administrator</option>
                        <option value="faculty">Faculty Member</option>
                        <option value="student">Student</option>
                      </select>
                    ) : (<span className="role-badge super_admin">🛡️ Super Admin</span>)}
                  </td>
                  <td>
                    <div style={{display:'flex',flexDirection:'column'}}>
                      <span style={{fontSize:'0.82rem'}}>{u.email||"—"}</span>
                      <span style={{fontSize:'0.72rem',color:'var(--text-muted)'}}>{u.mobile||"—"}</span>
                    </div>
                  </td>
                  <td style={{textAlign:'right'}}>
                    {u.role!=="super_admin" && (
                      <div className="action-cell" style={{justifyContent:'flex-end'}}>
                        <button className="btn icon-btn" title="Edit Profile" onClick={()=>openEditModal(u)}><EditIcon/></button>
                        <button className="btn icon-btn" title="Remove User" style={{color:'var(--error)'}} onClick={()=>handleDeleteUser(u._id,u.username)}><TrashIcon/></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create User Modal */}
      {showCreateModal && (
        <div className="modal-overlay animate-fade-in" onClick={()=>setShowCreateModal(false)}>
          <div className="modal-box glass-form" onClick={e=>e.stopPropagation()} style={{maxWidth:520}}>
            <h3>✨ Onboard New Member</h3>
            <form onSubmit={handleCreateUser} className="input-grid" style={{marginTop:'1rem'}}>
              <div className="input-field" style={{gridColumn:'1/-1'}}><label>Full Name</label><input required placeholder="e.g. John Doe" value={newUserData.fullName} onChange={e=>setNewUserData({...newUserData,fullName:e.target.value})}/></div>
              <div className="input-field"><label>Username</label><input required placeholder="john123" value={newUserData.username} onChange={e=>setNewUserData({...newUserData,username:e.target.value})}/></div>
              <div className="input-field"><label>Email</label><input type="email" required placeholder="john@example.com" value={newUserData.email} onChange={e=>setNewUserData({...newUserData,email:e.target.value})}/></div>
              <div className="input-field"><label>Password</label><input type="password" required placeholder="••••••••" value={newUserData.password} onChange={e=>setNewUserData({...newUserData,password:e.target.value})}/></div>
              <div className="input-field"><label>Mobile</label><input required placeholder="9876543210" value={newUserData.mobile} onChange={e=>setNewUserData({...newUserData,mobile:e.target.value})}/></div>
              <div className="input-field" style={{gridColumn:'1/-1'}}><label>Role</label>
                <select required value={newUserData.role} onChange={e=>setNewUserData({...newUserData,role:e.target.value})}>
                  <option value="admin">Administrator</option><option value="faculty">Faculty Member</option><option value="student">Student</option>
                </select>
              </div>
              <div className="modal-actions" style={{gridColumn:'1/-1'}}>
                <button type="button" className="btn icon-btn" onClick={()=>setShowCreateModal(false)}>Cancel</button>
                <button type="submit" className="btn primary-btn small-btn" disabled={submitting}>{submitting?"Processing...":"Create User"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {showEditModal && (
        <div className="modal-overlay animate-fade-in" onClick={()=>setShowEditModal(false)}>
          <div className="modal-box glass-form" onClick={e=>e.stopPropagation()} style={{maxWidth:520}}>
            <h3>🛠️ Edit Profile</h3>
            <form onSubmit={handleEditUser} className="input-grid" style={{marginTop:'1rem'}}>
              <div className="input-field" style={{gridColumn:'1/-1'}}><label>Full Name</label><input required value={editUserData.fullName} onChange={e=>setEditUserData({...editUserData,fullName:e.target.value})}/></div>
              <div className="input-field"><label>Email</label><input type="email" value={editUserData.email} onChange={e=>setEditUserData({...editUserData,email:e.target.value})}/></div>
              <div className="input-field"><label>Mobile</label><input value={editUserData.mobile} onChange={e=>setEditUserData({...editUserData,mobile:e.target.value})}/></div>
              <div className="input-field"><label>Date of Birth</label><input type="date" value={editUserData.dateOfBirth} onChange={e=>setEditUserData({...editUserData,dateOfBirth:e.target.value})}/></div>
              <div className="input-field"><label>Enrollment ID</label><input value={editUserData.enrollmentNumber} onChange={e=>setEditUserData({...editUserData,enrollmentNumber:e.target.value})}/></div>
              <div className="input-field" style={{gridColumn:'1/-1'}}><label>Role</label>
                <select required value={editUserData.role} onChange={e=>setEditUserData({...editUserData,role:e.target.value})}>
                  <option value="admin">Administrator</option><option value="faculty">Faculty Member</option><option value="student">Student</option>
                </select>
              </div>
              <div className="modal-actions" style={{gridColumn:'1/-1'}}>
                <button type="button" className="btn icon-btn" onClick={()=>setShowEditModal(false)}>Cancel</button>
                <button type="submit" className="btn primary-btn small-btn" disabled={submitting}>{submitting?"Saving...":"Save Changes"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast.message && (
        <div className={`toast-container visible ${toast.type}`}>
          <div className="toast-content">{toast.type==="error"?"⚠️":"✅"} {toast.message}</div>
        </div>
      )}
    </div>
  );
}

export default AdminUsers;
