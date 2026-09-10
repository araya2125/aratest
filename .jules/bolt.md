## 2024-10-24 - Node.js Express Route Lifecycle
**Learning:** Functions called within Express route handlers (like `ensureSeed()`) run on every request. If they perform database operations (like `SELECT COUNT(*)`), they create a hidden performance bottleneck even if the operation is fast, scaling poorly under load.
**Action:** Always cache initialization or one-time setup states in-memory (e.g., a simple `let isSeeded = false` flag) when running in a persistent Node.js environment to prevent redundant database queries on every route invocation.
