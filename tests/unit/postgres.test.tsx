// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { ConnectionSettings } from "../../page/compat/DbConnectionSection";
import { connectPostgres } from "../../page/compat/postgres-adapter";

vi.mock("@rightplace/applet-host-compat/host-invoke", () => ({
  hostInvoke: async () => ({ id: "fixture", configJson: JSON.stringify({
    dbType: "postgres", host: "localhost", database: "postgres", user: "tester", ssl: true,
  }) }),
}));
vi.mock("@rightplace/ui", () => ({
  Button: "button", Label: "label", Input: "input", Switch: ({ checked }: { checked: boolean }) => <span>{String(checked)}</span>,
}));

it("renders saved connection fields and keeps a blank password out of resource config", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("React", React);
  const setConfig = vi.fn();
  const saveConnectionSecret = vi.fn();
  const ctx = { resourceId: "fixture", sdk: { resource: { setConfig } }, methods: { saveConnectionSecret } } as unknown as AppletCtx;
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    await act(async () => root.render(<ConnectionSettings ctx={ctx} />));
    expect(Array.from(el.querySelectorAll("input"), i => i.value)).toEqual(["localhost", "5432", "postgres", "tester", ""]);
    await act(async () => el.querySelector("button")!.click());
    expect(setConfig).toHaveBeenCalledWith("fixture", { dbType: "postgres", host: "localhost", database: "postgres", user: "tester", port: 5432, ssl: true });
    expect(saveConnectionSecret).not.toHaveBeenCalled();
    expect(el.textContent).toContain("Saved successfully");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("targets the discovered schema, binds filters, and disables writes", async () => {
  const listTables = vi.fn().mockResolvedValue({ tables: [{ schema: "my.schema", name: 'a"b', kind: "BASE TABLE" }] });
  const query = vi.fn().mockResolvedValueOnce({ rows: [{ c: "1" }] }).mockResolvedValueOnce({ rows: [{ id: 5 }] });
  const db = await connectPostgres({ methods: { query, listTables } } as unknown as AppletCtx, "fixture", "db");
  const [t] = await db.listTables();
  expect(t.name).toBe('"my.schema"."a""b"');
  expect(await db.fetchRows({ table: t.name, limit: 10, offset: 0, filters: [{ column: "label", operator: "=", value: "O'Reilly" }] })).toEqual({ totalCount: 1, rows: [{ id: 5 }] });
  expect(query.mock.calls[1][0]).toEqual({ resourceId: "fixture", sql: 'SELECT * FROM "my.schema"."a""b" AS r WHERE "label" = $1 LIMIT $2 OFFSET $3', params: ["O'Reilly", "10", "0"] });
  await expect(db.dropTable(t.name)).rejects.toThrow("read-only");
});
