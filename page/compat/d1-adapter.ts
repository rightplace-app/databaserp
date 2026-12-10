import { createSqliteRunnerAdapter } from "@rightplace/db-table/src/adapters/sqlite-runner";
import type { DbAdapter, DbRow } from "@rightplace/db-table";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

interface D1Statement {
  success: boolean;
  results?: DbRow[];
  meta?: { changes?: number };
  error?: string;
}

export function connectD1(ctx: AppletCtx, resourceId: string, accountId: string, databaseId: string, name: string): DbAdapter {
  const request = ctx.sdk.http?.requestAuthed;
  if (!request) throw new Error("Update RightPlace to use Cloud Servers.");
  if (!/^[a-f0-9]{32}$/i.test(accountId) || !/^[a-f0-9-]{36}$/i.test(databaseId)) {
    throw new Error("Check the Cloudflare account ID and database ID in this database’s settings.");
  }
  return createSqliteRunnerAdapter({
    displayName: `D1: ${name}`,
    engine: "d1",
    runSql: async (sql) => {
      const response = await request({
        resourceId, path: `accounts/${accountId}/d1/database/${databaseId}/query`,
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sql }),
      });
      if (!response.ok) throw new Error(`Cloudflare D1 returned HTTP ${response.status}.`);
      const reply: { success: boolean; result?: D1Statement[]; errors?: { message: string }[] } = JSON.parse(response.body);
      if (!reply.success) throw new Error(reply.errors?.[0]?.message || "Cloudflare D1 rejected the query.");
      const statements = reply.result;
      if (!Array.isArray(statements) || !statements.length) throw new Error("Missing Cloudflare D1 query result.");
      for (const statement of statements) {
        if (!statement.success) throw new Error(statement.error || "Cloudflare D1 statement failed.");
      }
      const rows = statements[0].results ?? [];
      return { columns: Object.keys(rows[0] ?? {}), rows, rowsAffected: statements[0].meta?.changes ?? 0 };
    },
  });
}
