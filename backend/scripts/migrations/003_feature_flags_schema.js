/**
 * scripts/migrations/003_feature_flags_schema.js — Create FeatureFlag collection.
 *
 * Creates indexes for the FeatureFlag collection and seeds initial
 * platform feature flags for a clean production deployment.
 */

"use strict";

const migrationId = "003_feature_flags_schema";

const SEED_FLAGS = [
  {
    name:              "advanced_analytics",
    displayName:       "Advanced Analytics Dashboard",
    description:       "Enable enhanced analytics with predictive insights and drill-down reporting",
    enabled:           false,
    category:          "feature",
    tags:              ["analytics", "phase-11"],
    rolloutPercentage: 0,
  },
  {
    name:              "institution_onboarding_wizard",
    displayName:       "Institution Onboarding Wizard",
    description:       "Multi-step wizard for new university onboarding without code changes",
    enabled:           true,
    category:          "feature",
    tags:              ["onboarding", "phase-11"],
  },
  {
    name:              "anomaly_detection",
    displayName:       "Operational Anomaly Detection",
    description:       "Real-time statistical anomaly detection for API latency and error rates",
    enabled:           true,
    category:          "operational",
    tags:              ["monitoring", "phase-11"],
  },
  {
    name:              "proactive_maintenance",
    displayName:       "Proactive Maintenance Engine",
    description:       "Automated 6-hour health analysis with maintenance recommendations",
    enabled:           true,
    category:          "operational",
    tags:              ["maintenance", "phase-11"],
  },
  {
    name:              "governance_change_requests",
    displayName:       "Change Request Governance",
    description:       "Formal change request approval workflow for production modifications",
    enabled:           true,
    category:          "operational",
    tags:              ["governance", "phase-11"],
  },
];

async function up(db) {
  const collection = db.collection("featureflags");

  // Create indexes
  await collection.createIndex({ name: 1 }, { unique: true });
  await collection.createIndex({ enabled: 1 });
  await collection.createIndex({ category: 1 });
  await collection.createIndex({ "enabledForInstitutions": 1 });
  await collection.createIndex({ "enabledForRoles": 1 });
  await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, sparse: true });

  console.log("  ✓ Feature flag indexes created");

  // Seed initial platform flags (upsert — idempotent)
  for (const flag of SEED_FLAGS) {
    await collection.updateOne(
      { name: flag.name },
      {
        $setOnInsert: {
          ...flag,
          enabledForInstitutions: [],
          enabledForRoles:        [],
          rolloutPercentage:      flag.rolloutPercentage || 0,
          enabledInEnvironments:  ["production", "staging", "development"],
          history:                [],
          createdAt:              new Date(),
          updatedAt:              new Date(),
        },
      },
      { upsert: true }
    );
  }

  console.log(`  ✓ ${SEED_FLAGS.length} initial feature flags seeded`);
}

async function down(db) {
  // Remove seeded flags (by name)
  const names = SEED_FLAGS.map(f => f.name);
  await db.collection("featureflags").deleteMany({ name: { $in: names } });
  await db.collection("featureflags").dropIndexes();
  console.log("  ✓ Feature flags migration rolled back");
}

module.exports = { migrationId, up, down };
