# Connect to Database

Open a connection to the database resource so other verbs (`@rightplace/database.query`, `@rightplace/database.execute`, `@rightplace/database.listTables`) can run against it. Connection metadata lives in the resource `configJson`; the secret (password / API token) lives in the host vault and never traverses JS.

## When to use this skill

- First call in any database workflow. All subsequent verbs assume the connection has been opened.
- The user mentions a database resource by name and asks for tables, schema, or query results.

## Steps

   - `mysql` / `postgres`: `{ dbType, host, port, database, user, ssl }`
   - `sqlite`: `{ dbType, filePath, encrypted }`
   - `supabase`: `{ dbType, url }`
   - `d1`: `{ dbType, accountId, databaseId }`
2. **Verify reachability.** For SQLite, surface `filePath` to the user. For network engines, summarise host:port. NEVER ask the user to paste a password — the secret is already in the vault.
3. **Open the engine connection.** The host opens the connection lazily on the first `db.*` call; no explicit "connect" verb is needed. If the first call fails with `connection refused` / `auth failed`, surface the engine error verbatim and ask the user to verify config or update the credential.

## Constraints

- The applet treats `configJson` as authoritative. Edits go through the host's resource update path, not through `@rightplace/database.execute`.
- Do not attempt to reconstruct a DSN client-side — the host owns secret material.
- Switching `dbType` mid-session is not supported. Create a new resource for a different engine.
