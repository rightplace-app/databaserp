import { describe, expect, it, vi } from "vitest";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { connectD1, readsOnly } from "../../page/compat/d1-adapter";

function adapter(methods: Record<string, unknown>, allowChanges = false) {
  return connectD1({ methods } as unknown as AppletCtx, "resource-1", "Logs", allowChanges);
}

describe("D1 through the Applet's methods", () => {
  it("lists tables with the Resource only, never an account or database id", async () => {
    const query = vi.fn().mockResolvedValue({ columns: ["name", "type"], rows: [{ name: "visits", type: "table" }] });
    expect(await adapter({ query }).listTables()).toEqual([{ name: "visits", type: "table" }]);
    expect(query).toHaveBeenCalledWith({ resourceId: "resource-1", sql: expect.stringContaining("sqlite_master") });
  });

  it("sends changes to execute and says how many rows changed", async () => {
    const execute = vi.fn().mockResolvedValue({ affectedRows: 3 });
    const query = vi.fn();
    const result = await adapter({ query, execute }, true).executeQuery("DELETE FROM visits");
    expect(result.rowsAffected).toBe(3);
    expect(query).not.toHaveBeenCalled();
  });

  it("passes Core's refusal on and offers no edits without Allow changes", async () => {
    const execute = vi.fn().mockRejectedValue(new Error("sql_read_only: turn on \"Allow changes\" for this database first"));
    const db = adapter({ execute });
    await expect(db.dropTable("visits")).rejects.toThrow("sql_read_only");
    expect(await db.getCapabilities!()).toMatchObject({ canInsert: false, canUpdate: false, canDelete: false, canReadRows: true });
    expect(await adapter({}, true).getCapabilities!()).toMatchObject({ canInsert: true });
  });

  it("keeps the columns of an empty table", async () => {
    const query = vi.fn().mockResolvedValue({ columns: ["id"], rows: [] });
    expect((await adapter({ query }).executeQuery("SELECT * FROM empty")).columns).toEqual(["id"]);
  });

  it("guesses the row by the statement", () => {
    for (const sql of ["SELECT 1", " -- note\nselect 1", "/* a */ PRAGMA table_info(t)", "WITH x AS (SELECT 1) SELECT * FROM x"]) expect(readsOnly(sql), sql).toBe(true);
    for (const sql of ["DELETE FROM t", "WITH x AS (SELECT 1) DELETE FROM t", "CREATE TABLE a(b)", "/* SELECT */ DROP TABLE t"]) expect(readsOnly(sql), sql).toBe(false);
  });
});
