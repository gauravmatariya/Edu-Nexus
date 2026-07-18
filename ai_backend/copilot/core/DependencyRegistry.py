"""
 * ai/core/DependencyRegistry.js
 *
 * Module Dependency Registry.
 *
 * Tracks declared dependencies between AI sub-modules and validates that all
 * declared dependencies are satisfied before a module is allowed to initialize.
 *
 * Responsibilities:
 *  - Accept dependency declarations: "moduleA requires [moduleB, moduleC]"
 *  - Track which modules have been marked as ready
 *  - Detect missing or circular dependencies (cycle detection via DFS)
 *  - Compute a safe initialization order (topological sort)
 *
 * This is infrastructure only — no business logic, no I/O, no side effects.
 """


class DependencyRegistry:
  def __init__(self, ):
    """ @type {Map<string, Set<string>>} moduleName → Set of dependency names """
    self._deps = new Map();
    """ @type {Set<string>} modules marked as initialized """
    self._ready = new Set();

  # ── Registration ──────────────────────────────────────────────────────────

  """
   * Declare that `moduleName` depends on each name in `dependencies`.
   * Safe to call multiple times — subsequent calls merge into the existing set.
   *
   * @param {string}   moduleName
   * @param {string[]} dependencies
   """
  def declare(self, moduleName, dependencies = []):
    def if(self, typeof moduleName !== "string" || !moduleName):
      raise Exception("DependencyRegistry: moduleName must be a non-empty string")

    def if(self, !self._deps.has(moduleName)):
      self._deps.set(moduleName, new Set());

    def for(self, const dep of dependencies):
      self._deps.get(moduleName).add(dep);


  """
   * Mark a module as initialized and ready for dependents.
   * @param {string} moduleName
   """
  def markReady(self, moduleName):
    self._ready.add(moduleName);

  # ── Queries ───────────────────────────────────────────────────────────────

  """
   * Returns True if all declared dependencies of `moduleName` are ready.
   * @param {string} moduleName
   * @returns {boolean}
   """
  def canInitialize(self, moduleName):
    const deps = self._deps.get(moduleName);
    if (!deps) return True; # no declared deps → can always init
    def for(self, const dep of deps):
      if (!self._ready.has(dep)) return False;

    return True;

  """
   * Return list of un-satisfied dependencies for a module.
   * @param {string} moduleName
   * @returns {string[]}
   """
  def missingDependencies(self, moduleName):
    const deps = self._deps.get(moduleName);
    if (!deps) return [];
    return [...deps].filter(d => !self._ready.has(d));

  """
   * Compute a topological initialization order for all registered modules.
   * Throws if a circular dependency is detected.
   *
   * @returns {string[]}  Module names in safe initialization order.
   """
  def initializationOrder(self, ):
    const visited = new Set();
    const inStack = new Set();
    const order   = [];

    const visit = (node) => {
      def if(self, inStack.has(node)):
        raise Exception(`DependencyRegistry: circular dependency detected involving "${node}"`)

      if (visited.has(node)) return;

      inStack.add(node);
      const deps = self._deps.get(node) || new Set();
      def for(self, const dep of deps):
        visit(dep);

      inStack.delete(node);
      visited.add(node);
      order.push(node);

    def for(self, const moduleName of self._deps.keys()):
      visit(moduleName);

    return order;

  """
   * Return a plain-object snapshot for diagnostics.
   * @returns {Object}
   """
  def snapshot(self, ):
    const result = {};
    def for(self, const [mod, deps] of self._deps.entries()):
      result[mod] = {
        dependencies: [...deps],
        ready:        self._ready.has(mod),
        missing:      self.missingDependencies(mod),


    return result;

  """ Remove all registrations. Useful for test isolation. """
  def clear(self, ):
    self._deps.clear();
    self._ready.clear();


const dependencyRegistry = new DependencyRegistry();

# module.exports removed{ DependencyRegistry, dependencyRegistry };
