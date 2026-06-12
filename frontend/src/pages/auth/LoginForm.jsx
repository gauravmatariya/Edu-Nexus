import React, { useState } from "react";

const API_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

/**
 * LoginForm — login via username + password (NOT email).
 */
function LoginForm({ onSuccess, onSwitchToSignup }) {
  const [username,     setUsername]     = useState("");
  const [password,     setPassword]     = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading,    setIsLoading]    = useState(false);
  const [error,        setError]        = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!username.trim() || !password) {
      return setError("Username and Password are required.");
    }

    setIsLoading(true);
    try {
      const response = await fetch(`${API_URL}/login`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ username: username.trim(), password }),
      });
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Login failed.");
      }

      // Store minimal session identifiers only (JWT + userId + MongoDB _id)
      localStorage.setItem("auth_token",   data.token);
      localStorage.setItem("auth_userId",  data.userId);
      localStorage.setItem("auth_mongoId", data.mongoId || data._id || "");  // real MongoDB _id for ObjectId references
      localStorage.setItem("auth_name",    data.user?.name  || "");
      localStorage.setItem("auth_email",   data.user?.email || "");
      localStorage.setItem("auth_role",    data.role || data.user?.role  || "student");
      localStorage.setItem("auth_instituteName", data.instituteName || data.user?.instituteName || "");

      window.dispatchEvent(new Event("auth_changed"));
      if (onSuccess) onSuccess({ ...data.user, role: data.role || data.user?.role, instituteName: data.instituteName || data.user?.instituteName });
    } catch (err) {
      setError(err.message || "Login failed. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form className="login-form" onSubmit={handleSubmit} noValidate>
      {error && <div className="login-error shake">⚠️ {error}</div>}

      {/* Username */}
      <div className="login-field full-width">
        <label>USERNAME</label>
        <div className="login-input-wrap">
          <input
            id="login-username"
            type="text"
            placeholder="e.g. john_doe"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={isLoading}
            autoComplete="username"
            required
          />
        </div>
      </div>

      {/* Password */}
      <div className="login-field full-width">
        <label>PASSWORD</label>
        <div className="login-input-wrap password-wrap">
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            autoComplete="current-password"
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

      <button
        id="login-submit"
        type="submit"
        className="login-btn"
        disabled={isLoading}
        style={{ marginTop: "1rem" }}
      >
        {isLoading ? "Signing in…" : "Sign In →"}
      </button>

      <div className="login-hint" style={{ marginTop: "1rem" }}>
        <p>
          Need an account?{" "}
          <button type="button" className="login-action-link" onClick={onSwitchToSignup}>
            Register Here
          </button>
        </p>
      </div>
    </form>
  );
}

export default LoginForm;
