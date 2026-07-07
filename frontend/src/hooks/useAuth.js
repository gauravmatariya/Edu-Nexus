import { useState, useEffect } from "react";
import backendApi from "../services/api";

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
    const mongoId = localStorage.getItem("auth_mongoId");
    const name   = localStorage.getItem("auth_name");
    const username = localStorage.getItem("auth_username");
    const email  = localStorage.getItem("auth_email");
    const role   = localStorage.getItem("auth_role") || "student";
    const instituteName = localStorage.getItem("auth_instituteName") || "";

    if (token && userId) {
      setLoggedInUser({ userId, _id: mongoId, name, username, email, role, instituteName, displayName: name || username });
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
      const res = await backendApi.post(
        "/login",
        { username: username.trim(), password },
        { timeout: 8000 }
      );
      const { token, userId, user, _id, role, instituteName } = res.data;

      // Store minimal session data — NO sensitive user data in localStorage
      localStorage.setItem("auth_token",  token);
      localStorage.setItem("auth_userId", userId);
      localStorage.setItem("auth_mongoId", _id || user?._id || "");
      localStorage.setItem("auth_name",   user?.name  || "");
      localStorage.setItem("auth_username", user?.username || username || "");
      localStorage.setItem("auth_email",  user?.email || "");
      localStorage.setItem("auth_role",   role || user?.role  || "student");
      localStorage.setItem("auth_instituteName", instituteName || user?.instituteName || "");

      const loggedIn = {
        userId,
        _id:         _id || user?._id,
        name:        user?.name  || "",
        username:    user?.username || username || "",
        email:       user?.email || "",
        role:        role || user?.role  || "student",
        instituteName: instituteName || user?.instituteName || "",
        displayName: user?.name || user?.username || username || "",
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
      const res = await backendApi.post("/signup", payload, { timeout: 8000 });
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
    ["auth_token", "auth_userId", "auth_mongoId", "auth_name", "auth_username", "auth_email", "auth_role", "auth_instituteName", "userId"].forEach(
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
