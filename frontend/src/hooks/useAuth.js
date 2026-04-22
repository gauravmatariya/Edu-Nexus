import { useState, useEffect } from "react";
import axios from "axios";

const API_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

/**
 * useAuth — central authentication hook.
 *
 * - login()  → POST /login  with { username, password }  (NOT email)
 * - signup() → POST /signup with full form payload
 * - logout() → clears all auth keys and redirects to root
 */
function useAuth() {
  const [isLoggedIn,   setIsLoggedIn]   = useState(false);
  const [loggedInUser, setLoggedInUser] = useState(null);
  const [loading,      setLoading]      = useState(true);

  // ── Session restore ──────────────────────────────────────────────────────
  const checkAuth = () => {
    const token  = localStorage.getItem("auth_token");
    const userId = localStorage.getItem("auth_userId");
    const name   = localStorage.getItem("auth_name");
    const email  = localStorage.getItem("auth_email");
    const role   = localStorage.getItem("auth_role") || "student";

    if (token && userId) {
      setLoggedInUser({ userId, name, email, role, displayName: name });
      setIsLoggedIn(true);
    } else {
      setIsLoggedIn(false);
      setLoggedInUser(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    checkAuth();
    window.addEventListener("auth_changed", checkAuth);
    return () => window.removeEventListener("auth_changed", checkAuth);
  }, []);

  // ── Login (username + password) ──────────────────────────────────────────
  const login = async (username, password) => {
    try {
      const res = await axios.post(
        `${API_URL}/login`,
        { username: username.trim().toLowerCase(), password },
        { timeout: 8000 }
      );
      const { token, userId, user } = res.data;

      // Store minimal session data — NO sensitive user data in localStorage
      localStorage.setItem("auth_token",  token);
      localStorage.setItem("auth_userId", userId);
      localStorage.setItem("auth_name",   user?.name  || "");
      localStorage.setItem("auth_email",  user?.email || "");
      localStorage.setItem("auth_role",   user?.role  || "student");

      const loggedIn = {
        userId,
        name:        user?.name  || "",
        email:       user?.email || "",
        role:        user?.role  || "student",
        displayName: user?.name  || "",
      };
      setLoggedInUser(loggedIn);
      setIsLoggedIn(true);
      window.dispatchEvent(new Event("auth_changed"));
      return loggedIn;
    } catch (err) {
      if (!err.response) throw new Error("Server not reachable. Is the backend running?");
      throw new Error(err.response?.data?.message || err.response?.data?.error || "Login failed.");
    }
  };

  // ── Signup (all form fields; does NOT auto-login) ────────────────────────
  const signup = async (payload) => {
    try {
      const res = await axios.post(`${API_URL}/signup`, payload, { timeout: 8000 });
      if (!res.data.success) {
        throw new Error(res.data.message || "Signup failed.");
      }
      // Return success — caller (SignupForm) handles redirect to login tab
      return res.data;
    } catch (err) {
      if (!err.response) throw new Error("Server not reachable. Is the backend running?");
      throw new Error(err.response?.data?.message || err.response?.data?.error || "Signup failed.");
    }
  };

  // ── Logout ───────────────────────────────────────────────────────────────
  const logout = () => {
    ["auth_token", "auth_userId", "auth_name", "auth_email", "auth_role", "userId"].forEach(
      (key) => localStorage.removeItem(key)
    );
    sessionStorage.clear();
    setIsLoggedIn(false);
    setLoggedInUser(null);
    window.dispatchEvent(new Event("auth_changed"));
    window.location.href = window.location.origin;
  };

  return { isLoggedIn, loggedInUser, login, signup, logout, loading };
}

export default useAuth;
