import { createSqliteRunnerAdapter } from "@rightplace/db-table";
import type { DbAdapter, DbRow } from "@rightplace/db-table";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

/**
 * Which row a statement goes to. Core decides what may run: `query` can only read, and `execute`
 * needs the user's "Allow changes". A wrong guess here is refused there.
 */
export function readsOnly(sql: string): boolean {
  const text = sql.replace(/\/\*[\s\S]*?\*\/|--.*$/gm, " ").trim();
  if (/^(select|values|pragma)\b/i.test(text)) return true;
  return /^with\b/i.test(text) && !/\b(insert|update|delete|replace)\b/i.test(text);
}

/** The D1 database the user chose for this Resource, through the Applet's own methods. */
export function connectD1(ctx: AppletCtx, resourceId: string, name: string, allowChanges: boolean): DbAdapter {
  const adapter = createSqliteRunnerAdapter({
    displayName: `D1: ${name}`,
    engine: "d1",
    runSql: async (sql) => {
      if (readsOnly(sql)) {
        const { columns, rows } = await ctx.methods.query({ resourceId, sql }) as { columns: string[]; rows: DbRow[] };
        return { columns, rows, rowsAffected: 0 };
      }
      const { affectedRows } = await ctx.methods.execute({ resourceId, sql }) as { affectedRows: number };
      return { columns: [], rows: [], rowsAffected: affectedRows };
    },
  });
  // Not a spread: the runner's `engine` and `displayName` are getters.
  adapter.getCapabilities = async () => ({
    canReadRows: true, canInsert: allowChanges, canUpdate: allowChanges, canDelete: allowChanges,
    canExecuteReadSql: true, canExecuteMutationSql: allowChanges, canAlterSchema: allowChanges,
  });
  return adapter;
}
