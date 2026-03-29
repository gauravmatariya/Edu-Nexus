import { useState, useEffect } from "react";
import supabase from "../supabase/client";
import { getProfile, signIn, signUp, signOut } from "../supabase/auth";

/**
 * useAuth — manages authentication state using Supabase Auth.
 *
 * Session is persisted automatically by the Supabase SDK.
 * On every page load, onAuthStateChange fires and restores the session.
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
  const [loading,      setLoading]      = useState(true); // true until session resolves

  // ---------------------------------------------------------------------------
  // Restore session on page load / listen for auth state changes
  // ---------------------------------------------------------------------------
  useEffect(() => {
    // Get the current session immediately on mount
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        _hydrateUser(session.user);
      } else {
        setLoading(false);
      }
    });

    // Subscribe to future changes (login, logout, token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (session?.user) {
          _hydrateUser(session.user);
        } else {
          setIsLoggedIn(false);
          setLoggedInUser(null);
          setLoading(false);
        }
      }
    );

    return () => subscription.unsubscribe();
  }, []);

  /**
   * Fetch the profile row from `public.profiles` and set React state.
   * @param {object} authUser - Supabase auth user object
   */
  const _hydrateUser = async (authUser) => {
    try {
      const profile = await getProfile(authUser.id);
      const user = {
        id:          authUser.id,
        email:       authUser.email,
        role:        profile.role,
        username:    profile.username,
        displayName: profile.display_name || profile.full_name || profile.username,
      };
      setLoggedInUser(user);
      setIsLoggedIn(true);
    } catch (err) {
      console.warn("Could not fetch profile:", err.message);
      // Still mark as logged in with basic info even if profile fetch fails
      setLoggedInUser({
        id:          authUser.id,
        email:       authUser.email,
        role:        "student",
        username:    authUser.email,
        displayName: authUser.email,
      });
      setIsLoggedIn(true);
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Login — email + password via Supabase Auth
  // ---------------------------------------------------------------------------
  const login = async (email, password) => {
    const data = await signIn(email, password); // { user, session }
    // _hydrateUser will be called automatically by onAuthStateChange
    return data;
  };

  // ---------------------------------------------------------------------------
  // Signup — creates auth user + inserts profile row
  // ---------------------------------------------------------------------------
  const signup = async (payload) => {
    const data = await signUp(payload); // { user, session, profile }
    return data;
  };

  // ---------------------------------------------------------------------------
  // Logout
  // ---------------------------------------------------------------------------
  const logout = async () => {
    await signOut();
    // onAuthStateChange will clear state automatically
  };

  return { isLoggedIn, loggedInUser, login, signup, logout, loading };
}

export default useAuth;
