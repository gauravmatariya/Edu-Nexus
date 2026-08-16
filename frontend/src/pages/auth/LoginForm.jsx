import React, { useState } from "react";
import backendApi from "../../services/api";

/**
 * LoginForm — login via username + password (NOT email).
 * Overhauled with premium styles.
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
      const response = await backendApi.post("/login", {
        username: username.trim(),
        password,
      });
      const data = response.data;

      if (!data.success) {
        throw new Error(data.message || "Login failed.");
      }

      // Store minimal session identifiers only (JWT + userId + MongoDB _id)
      localStorage.setItem("auth_token",   data.token);
      localStorage.setItem("auth_userId",  data.userId);
      localStorage.setItem("auth_mongoId", data.mongoId || data._id || "");
      localStorage.setItem("auth_name",    data.user?.name  || "");
      localStorage.setItem("auth_username", data.user?.username || username.trim());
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
    <form className="premium-form" onSubmit={handleSubmit} noValidate>
      {error && <div className="premium-error shake">⚠️ {error}</div>}

      {/* Username */}
      <div className="premium-input-group">
        <label htmlFor="login-username">Username</label>
        <div className="premium-input-wrapper">
          <input
            id="login-username"
            className="premium-input"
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
      <div className="premium-input-group">
        <label htmlFor="login-password">Password</label>
        <div className="premium-input-wrapper">
          <input
            id="login-password"
            className="premium-input"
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
            className="premium-pw-toggle"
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
        className="premium-submit-btn"
        disabled={isLoading}
      >
        {isLoading ? "Signing in…" : "Sign In →"}
      </button>

      <div style={{ textAlign: "center", fontSize: "0.875rem", color: "var(--premium-text-muted)" }}>
        <p>
          Need an account?{" "}
          <button 
            type="button" 
            style={{ 
              background: "none", 
              border: "none", 
              color: "var(--premium-blue)", 
              cursor: "pointer", 
              fontWeight: 600 
            }} 
            onClick={onSwitchToSignup}
          >
            Register Here
          </button>
        </p>
      </div>
    </form>
  );
}

export default LoginForm;
