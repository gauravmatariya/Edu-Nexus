/**
 * hooks/useFeatureFlag.js — React hook for feature flag evaluation.
 *
 * Usage:
 *   const isEnabled = useFeatureFlag('advanced_analytics');
 *   if (isEnabled) { <AdvancedAnalytics /> }
 *
 * Features:
 *   - In-memory cache (5 min TTL) to avoid repeated API calls
 *   - Returns false while loading (safe default)
 *   - Silently handles API errors (fail-safe)
 *
 * Phase 11: Release Strategy
 */

import { useState, useEffect, useRef } from "react";

const API_URL  = process.env.REACT_APP_API_URL || process.env.REACT_APP_BACKEND_URL || "";
const CACHE_TTL = 5 * 60 * 1000;  // 5 minutes

// Module-level cache shared across all hook instances
const _cache = {};

/**
 * Check a single feature flag for the current authenticated user.
 * @param {string} flagName - Feature flag name (e.g. 'advanced_analytics')
 * @returns {{ enabled: boolean, loading: boolean }}
 */
export function useFeatureFlag(flagName) {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;

    async function checkFlag() {
      if (!flagName) {
        setEnabled(false);
        setLoading(false);
        return;
      }

      // Check cache first
      const cached = _cache[flagName];
      if (cached && Date.now() - cached.ts < CACHE_TTL) {
        setEnabled(cached.value);
        setLoading(false);
        return;
      }

      try {
        const token = localStorage.getItem("auth_token");
        if (!token) {
          setEnabled(false);
          setLoading(false);
          return;
        }

        const res = await fetch(`${API_URL}/api/features/${encodeURIComponent(flagName)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!res.ok) {
          setEnabled(false);
          setLoading(false);
          return;
        }

        const data = await res.json();
        const value = data?.enabled === true;

        // Cache the result
        _cache[flagName] = { value, ts: Date.now() };

        if (isMounted.current) {
          setEnabled(value);
          setLoading(false);
        }
      } catch {
        // Fail-safe: unknown flags are disabled
        if (isMounted.current) {
          setEnabled(false);
          setLoading(false);
        }
      }
    }

    checkFlag();
    return () => { isMounted.current = false; };
  }, [flagName]);

  return { enabled, loading };
}

/**
 * Check multiple feature flags at once.
 * @param {string[]} flagNames
 * @returns {{ flags: Record<string, boolean>, loading: boolean }}
 */
export function useFeatureFlags(flagNames = []) {
  const [flags, setFlags]   = useState({});
  const [loading, setLoading] = useState(true);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;

    async function checkFlags() {
      if (!flagNames.length) {
        setFlags({});
        setLoading(false);
        return;
      }

      const results = {};

      await Promise.all(
        flagNames.map(async (name) => {
          try {
            const cached = _cache[name];
            if (cached && Date.now() - cached.ts < CACHE_TTL) {
              results[name] = cached.value;
              return;
            }

            const token = localStorage.getItem("auth_token");
            if (!token) { results[name] = false; return; }

            const res  = await fetch(`${API_URL}/api/features/${encodeURIComponent(name)}`, {
              headers: { Authorization: `Bearer ${token}` },
            });

            if (!res.ok) { results[name] = false; return; }
            const data = await res.json();
            results[name] = data?.enabled === true;
            _cache[name]  = { value: results[name], ts: Date.now() };
          } catch {
            results[name] = false;
          }
        })
      );

      if (isMounted.current) {
        setFlags(results);
        setLoading(false);
      }
    }

    checkFlags();
    return () => { isMounted.current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flagNames.join(",")]);

  return { flags, loading };
}

/** Clear the feature flag cache (useful after login/logout). */
export function clearFeatureFlagCache() {
  Object.keys(_cache).forEach(k => delete _cache[k]);
}

export default useFeatureFlag;
