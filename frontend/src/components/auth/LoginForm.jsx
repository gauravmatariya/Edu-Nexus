import React, { useState } from "react";
import useAuth from "../../hooks/useAuth";

/**
 * LoginForm — email + password login form (Supabase Auth).
 *
 * Props:
 *  onSuccess        - (user) => void
 *  onSwitchToSignup - () => void
 */
function LoginForm({ onSuccess, onSwitchToSignup }) {
  const { login } = useAuth();

  const [email,        setEmail]        = useState("");
  const [password,     setPassword]     = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading,    setIsLoading]    = useState(false);
  const [error,        setError]        = useState("");
  const [shakeKey,     setShakeKey]     = useState(0);

  const triggerShake = () => setShakeKey((k) => k + 1);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!email.trim() || !password.trim()) {
      setError("Please enter your email and password");
      triggerShake();
      return;
    }

    setIsLoading(true);
    try {
      let loginId = email.trim();
      // Allow logging in with ID by appending @admin.com if no '@' is present
      if (!loginId.includes('@')) {
        loginId = `${loginId}@admin.com`;
      }
      
      const data = await login(loginId, password);
      // onAuthStateChange in useAuth will update loggedInUser automatically.
      // We call onSuccess with the raw Supabase auth data; App.js reads from loggedInUser.
      onSuccess(data);
    } catch (err) {
      // Supabase throws an Error object (not an axios response)
      const msg = err?.message || "Login failed. Please check your credentials.";
      setError(msg);
      triggerShake();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form className="login-form" onSubmit={handleSubmit} noValidate>
      {error && (
        <div key={shakeKey} className="login-error shake">
          ⚠️ {error}
        </div>
      )}

      {/* Email */}
      <div className="login-field">
        <label htmlFor="l-email">Email Address</label>
        <div className="login-input-wrap">
          <input
            id="l-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoFocus
            disabled={isLoading}
          />
        </div>
      </div>

      {/* Password */}
      <div className="login-field">
        <label htmlFor="l-password">Password</label>
        <div className="login-input-wrap">
          <input
            id="l-password"
            type={showPassword ? "text" : "password"}
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            disabled={isLoading}
          />
          <button
            type="button"
            className="login-eye-btn"
            tabIndex={-1}
            onClick={() => setShowPassword((v) => !v)}
            title={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? "🙈" : "👁️"}
          </button>
        </div>
      </div>

      <button
        type="submit"
        className="login-btn"
        disabled={isLoading}
        style={{ marginTop: "1rem" }}
      >
        {isLoading ? (
          <>
            <span className="login-spinner" /> Signing in…
          </>
        ) : (
          "Sign In →"
        )}
      </button>

      <div className="login-hint" style={{ marginTop: "1.5rem" }}>
        <p>
          Need an account?&nbsp;
          <button
            type="button"
            className="login-cred-chip"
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
