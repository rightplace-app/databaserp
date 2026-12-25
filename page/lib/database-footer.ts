// What the Database page puts in the host's global footer
// (`ctx.sdk.workspaces.setFooter`): the open table after the Resource name, then
// the engine, row count and access mode. The access item is clickable and opens
// the database settings (`onFooterAction`).
import type { FooterContent, FooterItem } from "@rightplace/applet-sdk/v2";

/** Footer item id that asks the page to open the database settings. */
export const DATABASE_FOOTER_ACCESS_ID = "access-mode";

export interface DatabaseFooterInput {
  table: string | null;
  rowCount: number | null;
  tableCount: number;
  engine: string | null;
  displayName: string | null;
  allowChanges: boolean;
}

export function engineLabel(engine: string | null | undefined): string {
  const key = (engine ?? "").toLowerCase();
  switch (key) {
    case "sqlite":
      return "SQLite";
    case "postgresql":
      return "PostgreSQL";
    case "mysql":
      return "MySQL";
    case "d1":
      return "Cloudflare D1";
    default:
      return engine ? engine.charAt(0).toUpperCase() + engine.slice(1) : "";
  }
}

const count = (value: number): string => value.toLocaleString("en-US");

export function rowsText(rows: number): string {
  return `${count(rows)} ${rows === 1 ? "row" : "rows"}`;
}

export function tablesText(tables: number): string {
  return `${count(tables)} ${tables === 1 ? "table" : "tables"}`;
}

export function buildDatabaseFooter(input: DatabaseFooterInput): FooterContent {
  const items: FooterItem[] = [];
  const engine = engineLabel(input.engine);
  if (engine) {
    items.push({
      text: engine,
      icon: "database",
      tone: "muted",
      ...(input.displayName ? { title: `Connected to ${input.displayName}` } : {}),
    });
  }
  if (input.table && input.rowCount != null) {
    items.push({ text: rowsText(input.rowCount), tone: "muted", title: `Rows in ${input.table}` });
  } else if (!input.table && input.tableCount > 0) {
    items.push({ text: tablesText(input.tableCount), tone: "muted", title: "Tables in this database" });
  }
  items.push({
    text: input.allowChanges ? "Changes allowed" : "View only",
    icon: input.allowChanges ? "pencil" : "lock",
    tone: input.allowChanges ? "default" : "muted",
    id: DATABASE_FOOTER_ACCESS_ID,
    title: input.allowChanges
      ? "Edits are allowed — open database settings"
      : "Read-only — open database settings",
  });
  return {
    ...(input.table ? { label: input.table } : {}),
    items,
  };
}
