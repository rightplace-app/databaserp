# Browse Tables

List tables in the connected database with row + column counts. Read-only.

## When to use this skill

- The user asks "what's in this database?" / "list tables" / "show me the schema".
- Pre-flight before composing a SQL query — confirm the table exists and check column shape.

## Steps

2. **List tables.** Call `@rightplace/database.listTables` with `{ resourceId }`. Returns an array of `{ name, rowCount?, columnCount?, schema? }` rows (engine-dependent — `rowCount` may be omitted for remote engines that would require a full scan).
3. **Render.** Group by schema (Postgres / Supabase) or list flat (SQLite / MySQL / D1). Lead with table name, then row/column counts when known.
4. **Drill-down.** If the user asks about a specific table's columns, run `@rightplace/database.query` with a small `SELECT * FROM <table> LIMIT 0` to fetch columns, or use the engine's `information_schema` / `sqlite_master` query as appropriate.

## Constraints

- `@rightplace/database.listTables` is read-only and `safety:read-only`. Safe to call without opt-in.
- Some engines return `null` for `rowCount` on large tables — present `unknown` rather than `0` to avoid misleading the user.
- `@rightplace/database.listTables` enumerates user tables only; it does not include engine-internal tables (`sqlite_*`, `pg_*`).
