import React, { useState } from "react";
import backendApi from "../../services/api";

function SignupForm({ onSuccess, onSwitchToLogin }) {
  const [formData, setFormData] = useState({
    name: "",
    username: "",
    email: "",
    mobile: "",
    dob: "",
    enrollment_no: "",
    password: "",
    role: "student",
    instituteName: "",
    department: ""
  });

  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading]       = useState(false);
  const [error, setError]               = useState("");
  const [successMsg, setSuccessMsg]     = useState("");

  const handleChange = (e) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleRoleSelect = (role) => {
    setFormData((prev) => ({ ...prev, role }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    const { name, username, email, password, role, instituteName } = formData;
    if (!name || !username || !email || !password || !role) {
      return setError("Please fill all required fields.");
    }
    if (!instituteName) {
      return setError("Please specify an institute.");
    }

    setIsLoading(true);
    try {
      const res = await backendApi.post("/signup", formData, { timeout: 8000 });

      if (res.data.success) {
        setSuccessMsg("Account created! Redirecting to login…");
        setFormData({
          name: "", username: "", email: "", mobile: "",
          dob: "", enrollment_no: "", password: "", role: "student", instituteName: "", department: ""
        });
        setTimeout(() => {
          if (onSwitchToLogin) onSwitchToLogin();
        }, 1500);
      } else {
        throw new Error(res.data.message || "Signup failed.");
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || "An error occurred.");
    } finally {
      setIsLoading(false);
    }
  };

  const inputStyle = {
    background: "transparent", border: "none", color: "#fff", padding: "1rem 1.25rem", width: "100%", outline: "none", boxSizing: "border-box"
  };

  return (
    <form className="premium-form" onSubmit={handleSubmit} noValidate>
      {error      && <div className="premium-error shake">⚠️ {error}</div>}
      {successMsg && <div className="premium-error" style={{background: "rgba(16, 185, 129, 0.1)", borderColor: "rgba(16, 185, 129, 0.3)", color: "#6ee7b7"}}>✅ {successMsg}</div>}

      <div style={{ display: "flex", gap: "1rem" }}>
        {/* Full Name */}
        <div className="premium-input-group" style={{ flex: 1 }}>
          <label htmlFor="signup-name">Full Name</label>
          <div className="premium-input-wrapper">
            <input
              id="signup-name"
              type="text"
              name="name"
              className="premium-input"
              placeholder="Your full name"
              value={formData.name}
              onChange={handleChange}
              disabled={isLoading}
              autoComplete="name"
              required
            />
          </div>
        </div>
        
        {/* Username */}
        <div className="premium-input-group" style={{ flex: 1 }}>
          <label htmlFor="signup-username">Username</label>
          <div className="premium-input-wrapper">
            <input
              id="signup-username"
              type="text"
              name="username"
              className="premium-input"
              placeholder="e.g. john_doe"
              value={formData.username}
              onChange={handleChange}
              disabled={isLoading}
              autoComplete="username"
              required
            />
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: "1rem" }}>
        {/* Email */}
        <div className="premium-input-group" style={{ flex: 1 }}>
          <label htmlFor="signup-email">Email</label>
          <div className="premium-input-wrapper">
            <input
              id="signup-email"
              type="email"
              name="email"
              className="premium-input"
              placeholder="you@example.com"
              value={formData.email}
              onChange={handleChange}
              disabled={isLoading}
              autoComplete="email"
              required
            />
          </div>
        </div>
        {/* Password */}
        <div className="premium-input-group" style={{ flex: 1 }}>
          <label htmlFor="signup-password">Password</label>
          <div className="premium-input-wrapper">
            <input
              id="signup-password"
              type={showPassword ? "text" : "password"}
              name="password"
              className="premium-input"
              placeholder="Password"
              value={formData.password}
              onChange={handleChange}
              disabled={isLoading}
              autoComplete="new-password"
              required
            />
            <button
              type="button"
              className="premium-pw-toggle"
              onClick={() => setShowPassword((v) => !v)}
              tabIndex={-1}
            >
              {showPassword ? "🙈" : "👁️"}
            </button>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: "1rem" }}>
        {/* Institute */}
        <div className="premium-input-group" style={{ flex: 1 }}>
          <label htmlFor="signup-institute">Institute *</label>
          <div className="premium-input-wrapper">
            <select
              id="signup-institute"
              name="instituteName"
              value={formData.instituteName}
              onChange={handleChange}
              disabled={isLoading}
              style={{ ...inputStyle, appearance: "none" }}
            >
              <option value="" style={{color: "#000"}}>Select Institute</option>
              <option value="UVPCE" style={{color: "#000"}}>UVPCE</option>
              <option value="BSPP" style={{color: "#000"}}>BSPP</option>
              <option value="VMPatel" style={{color: "#000"}}>VMPatel</option>
            </select>
          </div>
        </div>

        {/* Role Selector (simplified as a select for space, or buttons) */}
        <div className="premium-input-group" style={{ flex: 1 }}>
          <label>Role</label>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              type="button"
              onClick={() => handleRoleSelect("student")}
              style={{ 
                flex: 1, 
                padding: "0.75rem", 
                background: formData.role === "student" ? "var(--premium-accent-glow)" : "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.1)",
                color: "#fff",
                borderRadius: "8px",
                cursor: "pointer",
                transition: "all 0.3s"
              }}
            >
              Student
            </button>
            <button
              type="button"
              onClick={() => handleRoleSelect("faculty")}
              style={{ 
                flex: 1, 
                padding: "0.75rem", 
                background: formData.role === "faculty" ? "var(--premium-accent-glow)" : "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.1)",
                color: "#fff",
                borderRadius: "8px",
                cursor: "pointer",
                transition: "all 0.3s"
              }}
            >
              Faculty
            </button>
          </div>
        </div>
      </div>

      {/* Department (faculty only) */}
      {formData.role === "faculty" && (
        <div className="premium-input-group">
          <label htmlFor="signup-department">Department *</label>
          <div className="premium-input-wrapper">
            <select
              id="signup-department"
              name="department"
              value={formData.department}
              onChange={handleChange}
              disabled={isLoading}
              required
              style={{ ...inputStyle, appearance: "none" }}
            >
              <option value="" style={{color: "#000"}}>Select Department</option>
              <option value="CE" style={{color: "#000"}}>CE – Computer Engineering</option>
              <option value="IT" style={{color: "#000"}}>IT – Information Technology</option>
              <option value="Civil" style={{color: "#000"}}>Civil – Civil Engineering</option>
            </select>
          </div>
        </div>
      )}

      {/* Submit */}
      <button
        id="signup-submit"
        type="submit"
        className="premium-submit-btn"
        disabled={isLoading}
      >
        {isLoading ? "Creating Account…" : "Register →"}
      </button>

      <div style={{ textAlign: "center", fontSize: "0.875rem", color: "var(--premium-text-muted)" }}>
        <p>
          Already have an account?{" "}
          <button 
            type="button" 
            style={{ 
              background: "none", 
              border: "none", 
              color: "var(--premium-blue)", 
              cursor: "pointer", 
              fontWeight: 600 
            }} 
            onClick={onSwitchToLogin}
          >
            Sign In
          </button>
        </p>
      </div>
    </form>
  );
}

export default SignupForm;
