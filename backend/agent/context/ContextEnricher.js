/**
 * agent/context/ContextEnricher.js — Lightweight Context Enrichment
 *
 * Optionally fills NULL fields in a ContextSnapshot via cheap DB reads.
 * Always non-blocking — failures are caught and logged, never thrown.
 * All DB results are cached to prevent per-request DB pressure.
 *
 * Enriches:
 *   user.name        — from User model (by userId), cached 5 min
 *   user.displayName — from user.name (once resolved)
 *   user.email       — from User model (by userId), cached 5 min
 *   location.academicYear — from InstitutionConfig (by instituteName), cached 30 min
 *
 * NEVER enriches from body input.
 * NEVER overrides JWT-derived identity fields.
 *
 * Performance contract:
 *   - Cache hit:  0 DB reads, ~0ms
 *   - Cache miss: max 2 DB queries, non-blocking
 *   - Total enrichment overhead target: < 10ms on cache hit
 */

"use strict";

const NodeCache = require("node-cache");
const logger    = require("../../utils/logger");
const { CONTEXT_SOURCE } = require("./ContextBuilder");

// ── Caches ─────────────────────────────────────────────────────────────────
// User profile cache: 5-minute TTL (names/emails rarely change)
const _userCache = new NodeCache({ stdTTL: 5 * 60, checkperiod: 60 });

// Institution config cache: 30-minute TTL (academic year changes once a year)
const _instCache = new NodeCache({ stdTTL: 30 * 60, checkperiod: 120 });

// ── Model lazy-requires (avoid circular dependency issues) ──────────────────
function getUserModel() {
  return require("../../models/User").User;
}
function getInstModel() {
  return require("../../models/InstitutionConfig");
}

// ─────────────────────────────────────────────────────────────────────────────
// ContextEnricher
// ─────────────────────────────────────────────────────────────────────────────
class ContextEnricher {
  /**
   * Enrich a ContextSnapshot (or AgentContext) with DB-derived information.
   *
   * Mutates the context in-place for null fields only.
   * If context was frozen (ContextSnapshot), creates an enriched copy instead.
   *
   * @param {object} context — ContextSnapshot or AgentContext
   * @returns {Promise<object>} — enriched context (same object or unfrozen copy)
   */
  static async enrich(context) {
    // If frozen (ContextSnapshot), work on a mutable copy
    const ctx = Object.isFrozen(context)
      ? _thaw(context)
      : context;

    try {
      const enrichments = await Promise.allSettled([
        ContextEnricher._enrichUserProfile(ctx),
        ContextEnricher._enrichAcademicYear(ctx),
      ]);

      // Log any silent failures
      for (const r of enrichments) {
        if (r.status === "rejected") {
          logger.warn("[ContextEnricher] Enrichment step failed (non-fatal)", {
            error: r.reason?.message,
          });
        }
      }
    } catch (err) {
      // Never throw — enrichment is best-effort
      logger.warn("[ContextEnricher] Enrichment failed silently", { error: err.message });
    }

    return ctx;
  }

  /**
   * Enrich user.name and user.email from the User model.
   * Only fires a DB read if user.name is null.
   */
  static async _enrichUserProfile(ctx) {
    if (!ctx.user?.id)   return;
    if (ctx.user.name)   return;  // Already known — skip

    const userId = ctx.user.id;
    const cacheKey = `user:${userId}`;

    let profile = _userCache.get(cacheKey);

    if (!profile) {
      // DB read — select only non-sensitive fields
      const User = getUserModel();
      const doc  = await User.findOne(
        { userId },
        { name: 1, email: 1, department: 1, _id: 0 }
      ).lean().exec();

      profile = doc
        ? { name: doc.name || null, email: doc.email || null }
        : { name: null, email: null };

      _userCache.set(cacheKey, profile);
    }

    if (profile.name)  {
      ctx.user.name        = profile.name;
      ctx.user.displayName = profile.name;
      if (ctx.contextSources) ctx.contextSources.userName = CONTEXT_SOURCE.DB_CACHE;
    }
    if (profile.email) {
      ctx.user.email = profile.email;
      if (ctx.contextSources) ctx.contextSources.userEmail = CONTEXT_SOURCE.DB_CACHE;
    }
  }

  /**
   * Enrich location.academicYear from InstitutionConfig.
   * Only fires a DB read if academicYear is null.
   */
  static async _enrichAcademicYear(ctx) {
    if (!ctx.location)              return;
    if (ctx.location.academicYear)  return;  // Already known — skip
    if (!ctx.user?.instituteId)     return;  // No institute to query

    const instKey = `inst:${ctx.user.instituteId}`;
    let   cached  = _instCache.get(instKey);

    if (cached === undefined) {
      try {
        const InstitutionConfig = getInstModel();
        const doc = await InstitutionConfig.findOne(
          { institutionId: ctx.user.instituteId.toLowerCase() },
          { "academicCalendar.currentYear": 1, displayName: 1, _id: 0 }
        ).lean().exec();

        cached = {
          currentYear:   doc?.academicCalendar?.currentYear || null,
          instituteName: doc?.displayName || null,
        };
      } catch {
        cached = { currentYear: null, instituteName: null };
      }
      _instCache.set(instKey, cached);
    }

    if (cached.currentYear) {
      ctx.location.academicYear = cached.currentYear;
      if (ctx.contextStatus)  ctx.contextStatus.academicYear  = "KNOWN";
      if (ctx.contextSources) ctx.contextSources.academicYear = CONTEXT_SOURCE.DB_CACHE;
    }
  }

  /**
   * Invalidate cached profile for a user (call after profile changes).
   */
  static invalidateUser(userId) {
    if (userId) _userCache.del(`user:${userId}`);
  }

  /**
   * Invalidate cached institution config (call after academic year changes).
   */
  static invalidateInstitution(instituteName) {
    if (instituteName) _instCache.del(`inst:${instituteName}`);
  }

  /**
   * Cache statistics — for diagnostic endpoint.
   */
  static stats() {
    return {
      userCache:  { keys: _userCache.keys().length, hits: _userCache.getStats().hits, misses: _userCache.getStats().misses },
      instCache:  { keys: _instCache.keys().length, hits: _instCache.getStats().hits, misses: _instCache.getStats().misses },
    };
  }
}

// ── Helper: unfreeze a frozen object for mutation ─────────────────────────
function _thaw(frozen) {
  const copy = { ...frozen };
  if (frozen.user)     copy.user     = { ...frozen.user };
  if (frozen.location) copy.location = { ...frozen.location };
  if (frozen.task)     copy.task     = { ...frozen.task };
  if (frozen.contextSources) copy.contextSources = { ...frozen.contextSources };
  if (frozen.contextStatus)  copy.contextStatus  = { ...frozen.contextStatus };
  return copy;
}

module.exports = { ContextEnricher };
