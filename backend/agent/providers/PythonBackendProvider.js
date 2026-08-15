/**
 * agent/providers/PythonBackendProvider.js — Python AI Backend Provider
 *
 * Wraps the existing Node.js → Python AI backend proxy.
 * This is the PRIMARY provider, preserving all existing behavior.
 *
 * The existing chat.js route proxied directly to Python.
 * This provider does the same thing, but through the AIProvider interface
 * so ProviderRouter can manage fallback and circuit breaking.
 */

"use strict";

const axios       = require("axios");
const { AIProvider } = require("./AIProvider");
const { AgentErrors } = require("../errors/AgentErrors");

const PYTHON_AI_URL = process.env.PYTHON_AI_URL || "http://127.0.0.1:8000/api/v1";
const CHAT_AI_URL   = `${PYTHON_AI_URL}/chat`;

class PythonBackendProvider extends AIProvider {
  constructor(options = {}) {
    super("python_backend", {
      model:   options.model   || "default",
      timeout: options.timeout || 30000,
    });

    this.capabilities = {
      generate:           true,
      stream:             true,   // Python backend supports SSE streaming
      generateStructured: false,
      toolCalling:        false,
    };
  }

  /**
   * Generate a response via the Python AI backend.
   *
   * @param {object} params
   * @param {Array}  params.messages         — Conversation history
   * @param {object} [params.agentContext]   — AgentContext (for Python payload enrichment)
   * @returns {Promise<{ text, sessionId?, usage? }>}
   */
  async generate(params) {
    const { messages, agentContext } = params;

    // Reconstruct the message string from the last user message
    const lastUserMsg = [...messages].reverse().find(m => m.role === "user");
    const messageText = lastUserMsg?.content || "";

    const payload = {
      session_id: agentContext?.conversationId || null,
      message:    messageText,
      context: {
        user_id:         agentContext?.user?.id           || "unknown",
        institute_id:    agentContext?.user?.instituteId  || "",
        role:            agentContext?.user?.role         || "unknown",
        department:      agentContext?.user?.departmentId || null,
        workspace_state: agentContext?.location           || null,
        // History for Python backend
        conversation_history: messages.slice(-10).map(m => ({
          role:    m.role,
          content: m.content,
        })),
      },
    };

    try {
      const response = await axios.post(`${CHAT_AI_URL}/message`, payload, {
        headers:  { "x-api-key": process.env.AI_ENGINE_API_KEY },
        timeout:  this.timeout,
      });

      const data = response.data;

      // Normalize the Python backend response format
      const text =
        data?.message?.content ||
        data?.response         ||
        data?.content          ||
        "";

      return {
        text,
        sessionId: data?.session_id || agentContext?.conversationId || null,
        sources:   data?.message?.sources || data?.sources || [],
        model:     data?.model || "python-backend",
        usage:     data?.usage || null,
        rawData:   data,  // Preserve for backward-compat response shape
      };
    } catch (err) {
      this._rethrow(err);
    }
  }

  /**
   * Health check — is the Python backend reachable?
   */
  async healthCheck() {
    try {
      const res = await axios.get(`${PYTHON_AI_URL}/status`, {
        headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
        timeout: 5000,
      });
      return res.status === 200;
    } catch {
      return false;
    }
  }

  _rethrow(err) {
    const isOffline =
      err.code === "ECONNREFUSED" ||
      err.code === "ETIMEDOUT"    ||
      !err.response;

    if (isOffline) {
      throw AgentErrors.providerDown(
        `Python AI backend unreachable: ${err.message}`
      );
    }
    if (err.code === "ECONNABORTED") {
      throw AgentErrors.timeout(
        `Python AI backend timeout after ${this.timeout}ms`
      );
    }
    throw AgentErrors.create(
      AgentErrors.codes.AI_PROVIDER_ERROR,
      `Python AI backend error ${err.response?.status}: ${err.message}`
    );
  }
}

module.exports = { PythonBackendProvider };
