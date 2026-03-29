/**
 * supabase/activities.js — CRUD helpers for activity records.
 *
 * This replaces the current backend routes:
 *   GET  /activities              → fetchAllActivities()
 *   POST /activity/bulk           → insertActivityRows()
 *   PUT  /activity/:file/:section/:index  → updateActivityRow()
 *   DELETE /activity/:file/:section/:index → deleteActivityRow()
 *
 * Data shape in Supabase:
 *
 *   activity_files   { id, file_name, created_by, created_at }
 *   activity_records { id, file_id, section_name, row_data (jsonb), submitted_by, created_at }
 *
 * The row_data column stores the array of column values as JSON, matching
 * the current flat-array format used in activityStore.json.
 *
 * NOTE: These functions are ready to use once you configure your Supabase
 * project and set the env variables. The existing backend routes continue
 * to work in the meantime.
 */

import supabase from "./client";

// ---------------------------------------------------------------------------
// Fetch all activities (grouped for compatibility with existing components)
// ---------------------------------------------------------------------------

/**
 * Fetch all activity records and return them in the same shape that the
 * current /activities endpoint returns:
 *   { [fileName]: { [sectionName]: [[col1, col2, ...], ...] } }
 *
 * @returns {Promise<object>}
 */
export async function fetchAllActivities() {
  // 1. Get all files
  const { data: files, error: filesErr } = await supabase
    .from("activity_files")
    .select("id, file_name");
  if (filesErr) throw filesErr;

  // 2. Get all records
  const { data: records, error: recErr } = await supabase
    .from("activity_records")
    .select("file_id, section_name, row_data");
  if (recErr) throw recErr;

  // 3. Build the nested structure
  const fileMap = {};
  files.forEach((f) => {
    fileMap[f.id] = f.file_name;
  });

  const result = {};
  records.forEach((r) => {
    const fileName = fileMap[r.file_id];
    if (!fileName) return;
    if (!result[fileName]) result[fileName] = {};
    if (!result[fileName][r.section_name]) result[fileName][r.section_name] = [];
    result[fileName][r.section_name].push(r.row_data);
  });

  return result;
}

// ---------------------------------------------------------------------------
// Insert (bulk)
// ---------------------------------------------------------------------------

/**
 * Insert one or more sections of activity rows.
 *
 * @param {string} fileName  - Export file name (e.g. "Faculty_Report_2026")
 * @param {Array}  parsedData - [{ section: string, rows: [[...], ...] }]
 * @param {string} userId    - UUID of the submitting user
 */
export async function insertActivityRows(fileName, parsedData, userId) {
  // 1. Ensure the file exists (upsert by file_name + created_by)
  let fileId;
  const { data: existing } = await supabase
    .from("activity_files")
    .select("id")
    .eq("file_name", fileName)
    .eq("created_by", userId)
    .maybeSingle();

  if (existing) {
    fileId = existing.id;
  } else {
    const { data: newFile, error: fileErr } = await supabase
      .from("activity_files")
      .insert({ file_name: fileName, created_by: userId })
      .select("id")
      .single();
    if (fileErr) throw fileErr;
    fileId = newFile.id;
  }

  // 2. Insert all rows
  const insertRows = [];
  parsedData.forEach(({ section, rows }) => {
    rows.forEach((rowData) => {
      insertRows.push({
        file_id:      fileId,
        section_name: section,
        row_data:     rowData,   // JSON array stored as jsonb
        submitted_by: userId,
      });
    });
  });

  if (insertRows.length === 0) return;

  const { error: insertErr } = await supabase
    .from("activity_records")
    .insert(insertRows);
  if (insertErr) throw insertErr;
}

// ---------------------------------------------------------------------------
// Update a single record
// ---------------------------------------------------------------------------

/**
 * Update the row_data of a specific activity record by its Supabase UUID.
 * @param {string} recordId  - UUID of the activity_records row
 * @param {Array}  rowData   - updated column values array
 */
export async function updateActivityRow(recordId, rowData) {
  const { error } = await supabase
    .from("activity_records")
    .update({ row_data: rowData })
    .eq("id", recordId);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Delete a single record
// ---------------------------------------------------------------------------

/**
 * Delete an activity record by its Supabase UUID.
 * @param {string} recordId - UUID of the activity_records row
 */
export async function deleteActivityRow(recordId) {
  const { error } = await supabase
    .from("activity_records")
    .delete()
    .eq("id", recordId);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Fetch users (for admin panel)
// ---------------------------------------------------------------------------

/**
 * Fetch all profiles visible to the current user.
 * RLS policies on the profiles table control what each role can see.
 */
export async function fetchProfiles() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, username, full_name, email, role, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

/**
 * Update a user's role (super_admin only — enforced via RLS).
 * @param {string} userId - UUID in profiles table
 * @param {string} role   - new role string
 */
export async function updateProfileRole(userId, role) {
  const { error } = await supabase
    .from("profiles")
    .update({ role })
    .eq("id", userId);
  if (error) throw error;
}

/**
 * Delete a profile (and cascade to activity records via FK).
 * @param {string} userId - UUID in profiles table
 */
export async function deleteProfile(userId) {
  const { error } = await supabase
    .from("profiles")
    .delete()
    .eq("id", userId);
  if (error) throw error;
}
