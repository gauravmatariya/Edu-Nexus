/**
 * agent/providers/GroqDirectProvider.js — Server-Side Groq Provider
 *
 * Calls the Groq API directly from the Node.js server.
 * This is the SERVER-SIDE fallback (NOT the browser-side fallback in IntelligenceChat.jsx).
 *
 * Used when:
 *   1. Python backend is offline
 *   2. Python backend fails after retries
 *
 * SECURITY: The Groq API key is read from the server environment only.
 * It is NEVER sent to the client.
 */

"use strict";

const axios          = require("axios");
const { AIProvider } = require("./AIProvider");
const { AgentErrors } = require("../errors/AgentErrors");

const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

// ── System prompt for Groq fallback ───────────────────────────────────────
const DEFAULT_SYSTEM_PROMPT = `You are EduNexus Copilot, an intelligent AI assistant for the EduNexus institutional management platform.
You help administrators, faculty and staff with:
- Accreditation readiness (NAAC, NIRF, NBA frameworks)
- Document management and workflow guidance
- Module and form completion advice
- Institutional data analysis
- Academic process optimization

Be concise, professional, and helpful. Respond in the same language the user writes in.`;

class GroqDirectProvider extends AIProvider {
  constructor(options = {}) {
    super("groq", {
      model:   options.model   || process.env.AI_PRIMARY_MODEL || "llama3-70b-8192",
      timeout: options.timeout || 30000,
    });

    // Server-side API key — NEVER exposed to client
    this._apiKey = process.env.GROQ_API_KEY || null;

    this.capabilities = {
      generate:           true,
      stream:             false,  // Can be enabled later
      generateStructured: true,   // Groq supports JSON mode
      toolCalling:        false,  // Future
    };
  }

  /**
   * Generate a response via Groq API.
   *
   * @param {object} params
   * @param {Array}  params.messages      — [{ role, content }]
   * @param {string} [params.systemPrompt]
   * @returns {Promise<{ text, model, usage }>}
   */
  async generate(params) {
    if (!this._apiKey) {
      throw AgentErrors.providerDown(
        "GroqDirectProvider: GROQ_API_KEY not configured in server environment"
      );
    }

    const { messages, systemPrompt } = params;

    // Build the messages array with system prompt
    const groqMessages = [];

    // Add system prompt (from params or default)
    const sysPrompt = systemPrompt || DEFAULT_SYSTEM_PROMPT;
    groqMessages.push({ role: "system", content: sysPrompt });

    // Add conversation messages (bounded)
    const maxHistory = parseInt(process.env.AGENT_MAX_HISTORY_MESSAGES, 10) || 20;
    const bounded = messages.slice(-maxHistory);
    for (const m of bounded) {
      if (m.role === "system") continue; // Don't duplicate system messages
      groqMessages.push({ role: m.role, content: m.content });
    }

    try {
      const response = await axios.post(
        GROQ_API_URL,
        {
          model:       this.model,
          messages:    groqMessages,
          max_tokens:  parseInt(process.env.AGENT_MAX_TOKENS, 10) || 1024,
          temperature: 0.7,
        },
        {
          headers: {
            "Authorization": `Bearer ${this._apiKey}`,
            "Content-Type":  "application/json",
          },
          timeout: this.timeout,
        }
      );

      const choice = response.data?.choices?.[0];
      const text   = choice?.message?.content || "";

      return {
        text,
        sessionId: null, // Groq is stateless
        sources:   [],
        model:     response.data?.model || this.model,
        usage:     response.data?.usage || null,
      };
    } catch (err) {
      // If model not found, retry with smaller fast model
      if (err?.response?.status === 404 || err?.response?.data?.error?.message?.includes("does not exist")) {
        if (this.model !== "llama3-8b-8192") {
          this.model = "llama3-8b-8192";
          return this.generate(params);
        }
      }
      this._rethrow(err);
    }
  }

  /**
   * Generate structured (JSON) output.
   */
  async generateStructured(params) {
    if (!this._apiKey) {
      throw AgentErrors.providerDown("GroqDirectProvider: GROQ_API_KEY not configured");
    }

    const { messages, system } = params;

    const groqMessages = [
      { role: "system", content: system || "Return only valid JSON. No markdown, no explanation." },
      ...messages.slice(-5),
    ];

    try {
      const response = await axios.post(
        GROQ_API_URL,
        {
          model:            this.model,
          messages:         groqMessages,
          response_format:  { type: "json_object" },
          max_tokens:       1500,
          temperature:      0.1,
        },
        {
          headers: {
            "Authorization": `Bearer ${this._apiKey}`,
            "Content-Type":  "application/json",
          },
          timeout: 15000,
        }
      );

      const text = response.data?.choices?.[0]?.message?.content || "{}";
      let data   = {};
      try { data = JSON.parse(text); } catch { data = {}; }

      return { data, text };
    } catch (err) {
      this._rethrow(err);
    }
  }

  /**
   * Health check — does the key work?
   */
  async healthCheck() {
    return !!this._apiKey;  // If key is set, assume healthy (avoid wasting API calls)
  }

  _rethrow(err) {
    if (!err.response) {
      throw AgentErrors.providerDown(`Groq unreachable: ${err.message}`);
    }
    if (err.response?.status === 429) {
      throw AgentErrors.create(
        AgentErrors.codes.AI_PROVIDER_ERROR,
        "Groq rate limit exceeded"
      );
    }
    if (err.response?.status === 401) {
      throw AgentErrors.create(
        AgentErrors.codes.AI_PROVIDER_ERROR,
        "Groq authentication failed — check GROQ_API_KEY"
      );
    }
    throw AgentErrors.create(
      AgentErrors.codes.AI_PROVIDER_ERROR,
      `Groq error ${err.response?.status}: ${err.message}`
    );
  }
}

module.exports = { GroqDirectProvider };
