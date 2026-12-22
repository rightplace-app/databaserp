/**
 * Tauri-backed DbAdapter — delegates all operations to the Rust `dbtable` commands.
 *
 * Each adapter instance is tied to a connection `handle` (UUID) that identifies
 * an open rusqlite::Connection in the DbTableManager pool.
 */
/** `ctx.sdk.dbTable.invoke`: Core's database table commands for this page's Resource. */
export type DbTableInvoke = <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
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

/**
 * Connect to a database resource.
 * Core opens the file the user chose and returns a handle.
 * No secrets cross the JS boundary.
 */
export async function connectResource(invoke: DbTableInvoke, resourceId: string, name: string, allowChanges: boolean): Promise<DbAdapter> {
  const handle = await invoke<string>("cmd_connect_resource_db", { resourceId });
  return createTauriAdapter(invoke, handle, name, allowChanges);
}

function createTauriAdapter(invoke: DbTableInvoke, handle: string, displayName: string, allowChanges: boolean): DbAdapter {
  return {
    get engine() {
      return "sqlite" as const;
    },
    get displayName() {
      return `SQLite: ${displayName}`;
    },

    async getCapabilities() {
      return {
        canReadRows: true, canInsert: allowChanges, canUpdate: allowChanges, canDelete: allowChanges,
        canExecuteReadSql: true, canExecuteMutationSql: allowChanges, canAlterSchema: allowChanges,
      };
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
