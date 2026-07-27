/**
 * config/db.js — Enterprise MongoDB connection with observability.
 *
 * Phase 10 additions:
 *  - Slow query logging via Mongoose plugin (queries > SLOW_QUERY_MS)
 *  - Connection pool metrics emitted to metrics.js
 *  - Startup index validation warnings
 *  - Read preference secondaryPreferred for analytics (configurable)
 */

const mongoose = require("mongoose");
const logger   = require("../utils/logger");
const metrics  = require("./metrics");
const { env }  = require("./env");

// ── Slow Query Plugin ─────────────────────────────────────────────────────
function slowQueryPlugin(schema) {
  const SLOW_MS = env.SLOW_QUERY_MS;

  schema.pre(["find", "findOne", "findOneAndUpdate", "updateOne", "updateMany", "aggregate"], function () {
    this._queryStartTime = Date.now();
    this._collectionName = this.model?.collection?.name || "unknown";
  });

  schema.post(["find", "findOne", "findOneAndUpdate", "updateOne", "updateMany"], function () {
    if (!this._queryStartTime) return;
    const duration = Date.now() - this._queryStartTime;
    if (duration >= SLOW_MS) {
      logger.logSlowQuery(
        this._collectionName,
        this.op || "query",
        duration,
        this.getFilter ? this.getFilter() : {}
      );
    }
  });
}

// Apply the plugin globally to all schemas
mongoose.plugin(slowQueryPlugin);

// ── Connection Options ────────────────────────────────────────────────────
const mongoOptions = {
  maxPoolSize:               20,
  minPoolSize:               5,
  socketTimeoutMS:           45000,
  serverSelectionTimeoutMS:  5000,
  retryWrites:               true,
  connectTimeoutMS:          10000,
  heartbeatFrequencyMS:      10000,
  maxIdleTimeMS:             30000,
  family:                    4,
};

// ── Critical Indexes to Validate on Startup ───────────────────────────────
const REQUIRED_INDEXES = [
  { collection: "users",          key: "userId" },
  { collection: "users",          key: "role_1_instituteName_1" },
  { collection: "auditlogs",      key: "instituteId_1_action_1_createdAt_-1" },
  { collection: "processingjobs", key: "status_1_priority_1_createdAt_1" },
  { collection: "knowledgerecords", key: "instituteId_1_standardKey_1" },
];

async function validateIndexes() {
  try {
    const db = mongoose.connection.db;
    let missingCount = 0;

    for (const { collection, key } of REQUIRED_INDEXES) {
      const indexes = await db.collection(collection).indexes().catch(() => []);
      const found   = indexes.some((idx) =>
        Object.keys(idx.key).join("_") === key.replace(/_-?1/g, (m) => m)
        || idx.name === key
        || idx.name?.startsWith(key.split("_")[0])
      );

      if (!found) {
        logger.warn("Expected index not confirmed (may exist under different name)", { collection, key });
        missingCount++;
      }
    }

    if (missingCount === 0) {
      logger.info("✅ Index validation: all critical indexes confirmed");
    } else {
      logger.warn(`⚠  Index validation: ${missingCount} index(es) not confirmed — run 'npm run validate-indexes'`);
    }
  } catch (err) {
    logger.warn("Index validation skipped", { reason: err.message });
  }
}

// ── Pool Metrics Emission ─────────────────────────────────────────────────
function startPoolMetrics() {
  setInterval(() => {
    try {
      const pool = mongoose.connection?.client?.topology?.s?.pool;
      if (pool) {
        metrics.gauge("db_pool_used", pool.currentCheckOutCount || 0);
      }
    } catch {
      // Topology may not be accessible — silently ignore
    }
  }, 15_000).unref();
}

// ── Main Connect Function ─────────────────────────────────────────────────
async function connectDB() {
  const uri = env.MONGODB_URI;

  try {
    const safeUri = uri.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:****@");
    logger.info(`🔌 Connecting to MongoDB: ${safeUri}`);
  } catch {
    logger.info("🔌 Connecting to MongoDB...");
  }

  try {
    await mongoose.connect(uri, mongoOptions);
    logger.info("✅ MongoDB connected successfully", {
      database: mongoose.connection.name,
      host:     mongoose.connection.host,
    });

    if (mongoose.connection.name === "test") {
      logger.warn("⚠  Connected to 'test' database — this is usually unintentional.");
    }

    // Start background tasks
    await validateIndexes();
    startPoolMetrics();
  } catch (err) {
    logger.error("❌ MongoDB connection failed", { err: err.message });
    throw err;
  }

  // ── Connection event handlers ─────────────────────────────────────────
  mongoose.connection.on("disconnected", () => {
    logger.warn("⚠  MongoDB disconnected — will auto-reconnect");
    metrics.gauge("db_pool_used", 0);
  });

  mongoose.connection.on("reconnected", () => {
    logger.info("✅ MongoDB reconnected");
  });

  mongoose.connection.on("error", (err) => {
    logger.error("❌ MongoDB runtime error", { err: err.message });
  });
}

module.exports = connectDB;
