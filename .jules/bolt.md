## 2024-03-24 - Database Query Caching Optimization
**Learning:** Found a recurring `SELECT COUNT(*)` execution on every API read route in Express just to check if the DB seed existed.
**Action:** Always check initialization routes to ensure seed checking uses module-level in-memory flags instead of hitting the database repeatedly per request.
