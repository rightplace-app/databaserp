import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { DbAdapter, DbRow, DbTableInfo } from "@rightplace/db-table";

const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';
const readOnly = async (): Promise<never> => { throw new Error("PostgreSQL browsing is read-only."); };
const operators = new Set(["=", "!=", ">", "<", ">=", "<=", "LIKE", "IS NULL", "IS NOT NULL"]);

export async function connectPostgres(ctx: AppletCtx, resourceId: string, name: string): Promise<DbAdapter> {
  const query = async (sql: string, params: string[] = []) =>
    await ctx.methods.query({ resourceId, sql, params }) as { columns: string[]; rows: DbRow[] };
  const relations = new Map<string, [string, string]>();
  const relation = (key: string) => {
    const pair = relations.get(key);
    if (!pair) throw new Error("Refresh the PostgreSQL table list.");
    return pair;
  };
  async function discover(): Promise<DbTableInfo[]> {
    const result = await ctx.methods.listTables({ resourceId }) as {
      tables: { schema: string; name: string; kind: string }[];
    };
    relations.clear();
    return result.tables.map(t => {
      const key = quote(t.schema) + "." + quote(t.name);
      relations.set(key, [t.schema, t.name]);
      return { name: key, schema: t.schema, type: t.kind === "VIEW" ? "view" : "table" };
    });
  }

  // Surface authentication failures before mounting the grid. Restored tabs
  // need the catalog immediately, before the navigator's first effect.
  let initial: DbTableInfo[] | undefined = await discover();
  return {
    engine: "postgresql",
    displayName: "PostgreSQL: " + name,
    async listTables() {
      const cached = initial;
      initial = undefined;
      return cached ?? discover();
    },
    async getCapabilities() {
      return { canReadRows: true, canInsert: false, canUpdate: false, canDelete: false,
        canExecuteReadSql: true, canExecuteMutationSql: false, canAlterSchema: false };
    },
    async getTableSchema(table) {
      const params = relation(table);
      const { rows } = await query(`
        SELECT c.column_name, c.data_type, c.is_nullable, c.column_default, c.is_identity,
               EXISTS (SELECT 1 FROM pg_catalog.pg_index i
                       WHERE i.indrelid = t.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)) AS pk
        FROM information_schema.columns c
        JOIN pg_catalog.pg_namespace n ON n.nspname = c.table_schema
        JOIN pg_catalog.pg_class t ON t.relnamespace = n.oid AND t.relname = c.table_name
        JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attname = c.column_name
        WHERE c.table_schema = $1 AND c.table_name = $2 ORDER BY c.ordinal_position`, params);
      const columns = rows.map(c => ({
        name: String(c.column_name), type: String(c.data_type), nullable: c.is_nullable === "YES",
        defaultValue: c.column_default, isPrimaryKey: c.pk === true,
        isAutoIncrement: c.is_identity === "YES" || String(c.column_default).startsWith("nextval("),
      }));
      return { columns, primaryKey: columns.filter(c => c.isPrimaryKey).map(c => c.name),
        indexes: [], foreignKeys: [], insertable: false, updatable: false, deletable: false };
    },
    async fetchRows({ table, filters, search, orderBy, limit, offset }) {
      const from = relation(table).map(quote).join(".");
      const params: string[] = [];
      const bind = (value: unknown) => "$" + params.push(String(value));
      const predicates = (filters ?? []).map(f => {
        if (!operators.has(f.operator)) throw new Error("Unknown filter.");
        return quote(f.column) + " " + f.operator + (f.operator.startsWith("IS ") ? "" : " " + bind(f.value));
      });
      if (search) predicates.push("r::text ILIKE " + bind("%" + search + "%"));
      const source = " FROM " + from + " AS r" + (predicates.length ? " WHERE " + predicates.join(" AND ") : "");
      const order = orderBy ? " ORDER BY " + quote(orderBy.column) + (orderBy.direction === "desc" ? " DESC" : " ASC") : "";
      const count = await query("SELECT count(*) AS c" + source, [...params]);
      const result = await query("SELECT *" + source + order + " LIMIT " + bind(limit) + " OFFSET " + bind(offset), params);
      return { rows: result.rows, totalCount: Number(count.rows[0].c) };
    },
    async executeQuery(sql) {
      const start = performance.now();
      const { columns, rows } = await query(sql);
      return { columns, rows, rowsAffected: 0, executionTimeMs: performance.now() - start };
    },
    insertRow: readOnly, updateCell: readOnly, deleteRows: readOnly,
    renameTable: readOnly, dropTable: readOnly, truncateTable: readOnly, duplicateTable: readOnly,
    async disconnect() { relations.clear(); },
  };
}
