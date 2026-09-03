## 2026-09-03 - Caching One-Time Database Seeding on API Routes
**Learning:** Checking for seed data using a database count query inside hot-path API routes (`GET /` and `GET /:id`) introduces unnecessary per-request overhead for a condition that only happens once.
**Action:** When one-time database initialization is necessary but cannot be executed at process startup (e.g., due to async module loading restrictions), cache the initialization promise at the module level. This ensures subsequent API requests return immediately without round-tripping to the database for initialization checks.
