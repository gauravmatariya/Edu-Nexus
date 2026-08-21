/**
 * models/AgentSession.js — MongoDB model for agent conversation sessions.
 *
 * Stores per-user conversation history and session metadata.
 *
 * Step 9 additions:
 *   - conversationTitle: auto-derived from first user message (for UX)
 *   - messageCount:      total messages ever appended (for audit)
 *   - lastSummarizedAtCount: message count at the time of last summarization
 *     (used by ConversationSummarizer to determine when to re-summarize)
 *
 * SECURITY: All queries MUST include userId to prevent cross-user data access.
 * The repository never loads a session without verifying ownership.
 */

"use strict";

const mongoose = require("mongoose");
const { Schema } = mongoose;

// ── Message sub-schema ────────────────────────────────────────────────────
const messageSchema = new Schema(
  {
    role:      { type: String, enum: ["user", "assistant", "system"], required: true },
    content:   { type: String, required: true, maxlength: 32000 },
    timestamp: { type: Date, default: Date.now },
    // Optional metadata for future steps (tool calls, sources, etc.)
    sources:   { type: [String], default: [] },
    intent:    { type: String, default: null },
    requestId: { type: String, default: null },
  },
  { _id: false }
);

// ── Main schema ───────────────────────────────────────────────────────────
const agentSessionSchema = new Schema(
  {
    // ── Ownership (REQUIRED for isolation queries) ────────────────────────
    userId:      { type: String, required: true, index: true },
    instituteId: { type: String, default: "", index: true },  // optional — super_admin may have no institute
    role:        { type: String, required: true },


    // ── Conversation identity ─────────────────────────────────────────────
    conversationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },

    // ── Conversation messages (bounded) ───────────────────────────────────
    messages: {
      type:    [messageSchema],
      default: [],
    },

    // ── Summary (for long conversations — compress older messages) ────────
    summary: { type: String, default: null },

    // ── Metadata ──────────────────────────────────────────────────────────
    title:     { type: String, default: null },  // Auto-generated from first message
    isActive:  { type: Boolean, default: true },
    expiresAt: {
      type:    Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
      index:   { expireAfterSeconds: 0 }, // MongoDB TTL index
    },

    // ── Telemetry ─────────────────────────────────────────────────────────
    totalRequests:     { type: Number, default: 0 },
    lastRequestAt:     { type: Date,   default: null },
    lastRequestId:     { type: String, default: null },

    // ── Step 9: Personal Memory Support ───────────────────────────────────
    // Auto-derived title from first user message (first 80 chars)
    conversationTitle:  { type: String, default: null, maxlength: 120 },
    // Total messages ever appended (for audit — not same as messages.length)
    messageCount:       { type: Number, default: 0 },
    // Message count at time of last summarization
    // ConversationSummarizer uses: if (messageCount - lastSummarizedAtCount >= threshold) → summarize
    lastSummarizedAtCount: { type: Number, default: 0 },
  },
  {
    timestamps: true,  // createdAt, updatedAt
    collection: "agent_sessions",
  }
);

// ── Compound indexes for efficient queries ────────────────────────────────
agentSessionSchema.index({ userId: 1, conversationId: 1 });  // Ownership + conversation
agentSessionSchema.index({ userId: 1, updatedAt: -1 });      // Recent conversations per user
agentSessionSchema.index({ instituteId: 1, updatedAt: -1 }); // Admin: conversations per institute

// ── Instance methods ──────────────────────────────────────────────────────
agentSessionSchema.methods.appendMessage = function(role, content, meta = {}) {
  const MAX_MESSAGES = parseInt(process.env.AGENT_MAX_HISTORY_MESSAGES, 10) || 50;

  this.messages.push({
    role,
    content: content.slice(0, 32000),  // Hard cap to prevent abuse
    timestamp: new Date(),
    sources:   meta.sources   || [],
    intent:    meta.intent    || null,
    requestId: meta.requestId || null,
  });

  // Keep only the last MAX_MESSAGES (sliding window)
  if (this.messages.length > MAX_MESSAGES) {
    this.messages = this.messages.slice(-MAX_MESSAGES);
  }

  // Step 9: Track cumulative message count (for summarization trigger)
  this.messageCount  = (this.messageCount || 0) + 1;
  this.totalRequests = (this.totalRequests || 0) + (role === "user" ? 1 : 0);
  this.lastRequestAt = new Date();
  if (meta.requestId) this.lastRequestId = meta.requestId;

  // Step 9: Auto-derive conversation title from first user message
  if (role === "user" && !this.conversationTitle && content) {
    this.conversationTitle = content.slice(0, 80).trim();
  }

  return this;
};

agentSessionSchema.methods.getRecentMessages = function(limit) {
  const n = limit || parseInt(process.env.AGENT_MAX_HISTORY_MESSAGES, 10) || 20;
  return this.messages.slice(-n);
};

// ── Static methods ────────────────────────────────────────────────────────

/**
 * Load a session with ownership verification.
 * ALWAYS call this method — never find by conversationId alone.
 *
 * @param {string} conversationId
 * @param {string} userId — MUST be the authenticated user's ID
 * @returns {Document|null}
 */
agentSessionSchema.statics.findOwned = async function(conversationId, userId) {
  if (!conversationId || !userId) return null;
  return this.findOne({ conversationId, userId });
};

/**
 * Get or create a session for a user.
 * If conversationId is provided, verifies ownership.
 * If conversationId is null/undefined, creates a new session.
 *
 * @param {string} conversationId — may be null (new conversation)
 * @param {object} userContext    — { id, role, instituteId }
 * @returns {Document}
 */
agentSessionSchema.statics.getOrCreate = async function(conversationId, userContext) {
  const { id: userId, role, instituteId } = userContext;

  if (conversationId) {
    // Load with ownership check
    const existing = await this.findOwned(conversationId, userId);
    if (existing) {
      existing.isActive = true;
      return existing;
    }
    // conversationId provided but not found / not owned — create new
  }

  // Create new conversation session
  const { randomUUID } = require("crypto");
  const newConvId = randomUUID();

  const session = new this({
    userId,
    role,
    instituteId:    instituteId || "",
    conversationId: newConvId,
    messages:       [],
  });

  return session;
};

module.exports = mongoose.model("AgentSession", agentSessionSchema);
