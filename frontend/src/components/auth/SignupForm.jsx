import React, { useState, useCallback } from "react";
import useAuth from "../../hooks/useAuth";

/**
 * SignupForm — registration form with per-field validation.
 *
 * NOTE: All fields use individual useState hooks (not one object) to avoid
 * stale-closure bugs and to prevent React from losing focus on every keystroke
 * when a component is defined inside a render function.
 *
 * Props:
 *  onSuccess      - (user) => void
 *  onSwitchToLogin - () => void
 */
function SignupForm({ onSuccess, onSwitchToLogin }) {
  const { signup } = useAuth();

  // Form field state
  const [fullName,         setFullName]         = useState("");
  const [username,         setUsername]         = useState("");
  const [email,            setEmail]            = useState("");
  const [mobile,           setMobile]           = useState("");
  const [dateOfBirth,      setDateOfBirth]      = useState("");
  const [enrollmentNumber, setEnrollmentNumber] = useState("");
  const [password,         setPassword]         = useState("");
  const [role,             setRole]             = useState("student");
  const [showPassword,     setShowPassword]     = useState(false);

  // Submission state
  const [isLoading,   setIsLoading]   = useState(false);
  const [globalError, setGlobalError] = useState("");
  const [successMsg,  setSuccessMsg]  = useState("");
  const [shakeKey,    setShakeKey]    = useState(0);

  // Per-field validation state
  const [touched,     setTouched]     = useState({});
  const [fieldErrors, setFieldErrors] = useState({});

  const triggerShake = () => setShakeKey((k) => k + 1);

  // ---------------------------------------------------------------------------
  // Validation — pure function, no stale-closure risk
  // ---------------------------------------------------------------------------
  const validate = useCallback((name, value, currentRole) => {
    switch (name) {
      case "fullName":
        return value.trim().length < 2 ? "At least 2 characters required" : "";
      case "username":
        if (!value.trim()) return "Username is required";
        if (!/^[a-zA-Z0-9_]{3,30}$/.test(value.trim()))
          return "3–30 chars: letters, numbers or underscore only";
        return "";
      case "email":
        return !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(
          value.trim()
        )
          ? "Please enter a valid email address"
          : "";
      case "mobile":
        return !/^\d{10}$/.test(value.replace(/\s/g, ""))
          ? "Must be exactly 10 digits"
          : "";
      case "dateOfBirth":
        return !value ? "Date of birth is required" : "";
      case "enrollmentNumber":
        return currentRole === "student" && !value.trim()
          ? "Required for students"
          : "";
      case "password":
        if (!value) return "Password is required";
        if (value.length < 8) return "Password must be at least 8 characters";
        if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return "Password must contain both letters and numbers";
        return "";
      case "role":
        return !value ? "Please select a role" : "";
      default:
        return "";
    }
  }, []);

  // Runs validation only if field was already touched (real-time feedback).
  const onChange = useCallback(
    (name, value, setter, currentRole) => {
      setter(value);
      setTouched((prev) => {
        if (!prev[name]) return prev;
        const err = validate(name, value, currentRole);
        setFieldErrors((fe) => ({ ...fe, [name]: err }));
        return prev;
      });
    },
    [validate]
  );

  // Validate on blur (first-time touch).
  const onBlur = useCallback(
    (name, value, currentRole) => {
      setTouched((prev) => ({ ...prev, [name]: true }));
      setFieldErrors((fe) => ({
        ...fe,
        [name]: validate(name, value, currentRole),
      }));
    },
    [validate]
  );

  // ---------------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------------
  const handleSubmit = async (e) => {
    e.preventDefault();
    setGlobalError("");
    setSuccessMsg("");

    const snapshot = {
      fullName,
      username,
      email,
      mobile,
      dateOfBirth,
      enrollmentNumber,
      password,
      role,
    };

    // Validate all fields at once
    const allTouched = Object.fromEntries(
      Object.keys(snapshot).map((k) => [k, true])
    );
    const errors = Object.fromEntries(
      Object.keys(snapshot).map((k) => [k, validate(k, snapshot[k], role)])
    );
    setTouched(allTouched);
    setFieldErrors(errors);

    const hasEmpty = Object.entries(snapshot).some(
      ([k, v]) => k !== "enrollmentNumber" && !String(v).trim()
    );
    if (hasEmpty || (role === "student" && !String(snapshot.enrollmentNumber).trim())) {
      setGlobalError("All fields are required");
      triggerShake();
      return;
    }
    if (Object.values(errors).some(Boolean)) {
      setGlobalError("Please fix the highlighted errors before submitting.");
      triggerShake();
      return;
    }

    setIsLoading(true);
    try {
      const user = await signup(snapshot);
      setSuccessMsg("🎉 Account created! Logging you in…");
      setTimeout(() => onSuccess(user), 1200);
    } catch (err) {
      // Supabase throws Error objects directly (no .response wrapper)
      const msg = err?.message || "Signup failed. Please try again.";
      setGlobalError(msg);
      triggerShake();
    } finally {
      setIsLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const FErr = ({ name }) =>
    touched[name] && fieldErrors[name] ? (
      <span className="field-error">⚠ {fieldErrors[name]}</span>
    ) : null;

  const errClass = (name) =>
    touched[name] && fieldErrors[name] ? "input-err" : "";

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div>
      {globalError && !successMsg && (
        <div key={shakeKey} className="login-error shake">
          ⚠️ {globalError}
        </div>
      )}
      {successMsg && <div className="login-success">{successMsg}</div>}

      <form className="login-form" onSubmit={handleSubmit} noValidate>
        <div className="signup-grid">

          {/* Full Name */}
          <div className="login-field full-width">
            <label htmlFor="su-fullName">Full Name</label>
            <div className="login-input-wrap">
              <input
                id="su-fullName"
                type="text"
                placeholder="Your full name"
                value={fullName}
                onChange={(e) => onChange("fullName", e.target.value, setFullName, role)}
                onBlur={() => onBlur("fullName", fullName, role)}
                className={errClass("fullName")}
                autoFocus
                disabled={isLoading}
              />
            </div>
            <FErr name="fullName" />
          </div>

          {/* Username */}
          <div className="login-field">
            <label htmlFor="su-username">Username</label>
            <div className="login-input-wrap">
              <input
                id="su-username"
                type="text"
                placeholder="e.g. john_doe"
                value={username}
                onChange={(e) => onChange("username", e.target.value, setUsername, role)}
                onBlur={() => onBlur("username", username, role)}
                className={errClass("username")}
                autoComplete="username"
                disabled={isLoading}
              />
            </div>
            <FErr name="username" />
          </div>

          {/* Email */}
          <div className="login-field">
            <label htmlFor="su-email">Email ID</label>
            <div className="login-input-wrap">
              <input
                id="su-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => onChange("email", e.target.value, setEmail, role)}
                onBlur={() => onBlur("email", email, role)}
                className={errClass("email")}
                autoComplete="email"
                disabled={isLoading}
              />
            </div>
            <FErr name="email" />
          </div>

          {/* Mobile */}
          <div className="login-field">
            <label htmlFor="su-mobile">Mobile Number</label>
            <div className="login-input-wrap">
              <input
                id="su-mobile"
                type="tel"
                placeholder="10-digit number"
                value={mobile}
                onChange={(e) => onChange("mobile", e.target.value, setMobile, role)}
                onBlur={() => onBlur("mobile", mobile, role)}
                className={errClass("mobile")}
                maxLength={10}
                disabled={isLoading}
              />
            </div>
            <FErr name="mobile" />
          </div>

          {/* Date of Birth */}
          <div className="login-field">
            <label htmlFor="su-dob">Date of Birth</label>
            <div className="login-input-wrap">
              <input
                id="su-dob"
                type="date"
                value={dateOfBirth}
                onChange={(e) => onChange("dateOfBirth", e.target.value, setDateOfBirth, role)}
                onBlur={() => onBlur("dateOfBirth", dateOfBirth, role)}
                className={errClass("dateOfBirth")}
                disabled={isLoading}
              />
            </div>
            <FErr name="dateOfBirth" />
          </div>

          {/* Enrollment Number */}
          <div className="login-field">
            <label htmlFor="su-enroll">
              Enrollment No.&nbsp;
              <span style={{ fontWeight: 400, opacity: 0.6 }}>
                {role !== "student" ? "(optional)" : ""}
              </span>
            </label>
            <div className="login-input-wrap">
              <input
                id="su-enroll"
                type="text"
                placeholder="Unique enrollment number"
                value={enrollmentNumber}
                onChange={(e) => onChange("enrollmentNumber", e.target.value, setEnrollmentNumber, role)}
                onBlur={() => onBlur("enrollmentNumber", enrollmentNumber, role)}
                className={errClass("enrollmentNumber")}
                disabled={isLoading}
              />
            </div>
            <FErr name="enrollmentNumber" />
          </div>

          {/* Password */}
          <div className="login-field full-width">
            <label htmlFor="su-password">Password</label>
            <div className="login-input-wrap">
              <input
                id="su-password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter a password"
                value={password}
                onChange={(e) => onChange("password", e.target.value, setPassword, role)}
                onBlur={() => onBlur("password", password, role)}
                className={errClass("password")}
                autoComplete="new-password"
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
            <FErr name="password" />
          </div>

          {/* Role Selector */}
          <div className="login-field full-width">
            <label>Select Your Role</label>
            <div className="role-selector">
              {[
                { val: "student", icon: "🎓", label: "Student"  },
                { val: "faculty", icon: "👩‍🏫", label: "Faculty" },
              ].map((r) => (
                <button
                  key={r.val}
                  type="button"
                  className={`role-option${role === r.val ? ` selected-${r.val}` : ""}`}
                  onClick={() => {
                    setRole(r.val);
                    setTouched((t) => ({ ...t, role: true }));
                    setFieldErrors((fe) => ({ ...fe, role: "" }));
                  }}
                  disabled={isLoading}
                >
                  {r.icon} {r.label}
                </button>
              ))}
            </div>
            <FErr name="role" />
          </div>

        </div>{/* end signup-grid */}

        <button
          type="submit"
          className="login-btn"
          disabled={isLoading}
          style={{ marginTop: "1.5rem" }}
        >
          {isLoading ? (
            <><span className="login-spinner" /> Creating Account…</>
          ) : (
            "Register →"
          )}
        </button>

        <div className="login-hint" style={{ marginTop: "1rem" }}>
          <p>
            Already have an account?&nbsp;
            <button
              type="button"
              className="login-action-link"
              onClick={onSwitchToLogin}
            >
              Sign In
            </button>
          </p>
        </div>
      </form>
    </div>
  );
}

export default SignupForm;
