import { describe, expect, it } from "vitest";
import {
  buildDatabaseFooter,
  DATABASE_FOOTER_ACCESS_ID,
  engineLabel,
  rowsText,
  tablesText,
} from "../../page/lib/database-footer";

describe("buildDatabaseFooter", () => {
  it("shows the engine, open table rows and read-only access mode", () => {
    const footer = buildDatabaseFooter({
      table: "users",
      rowCount: 1234,
      tableCount: 3,
      engine: "d1",
      displayName: "Orders DB",
      allowChanges: false,
    });
    expect(footer).toEqual({
      label: "users",
      items: [
        { text: "Cloudflare D1", icon: "database", tone: "muted", title: "Connected to Orders DB" },
        { text: "1,234 rows", tone: "muted", title: "Rows in users" },
        {
          text: "View only",
          icon: "lock",
          tone: "muted",
          id: DATABASE_FOOTER_ACCESS_ID,
          title: "Read-only — open database settings",
        },
      ],
    });
  });

  it("shows edit access as the primary footer action", () => {
    const footer = buildDatabaseFooter({
      table: "orders",
      rowCount: 1,
      tableCount: 2,
      engine: "postgresql",
      displayName: null,
      allowChanges: true,
    });
    expect(footer.label).toBe("orders");
    expect(footer.items?.[0]).toEqual({ text: "PostgreSQL", icon: "database", tone: "muted" });
    expect(footer.items?.[1]).toEqual({ text: "1 row", tone: "muted", title: "Rows in orders" });
    expect(footer.items?.[2]).toMatchObject({
      text: "Changes allowed",
      icon: "pencil",
      tone: "default",
      id: DATABASE_FOOTER_ACCESS_ID,
    });
  });

  it("counts the catalog before a table is open", () => {
    const footer = buildDatabaseFooter({
      table: null,
      rowCount: null,
      tableCount: 1,
      engine: "sqlite",
      displayName: "notes.db",
      allowChanges: false,
    });
    expect(footer.label).toBeUndefined();
    expect(footer.items?.map((item) => item.text)).toEqual(["SQLite", "1 table", "View only"]);
  });

  it("omits the row item while a table's row count is unknown", () => {
    const footer = buildDatabaseFooter({
      table: "users",
      rowCount: null,
      tableCount: 3,
      engine: null,
      displayName: null,
      allowChanges: false,
    });
    expect(footer.items?.map((item) => item.text)).toEqual(["View only"]);
  });
});

describe("database footer text helpers", () => {
  it("labels known engines and capitalizes unknown ones", () => {
    expect(engineLabel("sqlite")).toBe("SQLite");
    expect(engineLabel("postgresql")).toBe("PostgreSQL");
    expect(engineLabel("postgres")).toBe("Postgres");
    expect(engineLabel("D1")).toBe("Cloudflare D1");
    expect(engineLabel(null)).toBe("");
  });

  it("formats singular and plural counts", () => {
    expect(rowsText(0)).toBe("0 rows");
    expect(rowsText(1)).toBe("1 row");
    expect(rowsText(1200)).toBe("1,200 rows");
    expect(tablesText(0)).toBe("0 tables");
    expect(tablesText(1)).toBe("1 table");
    expect(tablesText(12)).toBe("12 tables");
  });
});
