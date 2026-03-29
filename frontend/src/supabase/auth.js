/**
 * supabase/auth.js — authentication helpers using Supabase Auth.
 *
 * These functions are the Supabase equivalents of the current
 * POST /auth/login and POST /auth/signup backend routes.
 *
 * When you are ready to switch from the custom JWT backend to Supabase:
 *  1. Set REACT_APP_SUPABASE_URL and REACT_APP_SUPABASE_ANON_KEY in .env
 *  2. Replace the api.login / api.signup calls in useAuth.js with
 *     the functions below.
 *
 * Role assignment strategy:
 *  - Students and Faculty self-register via signUp().
 *  - Admins are created by a Super Admin in the Supabase dashboard or via
 *    the User Management panel (which calls createUserByAdmin() with a
 *    Supabase service-role key — kept server-side only).
 *  - The role is stored in the `profiles` table (not in auth.users metadata)
 *    to keep auth simple and allow easy RLS policies.
 */

import supabase from "./client";

// ---------------------------------------------------------------------------
// Sign In
// ---------------------------------------------------------------------------

/**
 * Sign in with email + password.
 * Returns { user, session } on success.
 * @param {string} email
 * @param {string} password
 */
export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw error;
  return data; // { user, session }
}

// ---------------------------------------------------------------------------
// Sign Up
// ---------------------------------------------------------------------------

/**
 * Register a new user account.
 *
 * Steps:
 *  1. Create the Supabase Auth user.
 *  2. Insert a row in the `profiles` table with the user's role and details.
 *
 * @param {object} payload
 *   { email, password, fullName, username, mobile, dateOfBirth, enrollmentNumber, role }
 * @returns {{ user, session, profile }}
 */
export async function signUp({
  email,
  password,
  fullName,
  username,
  mobile,
  dateOfBirth,
  enrollmentNumber,
  role,
}) {
  // 1. Create auth user
  const { data: authData, error: authError } =
    await supabase.auth.signUp({ email, password });
  if (authError) throw authError;

  const userId = authData.user?.id;
  if (!userId) throw new Error("User creation failed — no user ID returned.");

  // 2. Insert profile row
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .insert({
      id:                userId,
      username:          username.trim().toLowerCase(),
      full_name:         fullName.trim(),
      display_name:      fullName.trim(),
      email:             email.trim().toLowerCase(),
      mobile:            mobile.replace(/\s/g, ""),
      date_of_birth:     dateOfBirth || null,
      enrollment_number: enrollmentNumber?.trim() || null,
      role:              role, // "student" | "faculty"
    })
    .select()
    .single();

  if (profileError) throw profileError;

  return { user: authData.user, session: authData.session, profile };
}

// ---------------------------------------------------------------------------
// Sign Out
// ---------------------------------------------------------------------------

/** Sign the current user out. */
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Session / Profile
// ---------------------------------------------------------------------------

/**
 * Get the current session (if any).
 * Returns null when not logged in.
 */
export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session || null;
}

/**
 * Fetch the profile row for the given user ID.
 * @param {string} userId - UUID from auth.users
 */
export async function getProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .single();
  if (error) throw error;
  return data;
}

/**
 * Listen for auth state changes (login / logout / token refresh).
 * @param {function} callback - (event, session) => void
 * @returns unsubscribe function
 */
export function onAuthStateChange(callback) {
  const { data } = supabase.auth.onAuthStateChange(callback);
  return data.subscription.unsubscribe;
}
