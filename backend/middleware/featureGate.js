/**
 * middleware/featureGate.js — Feature flag enforcement middleware.
 *
 * Usage:
 *   const { requireFeature } = require('./middleware/featureGate');
 *   router.get('/route', authenticateToken, requireFeature('advanced_analytics'), handler);
 *
 * Phase 11: Release Strategy
 */

const logger  = require("../utils/logger");
const { env } = require("../config/env");

/**
 * Middleware factory: blocks the route if the named feature flag is disabled
 * for the requesting user/institution.
 *
 * Behavior:
 *   - If flag not found → blocked (fail-safe: unknown flags are off)
 *   - If flag disabled globally → blocked
 *   - If user's institution is in enabledForInstitutions → allowed
 *   - If user's role is in enabledForRoles → allowed
 *   - If rolloutPercentage includes user → allowed
 *   - If globally enabled → allowed
 *
 * @param {string} flagName — The feature flag name (kebab-case or snake_case)
 * @param {object} [options]
 * @param {boolean} [options.softBlock=false] — If true, passes through but adds X-Feature-Disabled header
 * @param {boolean} [options.logDecision=true] — Log gate decisions
 */
function requireFeature(flagName, options = {}) {
  const { softBlock = false, logDecision = true } = options;

  return async (req, res, next) => {
    // Skip gate in test environment unless explicitly forced
    if (env.NODE_ENV === "test" && process.env.FEATURE_GATE_TEST !== "true") {
      return next();
    }

    try {
      const FeatureFlag = require("../models/FeatureFlag");
      const flag = await FeatureFlag.findOne({ name: flagName.toLowerCase() }).lean();

      if (!flag) {
        if (logDecision) {
          logger.debug("Feature gate: flag not found (denied)", {
            flag:     flagName,
            userId:   req.user?.userId,
            traceId:  req.traceId,
          });
        }

        if (softBlock) {
          res.setHeader("X-Feature-Disabled", flagName);
          return next();
        }

        return res.status(403).json({
          error:   "Feature not available",
          details: `The feature '${flagName}' is not available in this environment.`,
          code:    "FEATURE_DISABLED",
        });
      }

      const FeatureFlagModel = require("../models/FeatureFlag");
      const flagDoc          = new FeatureFlagModel(flag);
      const isEnabled        = flagDoc.isEnabledFor(req.user || {}, env.NODE_ENV);

      if (logDecision) {
        logger.debug("Feature gate evaluated", {
          flag:      flagName,
          enabled:   isEnabled,
          userId:    req.user?.userId,
          role:      req.user?.role,
          institute: req.user?.instituteName,
          traceId:   req.traceId,
        });
      }

      if (!isEnabled) {
        if (softBlock) {
          res.setHeader("X-Feature-Disabled", flagName);
          return next();
        }

        return res.status(403).json({
          error:   "Feature not available",
          details: `The feature '${flagName}' is not enabled for your account.`,
          code:    "FEATURE_DISABLED",
          flag:    flagName,
        });
      }

      // Attach flag to request for downstream use
      req.features = req.features || {};
      req.features[flagName] = true;

      next();
    } catch (err) {
      logger.error("Feature gate error — failing open", { flag: flagName, err: err.message });
      // Fail open on DB error to prevent feature gate from causing outages
      next();
    }
  };
}

/**
 * Convenience: check multiple flags, all must be enabled.
 * Equivalent to chaining requireFeature for each flag.
 */
function requireAllFeatures(...flagNames) {
  return async (req, res, next) => {
    const gates = flagNames.map(name => requireFeature(name));
    let idx = 0;
    const runNext = (err) => {
      if (err) return next(err);
      if (idx >= gates.length) return next();
      gates[idx++](req, res, runNext);
    };
    runNext();
  };
}

module.exports = { requireFeature, requireAllFeatures };
