# Backend AI NAAC Copilot Foundation

Phase 1 creates an isolated backend architecture for a future AI NAAC Copilot.
This folder is not imported by `server.js` and no routes are mounted.

## Scope

- Placeholder controllers, services, routes, utilities, types, and config.
- Feature flags are disabled by default.
- No database schema, authentication, RBAC, or existing API behavior is changed.
- No AI provider, API key, embedding model, or data transmission is configured.

## Structure

- `controllers/` future request orchestration boundaries.
- `services/` future AI service boundaries.
- `routes/` unmounted route placeholders.
- `utils/` isolated no-op logger.
- `config/` constants, feature flags, and environment placeholders.
- `types/` JSDoc interface placeholders.

## Future Integration Notes

Before mounting any route, define the API contract, authentication checks, RBAC
rules, data retention policy, rate limits, and audit requirements in a separate
approved phase.
