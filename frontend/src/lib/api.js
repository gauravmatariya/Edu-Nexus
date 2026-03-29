/**
 * api.js — unified data layer for the Academic Data Portal.
 *
 * Auth and activity data now go through Supabase directly.
 * Google Drive/Sheets operations still go through the Node.js backend.
 *
 * Components import from here and never talk to Supabase or Axios directly.
 */

import axios from "axios";
import {
  fetchAllActivities,
  insertActivityRows,
  updateActivityRow,
  deleteActivityRow,
} from "../supabase/activities";

// ---------------------------------------------------------------------------
// Axios — ONLY used for Google Drive/Sheets operations & Excel export
// (These still go through the Node.js backend)
// ---------------------------------------------------------------------------

const BACKEND_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

const backendApi = axios.create({ baseURL: BACKEND_URL });

// Attach Supabase JWT to backend requests so the backend can verify identity
backendApi.interceptors.request.use((config) => {
  // The Supabase session token is stored by the SDK in localStorage
  const storageKey = Object.keys(localStorage).find((k) =>
    k.startsWith("sb-") && k.endsWith("-auth-token")
  );
  if (storageKey) {
    try {
      const session = JSON.parse(localStorage.getItem(storageKey));
      if (session?.access_token) {
        config.headers.Authorization = `Bearer ${session.access_token}`;
      }
    } catch {
      // ignore
    }
  }
  return config;
});

// ---------------------------------------------------------------------------
// Activity Records  →  Supabase
// ---------------------------------------------------------------------------

/** Fetch all stored activity data grouped by file name. */
export const fetchActivities = async () => {
  return fetchAllActivities();
};

/**
 * Submit one or more activity sections in bulk.
 * @param {string} fileName
 * @param {Array}  parsedData - [{ section, rows }]
 */
export const submitBulkActivity = async (fileName, parsedData) => {
  const supabase = (await import("../supabase/client")).default;
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  return insertActivityRows(fileName, parsedData, userId);
};

/**
 * Update a single row in an activity section.
 */
export const updateActivity = async (fileName, section, index, values) => {
  // For Supabase we use the record UUID; fall back to positional for compatibility.
  // The ExcelManager/StoredDataTable passes the record's id when available.
  return updateActivityRow(index, values); // index here is the record UUID from Supabase
};

/**
 * Delete a single row from an activity section.
 */
export const deleteActivity = async (fileName, section, index) => {
  return deleteActivityRow(index); // index here is the record UUID from Supabase
};

// ---------------------------------------------------------------------------
// Excel Import (backend parses the file) / Export (backend generates xlsx)
// ---------------------------------------------------------------------------

/**
 * Parse an uploaded Excel file — still handled by Node.js backend
 * because it needs server-side XLSX processing.
 */
export const importExcel = (file) => {
  const fd = new FormData();
  fd.append("excelFile", file);
  return backendApi
    .post("/import/excel", fd, { headers: { "Content-Type": "multipart/form-data" } })
    .then((r) => r.data);
};

/**
 * Open the activity export URL — backend streams the generated Excel file.
 * Token is appended to query so the backend can authenticate the download.
 */
export const exportActivities = (fileName) => {
  const storageKey = Object.keys(localStorage).find(
    (k) => k.startsWith("sb-") && k.endsWith("-auth-token")
  );
  let token = "";
  if (storageKey) {
    try {
      const session = JSON.parse(localStorage.getItem(storageKey));
      token = session?.access_token || "";
    } catch {
      // ignore
    }
  }
  const url = `${BACKEND_URL}/export/activities?fileName=${encodeURIComponent(fileName)}&token=${token}`;
  window.open(url, "_blank");
};

// ---------------------------------------------------------------------------
// Google Drive status — backend only
// ---------------------------------------------------------------------------

export const checkDriveStatus = () =>
  backendApi.get("/auth/google/status").then((r) => r.data);

export const getDriveUserProfile = () =>
  backendApi.get("/auth/user").then((r) => r.data);

// ---------------------------------------------------------------------------
// User Management — Supabase profiles table (admin only)
// ---------------------------------------------------------------------------

export const fetchUsers = async () => {
  const { data, error } = await import("../supabase/client").then((m) =>
    m.default.from("profiles").select("*").order("created_at", { ascending: false })
  );
  if (error) throw error;
  return data || [];
};

export const deleteUser = async (id) => {
  // Deletes from profiles table; auth.users cascade handled by Supabase
  const supabase = (await import("../supabase/client")).default;
  const { error } = await supabase.from("profiles").delete().eq("id", id);
  if (error) throw error;
  return { message: "User deleted" };
};

export const updateUserRole = async (id, role) => {
  const supabase = (await import("../supabase/client")).default;
  const { error } = await supabase.from("profiles").update({ role }).eq("id", id);
  if (error) throw error;
  return { message: "Role updated" };
};

// createUser is still handled through backend (backend uses Admin SDK)
export const createUser = (userData) =>
  backendApi.post("/api/users", userData).then((r) => r.data);

export default backendApi;
