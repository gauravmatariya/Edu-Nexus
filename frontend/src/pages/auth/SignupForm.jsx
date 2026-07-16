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
      return setError("Please fill all required fields (Name, Username, Email, Password, Role).");
    }
    if (!instituteName) {
      return setError("Please specify an institute.");
    }

    setIsLoading(true);
    try {
      // Send ALL form data to backend — NO localStorage storage of user data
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

  return (
    <form className="login-form signup-form" onSubmit={handleSubmit} noValidate>
      {/* ── Error / Success banners ── */}
      {error      && <div className="login-error shake">⚠️ {error}</div>}
      {successMsg && <div className="login-success">✅ {successMsg}</div>}

      {/* ── Full Name (full-width) ── */}
      <div className="login-field full-width">
        <label>FULL NAME</label>
        <div className="login-input-wrap">
          <input
            id="signup-name"
            type="text"
            name="name"
            placeholder="Your full name"
            value={formData.name}
            onChange={handleChange}
            disabled={isLoading}
            autoComplete="name"
            required
          />
        </div>
      </div>

      {/* ── Username | Email (side-by-side) ── */}
      <div className="signup-row">
        <div className="login-field">
          <label>USERNAME</label>
          <div className="login-input-wrap">
            <input
              id="signup-username"
              type="text"
              name="username"
              placeholder="e.g. john_doe"
              value={formData.username}
              onChange={handleChange}
              disabled={isLoading}
              autoComplete="username"
              required
            />
          </div>
        </div>

        <div className="login-field">
          <label>EMAIL ID</label>
          <div className="login-input-wrap">
            <input
              id="signup-email"
              type="email"
              name="email"
              placeholder="you@example.com"
              value={formData.email}
              onChange={handleChange}
              disabled={isLoading}
              autoComplete="email"
              required
            />
          </div>
        </div>
      </div>

      {/* ── Mobile Number | Date of Birth (side-by-side) ── */}
      <div className="signup-row">
        <div className="login-field">
          <label>MOBILE NUMBER</label>
          <div className="login-input-wrap">
            <input
              id="signup-mobile"
              type="tel"
              name="mobile"
              placeholder="10-digit number"
              value={formData.mobile}
              onChange={handleChange}
              disabled={isLoading}
              maxLength={10}
            />
          </div>
        </div>

        <div className="login-field">
          <label>DATE OF BIRTH</label>
          <div className="login-input-wrap">
            <input
              id="signup-dob"
              type="date"
              name="dob"
              value={formData.dob}
              onChange={handleChange}
              disabled={isLoading}
            />
          </div>
        </div>
      </div>

      {/* ── Enrollment No (half-width) ── */}
      <div className="signup-row">
        <div className="login-field">
          <label>ENROLLMENT NO.</label>
          <div className="login-input-wrap">
            <input
              id="signup-enrollment"
              type="text"
              name="enrollment_no"
              placeholder="Unique enrollment number"
              value={formData.enrollment_no}
              onChange={handleChange}
              disabled={isLoading}
            />
          </div>
        </div>

        <div className="login-field">
          <label>INSTITUTE NAME *</label>
          <div className="login-input-wrap">
            <select
              id="signup-institute"
              name="instituteName"
              value={formData.instituteName}
              onChange={handleChange}
              disabled={isLoading}
              style={{ width: "100%", padding: "10px", borderRadius: "var(--radius-md)", border: "1px solid var(--surface-border)", background: "var(--bg-secondary)", color: "var(--text-primary)" }}
            >
              <option value="">Select Institute</option>
              <option value="UVPCE">UVPCE</option>
              <option value="BSPP">BSPP</option>
              <option value="VMPatel">VMPatel</option>
            </select>
          </div>
        </div>
      </div>

      {/* ── Password (full-width with eye toggle) ── */}
      <div className="login-field full-width">
        <label>PASSWORD</label>
        <div className="login-input-wrap password-wrap">
          <input
            id="signup-password"
            type={showPassword ? "text" : "password"}
            name="password"
            placeholder="Enter a password"
            value={formData.password}
            onChange={handleChange}
            disabled={isLoading}
            autoComplete="new-password"
            required
          />
          <button
            type="button"
            className="pw-toggle"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((v) => !v)}
            tabIndex={-1}
          >
            {showPassword ? "🙈" : "👁️"}
          </button>
        </div>
      </div>

      {/* ── Role selector (toggle buttons) ── */}
      <div className="login-field full-width">
        <label>SELECT YOUR ROLE</label>
        <div className="role-toggle-group" style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            id="role-student"
            className={`role-toggle-btn ${formData.role === "student" ? "active" : ""}`}
            onClick={() => handleRoleSelect("student")}
            disabled={isLoading}
          >
            🎓 Student
          </button>
          <button
            type="button"
            id="role-faculty"
            className={`role-toggle-btn ${formData.role === "faculty" ? "active" : ""}`}
            onClick={() => handleRoleSelect("faculty")}
            disabled={isLoading}
          >
            📚 Faculty
          </button>
        </div>
      </div>

      {/* ── Department (faculty only) ── */}
      {formData.role === "faculty" && (
        <div className="login-field full-width">
          <label>DEPARTMENT <span style={{ color: "var(--error)" }}>*</span></label>
          <div className="login-input-wrap">
            <select
              id="signup-department"
              name="department"
              value={formData.department}
              onChange={handleChange}
              disabled={isLoading}
              required
              style={{ width: "100%", padding: "10px", borderRadius: "var(--radius-md)", border: "1px solid var(--surface-border)", background: "var(--bg-secondary)", color: "var(--text-primary)" }}
            >
              <option value="">Select Department</option>
              <option value="CE">CE – Computer Engineering</option>
              <option value="IT">IT – Information Technology</option>
              <option value="Civil">Civil – Civil Engineering</option>
            </select>
          </div>
        </div>
      )}

      {/* ── Submit ── */}
      <button
        id="signup-submit"
        type="submit"
        className="login-btn"
        disabled={isLoading}
        style={{ marginTop: "1rem" }}
      >
        {isLoading ? "Creating Account…" : "Register →"}
      </button>

      <div className="login-hint" style={{ marginTop: "1rem" }}>
        <p>
          Already have an account?{" "}
          <button type="button" className="login-action-link" onClick={onSwitchToLogin}>
            Sign In
          </button>
        </p>
      </div>
    </form>
  );
}

export default SignupForm;
