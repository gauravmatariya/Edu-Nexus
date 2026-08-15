/**
 * hooks/useSSE.js — Server-Sent Events hook for real-time sync.
 *
 * Connects to /api/sse/events with the user's JWT.
 * Dispatches received events as window.CustomEvents so all views
 * can react without prop drilling.
 *
 * Usage:
 *   const { isConnected, lastEvent } = useSSE();
 *
 * Listen to events in any component:
 *   useEffect(() => {
 *     const handler = (e) => console.log(e.detail);
 *     window.addEventListener('sse:record_workflow_transition', handler);
 *     return () => window.removeEventListener('sse:record_workflow_transition', handler);
 *   }, []);
 */

import { useState, useEffect, useRef, useCallback } from "react";

const SSE_EVENTS = [
  "connected",
  "module_created",
  "module_updated",
  "module_deleted",
  "module_lifecycle_changed",
  "bundle_created",
  "bundle_updated",
  "bundle_deleted",
  "record_workflow_transition",
  "record_submitted",
  "record_approved",
  "record_rejected",
  "record_published",
  "record_archived",
];

const MAX_BACKOFF_MS = 30_000;
const INITIAL_BACKOFF_MS = 1_000;

export function useSSE() {
  const [isConnected, setIsConnected] = useState(false);
  const [lastEvent,   setLastEvent]   = useState(null);
  const esRef         = useRef(null);
  const backoffRef    = useRef(INITIAL_BACKOFF_MS);
  const mountedRef    = useRef(true);
  const retryRef      = useRef(null);

  const getToken = useCallback(() => {
    return localStorage.getItem("auth_token") || sessionStorage.getItem("auth_token") || "";
  }, []);

  const connect = useCallback(() => {
    const token = getToken();
    if (!token) return;

    const apiBase = import.meta.env?.VITE_API_URL || "http://localhost:5000";
    const url     = `${apiBase}/api/sse/events?token=${encodeURIComponent(token)}`;

    try {
      const es = new EventSource(url);
      esRef.current = es;

      es.addEventListener("connected", () => {
        if (!mountedRef.current) return;
        setIsConnected(true);
        backoffRef.current = INITIAL_BACKOFF_MS;
      });

      for (const eventName of SSE_EVENTS) {
        es.addEventListener(eventName, (event) => {
          if (!mountedRef.current) return;
          try {
            const data = JSON.parse(event.data);
            setLastEvent({ type: eventName, data, timestamp: new Date() });
            // Dispatch as window CustomEvent so any component can react
            window.dispatchEvent(new CustomEvent(`sse:${eventName}`, { detail: data }));
          } catch (_) {}
        });
      }

      es.onerror = () => {
        if (!mountedRef.current) return;
        es.close();
        esRef.current = null;
        setIsConnected(false);

        // Exponential backoff reconnect
        const delay = Math.min(backoffRef.current, MAX_BACKOFF_MS);
        backoffRef.current = Math.min(backoffRef.current * 2, MAX_BACKOFF_MS);
        retryRef.current = setTimeout(() => {
          if (mountedRef.current) connect();
        }, delay);
      };
    } catch (err) {
      console.warn("[useSSE] EventSource failed:", err.message);
    }
  }, [getToken]);

  useEffect(() => {
    mountedRef.current = true;
    connect();

    return () => {
      mountedRef.current = false;
      clearTimeout(retryRef.current);
      esRef.current?.close();
      esRef.current = null;
    };
  }, [connect]);

  return { isConnected, lastEvent };
}
