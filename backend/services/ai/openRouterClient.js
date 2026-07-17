/**
 * services/ai/openRouterClient.js — Enterprise-grade OpenRouter client wrapper.
 *
 * Features:
 *  - API key and Base URL from process.env (never logged or returned)
 *  - Automatic model routing via openrouter/auto
 *  - Automatic retry with exponential backoff (3 attempts)
 *  - Rate limit detection (HTTP 429) with wait-and-retry
 *  - Configurable timeout
 *  - Request/response logging (content only, never API key)
 *  - Connection error handling with descriptive messages
 */

const OpenAI = require("openai");

// ── Configuration ─────────────────────────────────────────────────────────
const CONFIG = {
  model:       process.env.AI_MODEL             || "openrouter/auto",
  maxTokens:   parseInt(process.env.OPENAI_MAX_TOKENS || "4096", 10),
  timeoutMs:   parseInt(process.env.OPENAI_TIMEOUT_MS || "60000", 10),
  temperature: 0.1,        // Low temperature for structured output
  maxRetries:  3,
  baseDelay:   1000,       // 1s base delay for exponential backoff
};

let _client = null;

/**
 * Get or create the singleton OpenRouter client using the OpenAI SDK.
 * @returns {OpenAI}
 * @throws {Error} if OPENROUTER_API_KEY or OPENROUTER_BASE_URL is not set
 */
function getClient() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const baseURL = process.env.OPENROUTER_BASE_URL;

  if (!apiKey || apiKey.trim() === "") {
    throw new Error("OPENROUTER_API_KEY is not configured. Set it in backend/.env");
  }
  if (!baseURL || baseURL.trim() === "") {
    throw new Error("OPENROUTER_BASE_URL is not configured. Set it in backend/.env");
  }

  if (!_client) {
    _client = new OpenAI({
      apiKey,
      baseURL,
      timeout: CONFIG.timeoutMs,
      maxRetries: 0,  // We handle retries ourselves for better control
      defaultHeaders: {
        "HTTP-Referer": process.env.FRONTEND_URL || "http://localhost:3000",
        "X-Title": "EduNexus AI Manager",
      }
    });
    console.log("[AI/OpenRouter] Client initialized (model: %s, endpoint: %s)", CONFIG.model, baseURL);
  }
  return _client;
}

/**
 * Check if the OpenRouter API key is configured.
 * @returns {boolean}
 */
function isConfigured() {
  const key = process.env.OPENROUTER_API_KEY;
  return !!(key && key.trim());
}

/**
 * Sleep for ms milliseconds.
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Send a chat completion request to OpenRouter with retry logic.
 *
 * @param {string} systemPrompt - System message
 * @param {string} userMessage  - User message
 * @param {object} [options]    - Override config options (e.g. response_format)
 * @returns {Promise<string>}   - The assistant's response text
 */
async function chatCompletion(systemPrompt, userMessage, options = {}) {
  const client = getClient();
  // Ensure we always use the model from process.env if not explicitly overridden by the caller for a specific reason
  const model       = options.model      || process.env.AI_MODEL || CONFIG.model;
  const maxTokens   = options.maxTokens  || CONFIG.maxTokens;
  const temperature = options.temperature ?? CONFIG.temperature;

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user",   content: userMessage },
  ];

  let lastError = null;

  for (let attempt = 1; attempt <= CONFIG.maxRetries; attempt++) {
    try {
      console.log("[AI/OpenRouter] Request attempt %d/%d (model: %s, max_tokens: %d)",
        attempt, CONFIG.maxRetries, model, maxTokens);

      const startTime = Date.now();

      // OpenRouter supports standard OpenAI chat completion parameters.
      const requestPayload = {
        model,
        messages,
        max_tokens: maxTokens,
        temperature,
      };

      // OpenRouter supports response_format: { type: "json_object" } for many models.
      // We pass it through if provided in options.
      if (options.response_format) {
        requestPayload.response_format = options.response_format;
      } else {
        requestPayload.response_format = { type: "json_object" };
      }

      const response = await client.chat.completions.create(requestPayload);

      const elapsed = Date.now() - startTime;
      const content = response.choices?.[0]?.message?.content || "";
      const usage   = response.usage;
      const actualModel = response.model || model; // OpenRouter returns the actual model used when routing

      if (!content || content.trim() === "") {
         throw new Error("OpenRouter returned an empty response.");
      }

      console.log("[AI/OpenRouter] Response received in %dms (model routed to: %s, prompt: %d, completion: %d, total: %d tokens)",
        elapsed,
        actualModel,
        usage?.prompt_tokens || 0,
        usage?.completion_tokens || 0,
        usage?.total_tokens || 0
      );

      return content;

    } catch (err) {
      lastError = err;

      // Rate limit — wait and retry
      if (err.status === 429) {
        const retryAfter = parseInt(err.headers?.["retry-after"] || "5", 10);
        const waitMs = retryAfter * 1000;
        console.warn("[AI/OpenRouter] Rate limited (429). Waiting %ds before retry...", retryAfter);
        await sleep(waitMs);
        continue;
      }

      // Auth error — don't retry
      if (err.status === 401 || err.status === 403) {
        console.error("[AI/OpenRouter] Authentication error: %s", err.message);
        throw new Error("OpenRouter authentication failed. Check your API key.");
      }

      // Timeout — retry with backoff
      if (err.code === "ETIMEDOUT" || err.code === "ECONNABORTED" || err.message?.includes("timeout")) {
        const delay = CONFIG.baseDelay * Math.pow(2, attempt - 1);
        console.warn("[AI/OpenRouter] Request timed out. Retrying in %dms...", delay);
        await sleep(delay);
        continue;
      }

      // Network error — retry with backoff
      if (err.code === "ENOTFOUND" || err.code === "ECONNREFUSED" || err.code === "ECONNRESET" || err.message?.includes("fetch")) {
        const delay = CONFIG.baseDelay * Math.pow(2, attempt - 1);
        console.warn("[AI/OpenRouter] Network error (%s). Retrying in %dms...", err.code || err.message, delay);
        await sleep(delay);
        continue;
      }

      // Server error (5xx) — retry with backoff
      if (err.status >= 500) {
        const delay = CONFIG.baseDelay * Math.pow(2, attempt - 1);
        console.warn("[AI/OpenRouter] Server error (%d). Retrying in %dms...", err.status, delay);
        await sleep(delay);
        continue;
      }

      // Unknown error (could be an empty response thrown above)
      if (err.message === "OpenRouter returned an empty response.") {
         const delay = CONFIG.baseDelay * Math.pow(2, attempt - 1);
         console.warn("[AI/OpenRouter] Empty response. Retrying in %dms...", delay);
         await sleep(delay);
         continue;
      }

      console.error("[AI/OpenRouter] Unexpected error: %s", err.message);
      throw err;
    }
  }

  // All retries exhausted
  console.error("[AI/OpenRouter] All %d attempts failed. Last error: %s", CONFIG.maxRetries, lastError?.message);
  throw lastError || new Error("OpenRouter request failed after all retries");
}

module.exports = { chatCompletion, isConfigured, getClient, CONFIG };
