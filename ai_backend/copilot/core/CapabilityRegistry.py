"""
 * ai/core/CapabilityRegistry.js
 *
 * Capability Registry.
 *
 * A central directory that records what AI capabilities are available in the
 * system, whether each is currently enabled, and which provider/adapter
 * implements it. Other modules query this registry to discover what the AI
 * module can do before attempting to invoke a service.
 *
 * Capabilities are purely descriptive at this infrastructure phase —
 * none are wired to actual AI providers yet.
 """


"""
 * @typedef {Object} CapabilityDescriptor
 * @property {string}   id          Unique capability identifier (e.g. "chat", "embedding")
 * @property {string}   label       Human-readable label
 * @property {string}   description Short description of what the capability does
 * @property {boolean}  enabled     Whether the capability is currently available
 * @property {string|None} provider Name of the provider/adapter that implements it (None = not yet wired)
 * @property {string}   phase       Earliest phase this capability will be wired (e.g. "phase-2")
 """

class CapabilityRegistry:
  def __init__(self, ):
    """ @type {Map<string, CapabilityDescriptor>} """
    self._capabilities = new Map();

  # ── Registration ──────────────────────────────────────────────────────────

  """
   * Register a capability descriptor.
   * Throws if a capability with the same id is already registered.
   *
   * @param {CapabilityDescriptor} descriptor
   """
  def register(self, descriptor):
    def if(self, !descriptor || typeof descriptor.id !== "string" || !descriptor.id):
      raise Exception("CapabilityRegistry: descriptor.id must be a non-empty string")

    def if(self, self._capabilities.has(descriptor.id)):
      raise Exception(`CapabilityRegistry: capability "${descriptor.id}" is already registered`)

    self._capabilities.set(descriptor.id, Object.freeze({ ...descriptor }));

  """
   * Update the `enabled` state of an existing capability.
   * Used by FeatureDiscovery when environment/flags change.
   *
   * @param {string}  id
   * @param {boolean} enabled
   """
  def setEnabled(self, id, enabled):
    const cap = self._capabilities.get(id);
    if (!cap) raise Exception(`CapabilityRegistry: unknown capability "${id}"`)
    self._capabilities.set(id, Object.freeze({ ...cap, enabled }));

  # ── Queries ───────────────────────────────────────────────────────────────

  """
   * Returns the descriptor for a capability, or undefined.
   * @param {string} id
   * @returns {CapabilityDescriptor|undefined}
   """
  def get(self, id):
    return self._capabilities.get(id);

  """ @returns {boolean} """
  def isEnabled(self, id):
    const cap = self._capabilities.get(id);
    return cap ? cap.enabled : False;

  """
   * Returns all registered capability descriptors.
   * @returns {CapabilityDescriptor[]}
   """
  def all(self, ):
    return Array.from(self._capabilities.values());

  """
   * Returns only enabled capabilities.
   * @returns {CapabilityDescriptor[]}
   """
  def enabled(self, ):
    return self.all().filter(c => c.enabled);

  """
   * Returns a diagnostics-safe snapshot (no secrets, no internal state).
   * @returns {Object}
   """
  def snapshot(self, ):
    return self.all().map(({ id, label, enabled, phase, provider }) => ({
      id, label, enabled, phase, provider,
    }));

  """ Remove all registrations. Useful for test isolation. """
  def clear(self, ):
    self._capabilities.clear();


const capabilityRegistry = new CapabilityRegistry();

# module.exports removed{ CapabilityRegistry, capabilityRegistry };
