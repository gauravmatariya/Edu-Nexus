/**
 * hooks/useAutosave.js — Enterprise autosave hook with draft recovery.
 *
 * Features:
 *  - Saves to /save-data every 30 seconds (configurable)
 *  - Saves immediately on field blur (via `markDirty()`)
 *  - Stores recordId in sessionStorage for crash recovery
 *  - Exposes isDirty, isSaving, lastSavedAt, recordId, saveNow
 *
 * Usage:
 *   const { isSaving, lastSavedAt, recordId, saveNow, markDirty } =
 *     useAutosave({ userId, moduleId, getFormValues, onRecordCreated });
 */

import { useState, useEffect, useRef, useCallback } from "react";
import api from "../services/api";

const AUTOSAVE_INTERVAL_MS = 30_000; // 30 seconds
const STORAGE_KEY = (userId, moduleId) => `autosave_${userId}_${moduleId}`;

export function useAutosave({
  userId,
  moduleId,
  getFormValues,    // () => current form values object
  onRecordCreated,  // (recordId) => void — called when a new draft is first saved
  existingRecordId = null,
  enabled = true,
}) {
  const [isSaving,     setIsSaving]     = useState(false);
  const [lastSavedAt,  setLastSavedAt]  = useState(null);
  const [recordId,     setRecordId]     = useState(existingRecordId);
  const [isDirty,      setIsDirty]      = useState(false);
  const [saveError,    setSaveError]    = useState(null);

  const recordIdRef    = useRef(existingRecordId);
  const isDirtyRef     = useRef(false);
  const isSavingRef    = useRef(false);
  const intervalRef    = useRef(null);

  // Persist recordId to sessionStorage for crash recovery
  const persistRecordId = useCallback((id) => {
    if (!id) return;
    try {
      const key = STORAGE_KEY(userId, moduleId);
      sessionStorage.setItem(key, JSON.stringify({ recordId: id, savedAt: new Date().toISOString() }));
    } catch (_) {}
  }, [userId, moduleId]);

  // Core save function
  const save = useCallback(async ({ silent = false, autosave = true } = {}) => {
    if (!enabled || !userId || !moduleId) return null;
    if (isSavingRef.current) return recordIdRef.current;
    if (!isDirtyRef.current && recordIdRef.current && autosave) return recordIdRef.current;

    const formValues = getFormValues?.();
    if (!formValues || Object.keys(formValues).length === 0) return recordIdRef.current;

    try {
      isSavingRef.current = true;
      if (!silent) setIsSaving(true);
      setSaveError(null);

      const result = await api.saveUserData(
        userId,
        moduleId,
        formValues,
        recordIdRef.current,  // pass existing recordId so it updates, not creates
        autosave,
      );

      const newRecordId = result?.recordId || recordIdRef.current;
      if (newRecordId && newRecordId !== recordIdRef.current) {
        recordIdRef.current = newRecordId;
        setRecordId(newRecordId);
        persistRecordId(newRecordId);
        onRecordCreated?.(newRecordId);
      }

      isDirtyRef.current = false;
      setIsDirty(false);
      setLastSavedAt(new Date());
      return newRecordId;
    } catch (err) {
      console.error("[useAutosave] save failed:", err.message);
      setSaveError(err.message);
      return recordIdRef.current;
    } finally {
      isSavingRef.current = false;
      if (!silent) setIsSaving(false);
    }
  }, [enabled, userId, moduleId, getFormValues, onRecordCreated, persistRecordId]);

  // Public: mark as dirty (call on any field change)
  const markDirty = useCallback(() => {
    isDirtyRef.current = true;
    setIsDirty(true);
  }, []);

  // Public: immediate save (call on field blur or form section complete)
  const saveNow = useCallback(() => save({ silent: false, autosave: false }), [save]);

  // Set up periodic autosave
  useEffect(() => {
    if (!enabled) return;
    intervalRef.current = setInterval(() => {
      save({ silent: true, autosave: true });
    }, AUTOSAVE_INTERVAL_MS);

    return () => {
      clearInterval(intervalRef.current);
      // Final save on unmount if dirty
      if (isDirtyRef.current) {
        save({ silent: true, autosave: false });
      }
    };
  }, [enabled, save]);

  // Sync existingRecordId prop changes
  useEffect(() => {
    if (existingRecordId && existingRecordId !== recordIdRef.current) {
      recordIdRef.current = existingRecordId;
      setRecordId(existingRecordId);
    }
  }, [existingRecordId]);

  return {
    isSaving,
    lastSavedAt,
    recordId,
    isDirty,
    saveError,
    markDirty,
    saveNow,
  };
}

/**
 * Check sessionStorage for a draft record for this user + module.
 * Returns { recordId, savedAt } or null.
 */
export function checkForDraft(userId, moduleId) {
  try {
    const key  = STORAGE_KEY(userId, moduleId);
    const raw  = sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

/**
 * Clear the draft from sessionStorage (call on successful final submit).
 */
export function clearDraft(userId, moduleId) {
  try {
    sessionStorage.removeItem(STORAGE_KEY(userId, moduleId));
  } catch (_) {}
}
