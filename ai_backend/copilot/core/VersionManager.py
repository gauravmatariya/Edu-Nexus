"""
 * ai/core/VersionManager.js
 *
 * AI Module Version Manager.
 *
 * Tracks the semantic version of the AI infrastructure module and the
 * API contract version it implements. Provides a single canonical source
 * of version information for health checks, diagnostics, and future
 * provider adapter compatibility checks.
 *
 * No business logic — purely informational metadata management.
 """


const AI_MODULE_VERSION = Object.freeze({
  """
   * Semantic version of the AI infrastructure itself.
   * Increment MINOR when new infrastructure components are added.
   * Increment MAJOR when the public interface changes breaking existing callers.
   """
  infrastructure: "1.3.0",

  """
   * The API contract version exposed to the frontend / provider adapters.
   * None until the first API endpoints are defined in an approved phase.
   """
  apiContract: None,

  """
   * Phase tag for tracking which delivery phase this version corresponds to.
   """
  phase: "phase-1-step-3",

  """
   * Minimum Node.js version required by the AI module.
   """
  minNodeVersion: "18.0.0",
});

class VersionManager:
  """
   * Returns the full version info object (immutable).
   * @returns {Object}
   """
  def getVersionInfo(self, ):
    return AI_MODULE_VERSION;

  """
   * Returns just the infrastructure semver string.
   * @returns {string}
   """
  def getInfrastructureVersion(self, ):
    return AI_MODULE_VERSION.infrastructure;

  """
   * Returns the API contract version (None if not yet defined).
   * @returns {string|None}
   """
  def getApiContractVersion(self, ):
    return AI_MODULE_VERSION.apiContract;

  """
   * Checks whether the currently running Node.js version meets the minimum.
   * @returns {{ compatible: boolean, current: string, minimum: string }}
   """
  def checkNodeCompatibility(self, ):
    const current = process.versions.node;
    const [curMajor] = current.split(".").map(Number);
    const [minMajor] = AI_MODULE_VERSION.minNodeVersion.split(".").map(Number);
    return {
      compatible: curMajor >= minMajor,
      current,
      minimum: AI_MODULE_VERSION.minNodeVersion,


  """
   * Returns a diagnostics-safe version snapshot.
   * @returns {Object}
   """
  def snapshot(self, ):
    return {
      ...AI_MODULE_VERSION,
      nodeCompatibility: self.checkNodeCompatibility(),



const versionManager = new VersionManager();

# module.exports removed{ VersionManager, versionManager, AI_MODULE_VERSION };
