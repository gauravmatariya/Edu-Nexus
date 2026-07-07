# AI NAAC Copilot Foundation

Phase 1 creates an isolated frontend architecture for a future AI NAAC Copilot.
This module is not imported by the application and does not connect to any API.

## Scope

- Placeholder UI components only.
- Placeholder hooks, context, services, types, utilities, and config.
- Feature flags are disabled by default.
- No user data is read, stored, transmitted, or logged.
- No existing routes, pages, dashboards, data managers, notifications, or submission flows are changed.

## Structure

- `components/` reusable UI building blocks and safe states.
- `hooks/` future Copilot hooks.
- `services/` future client-side service boundaries.
- `types/` JSDoc interface placeholders.
- `utils/` isolated logging utility.
- `context/` disabled Copilot context defaults.
- `config/` constants, flags, environment placeholders, and theme tokens.

## Future Integration Notes

Do not import this module into existing application surfaces until a later approved
phase defines the API contract, security review, and UI placement.
