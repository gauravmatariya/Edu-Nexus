/**
 * frontend/src/components/common/ServiceStatusBanner.jsx
 *
 * Shows a non-intrusive banner when the AI backend circuit breaker is OPEN.
 * Auto-dismisses when service recovers. Polls /health every 30s.
 * Reads Retry-After header from 503 responses to show estimated recovery time.
 *
 * Usage: Mount once at the top of App.jsx — it manages its own visibility.
 */

import React, { useState, useEffect, useCallback } from 'react';
import './ServiceStatusBanner.css';

const POLL_INTERVAL_MS  = 30_000;
const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://localhost:5000';

export default function ServiceStatusBanner() {
  const [visible, setVisible]       = useState(false);
  const [dismissed, setDismissed]   = useState(false);
  const [retryAfter, setRetryAfter] = useState(null);
  const [countdown, setCountdown]   = useState(null);

  // Check AI backend health
  const checkHealth = useCallback(async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/ready`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        // Service recovered
        setVisible(false);
        setDismissed(false);
        setRetryAfter(null);
      }
    } catch {
      // Health check itself failed — backend may be down
    }
  }, []);

  // Listen for 503 events dispatched by api.js interceptor
  useEffect(() => {
    const handler = (event) => {
      const { retryAfter: ra } = event.detail || {};
      setRetryAfter(ra || null);
      setVisible(true);
      setDismissed(false);

      // Start countdown
      if (ra) {
        setCountdown(ra);
      }
    };

    window.addEventListener('edunexus:service_unavailable', handler);
    return () => window.removeEventListener('edunexus:service_unavailable', handler);
  }, []);

  // Countdown timer
  useEffect(() => {
    if (countdown === null || countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) { clearInterval(timer); return 0; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  // Poll health endpoint when banner is visible
  useEffect(() => {
    if (!visible) return;
    const interval = setInterval(checkHealth, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [visible, checkHealth]);

  if (!visible || dismissed) return null;

  return (
    <div className="service-status-banner" role="alert" aria-live="polite">
      <div className="ssb-content">
        <span className="ssb-icon">⚠️</span>
        <span className="ssb-message">
          AI services are temporarily unavailable.
          {countdown !== null && countdown > 0 && (
            <span className="ssb-countdown"> Retrying in {countdown}s…</span>
          )}
          {countdown === 0 && (
            <span className="ssb-recovery"> Attempting to reconnect…</span>
          )}
        </span>
        <button
          className="ssb-dismiss"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss service status banner"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
