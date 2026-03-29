/**
 * supabase/client.js — initialises the Supabase JS client.
 *
 * The two environment variables required are:
 *   REACT_APP_SUPABASE_URL        — e.g. https://xxxx.supabase.co
 *   REACT_APP_SUPABASE_ANON_KEY   — the anon/public API key
 *
 * These must be set in frontend/.env (not committed to git).
 */

import { createClient } from "@supabase/supabase-js";

const supabaseUrl  = process.env.REACT_APP_SUPABASE_URL;
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    "[Supabase] REACT_APP_SUPABASE_URL or REACT_APP_SUPABASE_ANON_KEY is not set. " +
    "Supabase features will not work until these are configured in frontend/.env"
  );
}

export const supabase = createClient(
  supabaseUrl  || "https://placeholder.supabase.co",
  supabaseAnonKey || "placeholder-key"
);

export default supabase;
