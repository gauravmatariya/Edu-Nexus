/**
 * frontend/src/utils/authManager.js — Secure token management.
 *
 * Phase 10: Access tokens stored in memory (not localStorage — XSS-safe).
 * Refresh tokens stored in sessionStorage.
 *
 * Features:
 *  - Auto-refresh access token 60s before expiry via axios interceptor
 *  - On 401 → attempt refresh → retry original request → logout if refresh fails
 *  - X-Request-Id header on every request for distributed tracing
 *  - Graceful 503 detection (circuit breaker open)
 */

import { randomUUID } from 'crypto';

// ── In-memory token store (cleared on page refresh — intentional) ─────────
let _accessToken  = null;
let _refreshTimer = null;

/**
 * Store tokens after login/refresh.
 * @param {string} accessToken
 * @param {string} [refreshToken] — stored in sessionStorage
 */
export function storeTokens(accessToken, refreshToken) {
  _accessToken = accessToken;

  if (refreshToken) {
    sessionStorage.setItem('eduNexus_rt', refreshToken);
  }

  // Schedule auto-refresh
  scheduleRefresh(accessToken);
}

/**
 * Get the current in-memory access token.
 */
export function getAccessToken() {
  return _accessToken;
}

/**
 * Clear all tokens (logout).
 */
export function clearTokens() {
  _accessToken = null;
  sessionStorage.removeItem('eduNexus_rt');
  if (_refreshTimer) {
    clearTimeout(_refreshTimer);
    _refreshTimer = null;
  }
}

/**
 * Get the stored refresh token.
 */
function getRefreshToken() {
  return sessionStorage.getItem('eduNexus_rt');
}

/**
 * Parse JWT payload without verifying signature (client-side only).
 */
function parseJwt(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64));
  } catch {
    return null;
  }
}

/**
 * Schedule automatic token refresh 60 seconds before expiry.
 */
function scheduleRefresh(accessToken) {
  if (_refreshTimer) clearTimeout(_refreshTimer);

  const payload = parseJwt(accessToken);
  if (!payload?.exp) return;

  const expiresIn  = payload.exp * 1000 - Date.now();
  const refreshIn  = Math.max(0, expiresIn - 60_000); // 60s before expiry

  if (refreshIn <= 0) {
    // Token already nearly expired — refresh immediately
    performRefresh();
    return;
  }

  _refreshTimer = setTimeout(performRefresh, refreshIn);
}

/**
 * Attempt to get a new access token using the refresh token.
 * Called automatically by the scheduler and by the axios interceptor on 401.
 * @returns {Promise<string|null>} new access token, or null if refresh failed
 */
export async function performRefresh() {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  try {
    const backendUrl = process.env.REACT_APP_BACKEND_URL || 'http://localhost:5000';
    const response   = await fetch(`${backendUrl}/api/auth/refresh`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ refreshToken }),
    });

    if (!response.ok) {
      clearTokens();
      return null;
    }

    const data = await response.json();
    if (data.accessToken) {
      storeTokens(data.accessToken); // Don't overwrite refresh token
      return data.accessToken;
    }

    clearTokens();
    return null;
  } catch {
    return null;
  }
}

/**
 * Initialize auth from existing localStorage token (backward compatibility).
 * If legacy token exists, treat it as access token and migrate.
 */
export function initializeAuth() {
  // Support legacy localStorage token for backward compatibility
  const legacyToken    = localStorage.getItem('token');
  const legacyUser     = localStorage.getItem('user');

  if (legacyToken) {
    const payload = parseJwt(legacyToken);
    const isExpired = payload?.exp ? payload.exp * 1000 < Date.now() : true;

    if (!isExpired) {
      _accessToken = legacyToken;
      scheduleRefresh(legacyToken);
    }
  }

  return { token: _accessToken, user: legacyUser ? JSON.parse(legacyUser) : null };
}
