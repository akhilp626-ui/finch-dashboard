# Architecture

Finch is a browser-only SPA. Vite serves the React/TypeScript interface; Dexie wraps IndexedDB to persist data across reloads. This fits the current environment without a backend, paid service, or credential storage. The persistence boundary lives in `src/services/db.ts`; future repositories can replace it without moving records into React state.

Date and display formatting use the browser locale, while the defaults target INR and Monday-start weeks. Browser-local date strings are currently used for transaction dates. Dashboard aggregates operate on the loaded transaction collection; that is adequate for the seeded sample but does not yet satisfy the brief's tens-of-thousands query/performance target. Future work should move totals and pagination into IndexedDB queries/repositories.

No cloud sync, server, AI provider, or remote financial API is configured. Assistant calculations are deterministic and local. The database is versioned with Dexie's schema version; future schema changes should increment the version and add migration logic.
