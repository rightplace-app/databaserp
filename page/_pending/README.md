# Database — Pending

The bundle ports `ResourceTablesPage`, `ResourceQueriesPage`, and
`DbConnectionSection`. The schema-driven AddForm covers all five
dbType variants (mysql/postgres/sqlite/supabase/d1) via visibility
rules, and stuffs every form value (including secrets) into
`configJson`.

## Open SDK gaps

- **Credential vaulting**: native AddDatabaseForm called
  `cmd_store_db_credential` post-create to move the password / API
  token / dbKey into the OS keychain, then wrote `credentialKey: "db-<id>"`
  into the connection record. The bundle currently stores secrets
  inline in `configJson` (matching ssh/ftp scaffolds). Once the SDK
  exposes a `credentials.store` host hook we should move secrets out
  of configJson via `<applet>.initResource`.
- **Multi-step connection record**: native form also called
  `cmd_create_connection` to seed a sibling row in the connections
  table. That call isn't fired today; downstream code that expects a
  connection row falls back to direct configJson reads.

## Stubs in `compat/`

- `tabAtoms.ts` — host's tab actions are pane-driven; bundle gets a
  no-op shape (DbConnectionSection consumes `useTabActions` to launch
  query tabs; today those land in the host pane regardless).
