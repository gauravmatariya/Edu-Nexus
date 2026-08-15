/**
 * ChatService.js — AI Copilot Chat Service
 *
 * Handles all communication with the Node.js /api/chat/message endpoint,
 * which proxies to the Python AI backend (Groq → OpenRouter fallback).
 */

const BACKEND_URL = process.env.REACT_APP_API_URL || "";

export class ChatService {
  /**
   * Send a message to the AI copilot and get a response.
   * @param {string} message - User's message text
   * @param {object} context - Workspace context (role, department, etc.)
   * @param {string|null} sessionId - Existing session ID (or null for new)
   * @returns {Promise<{ text: string, sessionId: string }>}
   */
  static async sendMessage(message, context = {}, sessionId = null) {
    const token = localStorage.getItem("auth_token");
    if (!token) {
      throw new Error("Not authenticated");
    }

    const payload = {
      message,
      sessionId: sessionId || null,
      workspaceContext: context,
    };

    const response = await fetch(`${BACKEND_URL}/api/chat/message`, {
      method: "POST",
      headers: {
        "Content-Type":  "application/json",
        Authorization:   `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error("Session expired. Please log in again.");
      }
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error || `AI Engine error (${response.status})`);
    }

    const data = await response.json();

    return {
      text:      data?.message?.content || data?.response || "No response received.",
      sessionId: data?.session_id || sessionId,
    };
  }

  /**
   * Generate context-aware suggestions for the copilot welcome state.
   * Falls back gracefully if the backend is unavailable.
   */
  static async fetchSuggestions(context = {}) {
    try {
      const token = localStorage.getItem("auth_token");
      const response = await fetch(`${BACKEND_URL}/api/suggestions`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return [];
      const data = await response.json();
      return data?.suggestions || [];
    } catch {
      return [];
    }
  }

  /**
   * Get the current copilot/AI status from the backend.
   */
  static async getStatus() {
    try {
      const token = localStorage.getItem("auth_token");
      const response = await fetch(`${BACKEND_URL}/api/copilot/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return { healthy: false };
      const data = await response.json();
      return {
        healthy:  data?.status === "ok" || data?.success,
        provider: data?.provider || "AI",
        model:    data?.model || null,
      };
    } catch {
      return { healthy: false };
    }
  }
}

export default ChatService;
