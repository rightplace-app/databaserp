/**
 * Tauri-backed DbAdapter — delegates all operations to the Rust `dbtable` commands.
 *
 * Each adapter instance is tied to a connection `handle` (UUID) that identifies
 * an open rusqlite::Connection in the DbTableManager pool.
 */
import { hostInvoke as invoke } from "@rightplace/applet-host-compat/host-invoke";
import type {
  DbAdapter,
  DbTableInfo,
  DbTableSchema,
  DbFetchOptions,
  DbFetchResult,
  DbRow,
  DbInsertRow,
  DbUpdateCell,
  DbDeleteRow,
  DbQueryResult,
} from "@rightplace/db-table";

export interface TauriConnectionInfo {
  id: string;
  name: string;
  filePath: string;
  dbKey?: string;
}

/**
 * Save connection metadata to cred.db, then open the connection in the Rust pool.
 * Returns a DbAdapter wired to that connection handle.
 */
export async function connectTauri(info: TauriConnectionInfo): Promise<DbAdapter> {
  // Save to cred.db
  await invoke("dbtable_save_connection", {
    connection: {
      id: info.id,
      name: info.name,
      filePath: info.filePath,
      dbKey: info.dbKey ?? null,
    },
  });

  // Open the connection in Rust
  await invoke("dbtable_connect", { id: info.id });

  return createTauriAdapter(info.id, info.name);
}

/**
 * Connect to an already-saved connection by ID.
 */
export async function connectSaved(id: string, name: string): Promise<DbAdapter> {
  await invoke("dbtable_connect", { id });
  return createTauriAdapter(id, name);
}

/**
 * Connect to a database resource.
 * Rust reads configJson + credential, opens the connection, and returns a handle.
 * No secrets cross the JS boundary.
 */
export async function connectResource(resourceId: string, name: string): Promise<DbAdapter> {
  const handle = await invoke<string>("cmd_connect_resource_db", { resourceId });
  return createTauriAdapter(handle, name);
}

function createTauriAdapter(handle: string, displayName: string): DbAdapter {
  return {
    get engine() {
      return "sqlite" as const;
    },
    get displayName() {
      return `SQLite: ${displayName}`;
    },

    async listTables(): Promise<DbTableInfo[]> {
      return invoke("dbtable_list_tables", { handle });
    },

    async getTableSchema(table: string): Promise<DbTableSchema> {
      return invoke("dbtable_get_table_schema", { handle, table });
    },

    async fetchRows(options: DbFetchOptions): Promise<DbFetchResult> {
      return invoke("dbtable_fetch_rows", { handle, options });
    },

    async insertRow(table: string, row: DbInsertRow): Promise<DbRow> {
      return invoke("dbtable_insert_row", { handle, table, row });
    },

    async updateCell(update: DbUpdateCell): Promise<void> {
      return invoke("dbtable_update_cell", { handle, update });
    },

    async deleteRows(deletes: DbDeleteRow[]): Promise<number> {
      return invoke("dbtable_delete_rows", { handle, deletes });
    },

    async executeQuery(sql: string): Promise<DbQueryResult> {
      return invoke("dbtable_execute_query", { handle, sql });
    },

    async renameTable(table: string, newName: string): Promise<void> {
      await invoke("dbtable_rename_table", { handle, table, newName });
    },

    async dropTable(table: string): Promise<void> {
      await invoke("dbtable_drop_table", { handle, table });
    },

    async truncateTable(table: string): Promise<void> {
      await invoke("dbtable_truncate_table", { handle, table });
    },

    async duplicateTable(table: string, newName: string, includeData: boolean): Promise<void> {
      await invoke("dbtable_duplicate_table", { handle, table, newName, includeData });
    },

    async disconnect(): Promise<void> {
      await invoke("dbtable_disconnect", { id: handle });
    },
  };
}
