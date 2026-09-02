## 2026-09-01 - Avoid duplicate database queries on frontend mount
**Learning:** Found an unnecessary `SELECT COUNT(*)` on every API request checking if DB is seeded in `backend/routes/disputes.js`. By maintaining a module level `isSeeded` flag we prevent an unnecessary SQL query from blocking request handling once seeding completes.
**Action:** Always verify if startup state loading checks can be short-circuited in memory when building singleton/demo services.
