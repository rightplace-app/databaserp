# Run SQL Query

Run a SELECT (read) or DDL/DML mutation (write) against the connected database. `@rightplace/database.query` is read-only; `@rightplace/database.execute` is destructive.

## When to use this skill

- The user explicitly asks to query data ("show rows where …", "count …").
- The user asks for a schema change ("add column", "drop table") — escalate to `@rightplace/database.execute` with explicit confirmation.

## Steps

1. **Pick the verb.**
   - One SELECT → `@rightplace/database.query` (read-only, runs without user opt-in). On SQLite and D1 also `PRAGMA table_info(...)`, `index_list(...)`, `foreign_key_list(...)`.
   - INSERT, UPDATE, DELETE, CREATE / ALTER / DROP → `@rightplace/database.execute` (destructive, see Constraints).
2. **Author the SQL.** Use the engine's dialect (double quotes around names in PostgreSQL, no `LIMIT` keyword on Cloudflare D1 ALTERs). For mutations, NEVER chain unrelated statements in one call — issue one statement at a time so error attribution is clear.
3. **Run.** Call `db.query { resourceId, sql }` or `db.execute { resourceId, sql }`. Returns `{ rows, rowCount }` (query, on D1 and PostgreSQL also `columns`) or `{ affectedRows }` (execute). `params` are strings.
4. **Surface result.** For queries, render rows as a small table; truncate beyond ~50 rows and tell the user. For mutations, confirm `affectedRows` matches expectation.

## Constraints

- `@rightplace/database.execute` is `safety:destructive`. Always confirm intent and the exact SQL with the user before invoking. Never auto-recover from a mid-batch failure with another `@rightplace/database.execute`.
- RightPlace shows SQL that deletes, or that it cannot judge, to the user each time: the call answers `approval_required`, nothing has run yet, and after their yes RightPlace runs it. Do not repeat the call, and do not rewrite the SQL to avoid the question.
- A query reads at most 10,000 rows, 8 MB and 30 seconds, and then fails. Add `LIMIT`.
- `execute` also needs the user's "Allow changes" for the database (`sql_read_only`). PostgreSQL can only be read.
- Engine-specific SQL: the applet does NOT translate dialects. Match `configJson.dbType` (`mysql` / `postgres` / `sqlite` / `supabase` / `d1`) when authoring.
- Secrets are never embedded in SQL strings — use parameterised values when the underlying client supports them; otherwise warn the user and avoid string-substitution of secrets.
