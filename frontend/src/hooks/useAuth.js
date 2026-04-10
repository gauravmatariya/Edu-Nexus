import { useState, useEffect } from "react";
import axios from "axios";

/**
 * useAuth — manages authentication state locally using JWT tokens.
 *
 * Session is persisted in localStorage.
 *
 * Returns:
 *  isLoggedIn     - boolean
 *  loggedInUser   - { role, username, displayName, email } | null
 *  login()        - call with (email, password); throws on failure
 *  signup()       - call with form payload; throws on failure
 *  logout()       - signs out and clears state
 */
function useAuth() {
  const [isLoggedIn,   setIsLoggedIn]   = useState(false);
  const [loggedInUser, setLoggedInUser] = useState(null);
  const [loading,      setLoading]      = useState(true);

  // Restore session
  const checkAuth = () => {
    const token = localStorage.getItem("auth_token");
    const userRole = localStorage.getItem("auth_role");
    const username = localStorage.getItem("auth_username");
    const displayName = localStorage.getItem("auth_displayName");

    if (token && username) {
      setLoggedInUser({
        username,
        role: userRole,
        displayName: displayName || username,
        email: username
      });
      setIsLoggedIn(true);
    } else {
      setIsLoggedIn(false);
      setLoggedInUser(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    checkAuth();
    window.addEventListener('auth_changed', checkAuth);
    return () => window.removeEventListener('auth_changed', checkAuth);
  }, []);

  const login = async (email, password) => {
    try {
      // Backend handles plain username and email seamlessly
      const res = await axios.post("http://localhost:5000/api/login", { username: email, password }, { timeout: 5000 });
      const { token, role, username, displayName } = res.data;
      
      localStorage.setItem("auth_token", token);
      localStorage.setItem("auth_role", role);
      localStorage.setItem("auth_username", username);
      localStorage.setItem("auth_displayName", displayName || username);

      const user = { username, role, displayName: displayName || username, email: username };
      setLoggedInUser(user);
      setIsLoggedIn(true);
      
      // Dispatch event to sync state across the app
      window.dispatchEvent(new Event('auth_changed'));
      
      return user;
    } catch (err) {
      if (!err.response) {
        throw new Error("Server not reachable");
      }
      throw new Error("Invalid credentials");
    }
  };

  const signup = async (payload) => {
    try {
      const res = await axios.post("http://localhost:5000/api/signup", payload, { timeout: 5000 });
      const { token, role, username, displayName } = res.data;

      localStorage.setItem("auth_token", token);
      localStorage.setItem("auth_role", role);
      localStorage.setItem("auth_username", username);
      localStorage.setItem("auth_displayName", displayName || payload.fullName);

      const user = { username, role, displayName: displayName || payload.fullName, email: payload.email };
      setLoggedInUser(user);
      setIsLoggedIn(true);
      
      // Dispatch event to sync state across the app
      window.dispatchEvent(new Event('auth_changed'));
      
      return user;
    } catch (err) {
      if (!err.response) {
        throw new Error("Server not reachable");
      }
      throw new Error(err.response?.data?.message || err.response?.data?.error || "Signup failed");
    }
  };

  const logout = () => {
    // Clear ALL auth data from storage
    localStorage.removeItem("auth_token");
    localStorage.removeItem("auth_role");
    localStorage.removeItem("auth_username");
    localStorage.removeItem("auth_displayName");
    
    // Clear sessionStorage to prevent any cached data leakage
    sessionStorage.clear();
    
    setIsLoggedIn(false);
    setLoggedInUser(null);
    window.dispatchEvent(new Event('auth_changed'));
    
    // Force full page reload to destroy ALL React state
    // This prevents any stale data from previous user lingering in component state
    window.location.href = window.location.origin;
  };

  return { isLoggedIn, loggedInUser, login, signup, logout, loading };
}

export default useAuth;
