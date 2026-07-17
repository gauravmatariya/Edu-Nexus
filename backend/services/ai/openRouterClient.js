/**
 * services/ai/openRouterClient.js — Enterprise-grade OpenRouter client wrapper.
 *
 * Features:
 *  - API key and Base URL from process.env (never logged or returned)
 *  - Strict model enforcement via AI_MODEL in process.env
 *  - Automatic retry with exponential backoff (3 attempts)
 *  - Rate limit detection (HTTP 429) with wait-and-retry
 *  - Configurable timeout
 *  - Request/response logging (content only, never API key)
 *  - Connection error handling with descriptive messages
 */

const OpenAI = require("openai");

// ── Configuration ─────────────────────────────────────────────────────────
const CONFIG = {
  model:       process.env.AI_MODEL || "google/gemini-2.0-flash-001",
  maxTokens:   parseInt(process.env.OPENAI_MAX_TOKENS || "16384", 10),
  timeoutMs:   parseInt(process.env.OPENAI_TIMEOUT_MS || "120000", 10),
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
  const baseURL = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1";

  if (!apiKey || apiKey.trim() === "") {
    throw new Error("OPENROUTER_API_KEY is not configured. Set it in backend/.env");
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
    console.log("[AI/OpenRouter] Client initialized (endpoint: %s)", baseURL);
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

function buildUserContent(userMessage, attachments = []) {
  if (!attachments.length) return userMessage;

  const content = [{ type: "text", text: userMessage }];
  for (const attachment of attachments) {
    if (!attachment || !attachment.data) continue;
    const dataUrl = `data:${attachment.mimeType};base64,${attachment.data.toString("base64")}`;

    if (attachment.kind === "image") {
      content.push({
        type: "image_url",
        image_url: { url: dataUrl },
      });
    } else if (attachment.kind === "pdf") {
      content.push({
        type: "file",
        file: {
          filename: attachment.fileName || "document.pdf",
          file_data: dataUrl,
        },
      });
    }
  }

  return content;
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
  const primaryModel = process.env.AI_MODEL || CONFIG.model;
  const fallbackModels = (process.env.AI_MODEL_FALLBACK || process.env.AI_MODEL_FALLBACKS || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  
  if (!primaryModel) {
    throw new Error("AI_MODEL is not configured. Set it in backend/.env");
  }

  const modelsToTry = [primaryModel];
  for (const fallbackModel of fallbackModels) {
    if (fallbackModel !== primaryModel && !modelsToTry.includes(fallbackModel)) {
      modelsToTry.push(fallbackModel);
    }
  }

  let lastError = null;

  for (const model of modelsToTry) {
    const isRetry = model !== primaryModel;
    if (isRetry) {
      console.log("[AI/OpenRouter] ⚡ Primary model failed. Switching to fallback: %s", model);
    }

    for (let attempt = 1; attempt <= CONFIG.maxRetries; attempt++) {
      try {
        const maxTokens   = options.maxTokens  || CONFIG.maxTokens;
        const temperature = options.temperature ?? CONFIG.temperature;

        const messages = [
          { role: "system", content: systemPrompt },
          { role: "user",   content: buildUserContent(userMessage, options.attachments || []) },
        ];

        const requestTime = new Date();
        console.log("[%s] [AI/OpenRouter] Request attempt %d/%d (model: %s, max_tokens: %d)",
          requestTime.toISOString(), attempt, CONFIG.maxRetries, model, maxTokens);

        const requestPayload = {
          model,
          messages,
          max_tokens: maxTokens,
          temperature,
        };

        if (options.response_format) {
          requestPayload.response_format = options.response_format;
        } else {
          requestPayload.response_format = { type: "json_object" };
        }

        const response = await client.chat.completions.create(requestPayload);

        const responseTime = new Date();
        const elapsed = responseTime.getTime() - requestTime.getTime();
        const content = response.choices?.[0]?.message?.content || "";
        const usage   = response.usage;
        const actualModel = response.model || model; 

        if (!content || content.trim() === "") {
           throw new Error("OpenRouter returned an empty response.");
        }

        if (requestPayload.response_format?.type === "json_object") {
           try {
              JSON.parse(content);
           } catch (e) {
              throw new Error("Invalid JSON response.");
           }
        }

        console.log("[%s] [AI/OpenRouter] Response received in %dms | Model used: %s | Tokens: (prompt: %d, completion: %d, total: %d)",
          responseTime.toISOString(),
          elapsed,
          actualModel,
          usage?.prompt_tokens || 0,
          usage?.completion_tokens || 0,
          usage?.total_tokens || 0
        );

        return content;

      } catch (err) {
        lastError = err;
        
        const errorMsg = err.message || err.toString();
        console.error("[AI/OpenRouter] Error during attempt %d (model: %s): %s", attempt, model, errorMsg);

        // Auth error — don't retry, but DO try fallback
        if (err.status === 401 || err.status === 403) {
          console.warn("[AI/OpenRouter] Auth failed for model %s. Will try fallback if available.", model);
          break; // break inner loop, try next model
        }

        // If it's a config error, just throw immediately
        if (errorMsg.includes("AI_MODEL") || errorMsg.includes("OPENROUTER")) {
           throw err;
        }

        // Rate limit — wait and retry
        if (err.status === 429) {
          const retryAfter = parseInt(err.headers?.["retry-after"] || "5", 10);
          const waitMs = retryAfter * 1000;
          console.warn("[AI/OpenRouter] Rate limited (429). Waiting %ds before retry...", retryAfter);
          await sleep(waitMs);
          continue;
        }

        // Timeout — retry with backoff
        if (err.code === "ETIMEDOUT" || err.code === "ECONNABORTED" || errorMsg.toLowerCase().includes("timeout")) {
          const delay = CONFIG.baseDelay * Math.pow(2, attempt - 1);
          console.warn("[AI/OpenRouter] Request timed out. Retrying in %dms...", delay);
          await sleep(delay);
          continue;
        }

        // Network error — retry with backoff
        if (err.code === "ENOTFOUND" || err.code === "ECONNREFUSED" || err.code === "ECONNRESET" || errorMsg.includes("fetch")) {
          const delay = CONFIG.baseDelay * Math.pow(2, attempt - 1);
          console.warn("[AI/OpenRouter] Network error (%s). Retrying in %dms...", err.code || errorMsg, delay);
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

        // Empty response or Invalid JSON — retry with backoff
        if (errorMsg === "OpenRouter returned an empty response." || errorMsg === "Invalid JSON response.") {
           const delay = CONFIG.baseDelay * Math.pow(2, attempt - 1);
           console.warn("[AI/OpenRouter] %s Retrying in %dms...", errorMsg, delay);
           await sleep(delay);
           continue;
        }

        // Unknown error — break inner loop, try fallback
        break;
      }
    }
    // Inner retry loop exhausted for this model, try next model
  }

  // All models and retries exhausted
  console.error("[AI/OpenRouter] All models and retries exhausted. Last error: %s", lastError?.message);
  throw lastError || new Error("OpenRouter request failed after all retries");
}

module.exports = { chatCompletion, isConfigured, getClient, CONFIG };
