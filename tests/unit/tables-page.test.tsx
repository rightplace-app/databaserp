// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

const shown = vi.hoisted(() => ({ adapters: [] as { getCapabilities?: () => Promise<unknown> }[], schema: [] as boolean[] }));
vi.mock("@rightplace/db-table", async (original) => ({
  ...(await original<object>()),
  DbTable: ({ adapter, allowSchemaMutations }: { adapter: never; allowSchemaMutations: boolean }) => {
    shown.adapters.push(adapter);
    shown.schema.push(allowSchemaMutations);
    return <div data-testid="grid" />;
  },
}));

import { AppletCtxProvider } from "../../page/compat/appletCtx.js";
import { TabParamsProvider } from "../../page/compat/useTabParams.js";
import TablesPage from "../../page/pages/TablesPage";

const el = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let changed: () => void = () => {};
const status = { chosen: true, kind: "d1", allowChanges: false, changed: false };
const connection = { choose: vi.fn(), status: vi.fn(async () => ({ ...status })), settings: vi.fn() };

async function open(sqlConnection: unknown) {
  const ctx = {
    resourceId: "r1",
    methods: { query: vi.fn(), listTables: vi.fn() },
    sdk: {
      sqlConnection,
      resources: { get: async () => ({ id: "r1", name: "Orders", provider: "", configJson: JSON.stringify({ dbType: "d1", accountId: "a", databaseId: "b" }) }) },
      dataChanges: { subscribe: async (cb: () => void) => { changed = cb; return () => {}; } },
    },
  } as unknown as AppletCtx;
  await act(async () => root.render(
    <AppletCtxProvider value={ctx as never}><TabParamsProvider value={{ resourceId: "r1" }}><TablesPage /></TabParamsProvider></AppletCtxProvider>,
  ));
}
const button = (text: string) => Array.from(el.querySelectorAll("button")).find((b) => b.textContent === text)!;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  shown.adapters.length = 0;
  shown.schema.length = 0;
  status.allowChanges = false;
  connection.choose.mockReset().mockResolvedValue(true);
  connection.settings.mockReset();
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("opens view-only and shows the grid again after the user allows changes", async () => {
  await open(connection);
  expect(shown.schema.at(-1)).toBe(false);
  expect(await shown.adapters.at(-1)!.getCapabilities!()).toMatchObject({ canInsert: false });
  connection.settings.mockImplementation(async () => { status.allowChanges = true; return true; });
  await act(async () => button("View only").click());
  expect(shown.schema.at(-1)).toBe(true);
  expect(await shown.adapters.at(-1)!.getCapabilities!()).toMatchObject({ canInsert: true });
  expect(button("Changes allowed")).toBeTruthy();
});

it("reads again when someone else changed the data", async () => {
  await open(connection);
  const before = shown.adapters.at(-1);
  await act(async () => changed());
  expect(shown.adapters.at(-1)).not.toBe(before);
  expect((shown.adapters.at(-1) as unknown as { engine: string }).engine).toBe("d1");
});

it("stays closed when the user cancels, and can be asked again", async () => {
  connection.choose.mockResolvedValueOnce(false);
  await open(connection);
  expect(el.textContent).toContain("No database is chosen on this computer.");
  await act(async () => button("Open database").click());
  expect(el.querySelector("[data-testid=grid]")).toBeTruthy();
});

it("does not ask again at once after the user disconnects it", async () => {
  await open(connection);
  connection.settings.mockResolvedValue(false);
  await act(async () => button("View only").click());
  expect(connection.choose).toHaveBeenCalledTimes(1);
  expect(el.textContent).toContain("No database is chosen on this computer.");
  await act(async () => button("Open database").click());
  expect(el.querySelector("[data-testid=grid]")).toBeTruthy();
});

it("says so when this RightPlace is too old", async () => {
  await open(undefined);
  expect(el.textContent).toContain("Update RightPlace to open this database.");
});
