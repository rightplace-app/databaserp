// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppletCtx, SidebarAction } from "@rightplace/applet-sdk/v2";

const shown = vi.hoisted(() => ({
  adapters: [] as { getCapabilities?: () => Promise<unknown> }[],
  schema: [] as boolean[],
  hideSidebar: [] as boolean[],
  sidebarChange: null as ((snapshot: unknown) => void) | null,
  statusInfo: null as ((info: unknown) => void) | null,
}));
vi.mock("@rightplace/db-table", async (original) => ({
  ...(await original<object>()),
  DbTable: (props: {
    adapter: never;
    allowSchemaMutations: boolean;
    hideSidebar?: boolean;
    onSidebarChange?: (snapshot: unknown) => void;
    onStatusInfo?: (info: unknown) => void;
  }) => {
    shown.adapters.push(props.adapter);
    shown.schema.push(props.allowSchemaMutations);
    shown.hideSidebar.push(Boolean(props.hideSidebar));
    shown.sidebarChange = props.onSidebarChange ?? null;
    shown.statusInfo = props.onStatusInfo ?? null;
    return <div data-testid="grid" />;
  },
}));

import { ConfirmProvider } from "@rightplace/ui";
import { AppletCtxProvider } from "../../page/compat/appletCtx.js";
import { TabParamsProvider } from "../../page/compat/useTabParams.js";
import TablesPage from "../../page/pages/TablesPage";

const el = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let changed: () => void = () => {};
const status = { chosen: true, kind: "d1", allowChanges: false, changed: false };
const connection = { choose: vi.fn(), status: vi.fn(async () => ({ ...status })), settings: vi.fn() };

function hostWorkspaces({ shown: shownByHost = true }: { shown?: boolean } = {}) {
  const setSidebar = vi.fn(async (_model: unknown) => shownByHost);
  const openSidebarMenu = vi.fn(async () => {});
  let sidebarAction: ((action: SidebarAction) => void) | null = null;
  const onSidebarAction = vi.fn((cb: (action: SidebarAction) => void) => {
    sidebarAction = cb;
    return () => { sidebarAction = null; };
  });
  const setFooter = vi.fn(async () => {});
  let footerAction: ((action: { id: string }) => void) | null = null;
  const onFooterAction = vi.fn((cb: (action: { id: string }) => void) => {
    footerAction = cb;
    return () => { footerAction = null; };
  });
  return {
    setSidebar,
    openSidebarMenu,
    onSidebarAction,
    setFooter,
    onFooterAction,
    sendAction: (action: SidebarAction) => sidebarAction?.(action),
    clickFooter: (id: string) => footerAction?.({ id }),
  };
}

async function open(sqlConnection: unknown, workspaces?: unknown) {
  const ctx = {
    resourceId: "r1",
    methods: { query: vi.fn(), listTables: vi.fn() },
    sdk: {
      sqlConnection,
      workspaces,
      resources: { get: async () => ({ id: "r1", name: "Orders", provider: "", configJson: JSON.stringify({ dbType: "d1", accountId: "a", databaseId: "b" }) }) },
      dataChanges: { subscribe: async (cb: () => void) => { changed = cb; return () => {}; } },
    },
  } as unknown as AppletCtx;
  await act(async () => root.render(
    <ConfirmProvider>
      <AppletCtxProvider value={ctx as never}>
        <TabParamsProvider value={{ resourceId: "r1" }}><TablesPage /></TabParamsProvider>
      </AppletCtxProvider>
    </ConfirmProvider>,
  ));
}
const button = (text: string) => Array.from(el.querySelectorAll("button")).find((b) => b.textContent === text)!;
const emptySnapshot = {
  tables: [], loading: true, error: null, selectedTable: null, search: "", expandedGroupIds: [], actions: {},
};
/** The grid of a Core UI that can hand its navigator over reports it as soon as it mounts. */
const gridReports = () => act(async () => shown.sidebarChange?.(emptySnapshot));
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  shown.adapters.length = 0;
  shown.schema.length = 0;
  shown.hideSidebar.length = 0;
  shown.sidebarChange = null;
  shown.statusInfo = null;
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

it("moves the navigator and status into the host sidebar and footer", async () => {
  status.allowChanges = true;
  const host = hostWorkspaces();
  await open(connection, host);
  await gridReports();
  await wait(80);

  // The host accepted the sidebar, so the grid's own navigator is hidden.
  expect(shown.hideSidebar.at(-1)).toBe(true);
  const models = () => host.setSidebar.mock.calls.map(([model]) => model).filter(Boolean);
  expect(models().at(-1)).toEqual({
    toolbar: {
      search: { placeholder: "Search tables", query: "", results: null },
      items: [
        { type: "button", id: "create-table", icon: "Plus", label: "Create table" },
        { type: "button", id: "refresh-tables", icon: "RefreshCw", label: "Refresh tables", disabled: true },
      ],
    },
    body: [{
      type: "section", id: "loading-tables", label: "Tables", loading: true, emptyText: "Loading tables…",
      content: { type: "list", id: "loading-tables-rows", items: [] },
    }],
  });
  // The host draws the footer now, not the page.
  expect(el.querySelector(".page-resource-tables__footer")).toBeNull();

  const actions = {
    openTable: vi.fn(),
    refresh: vi.fn(),
    createTable: vi.fn(),
    clearTable: vi.fn(),
    dropTable: vi.fn(),
    setSearch: vi.fn(),
    setExpandedGroupIds: vi.fn(),
  };
  const tables = [
    { name: "users", type: "table", rowCount: 12 },
    { name: "active_users", type: "view" },
  ];
  await act(async () => {
    shown.sidebarChange?.({
      tables,
      loading: false,
      error: null,
      selectedTable: "users",
      search: "",
      expandedGroupIds: [],
      actions,
    });
    shown.statusInfo?.({ engine: "d1", displayName: "Orders DB", table: "users", totalRows: 12 });
  });
  await wait(80);

  expect(models().at(-1)).toMatchObject({
    toolbar: {
      search: { placeholder: "Search tables", query: "", results: null },
      items: [
        { type: "button", id: "create-table", icon: "Plus", label: "Create table" },
        { type: "button", id: "refresh-tables", icon: "RefreshCw", label: "Refresh tables", disabled: false },
      ],
    },
    body: [{
      type: "tree",
      id: "tables",
      selected: ["object:users"],
      expanded: [],
      items: [
        {
          id: "group:tables", label: "Tables", kind: "group", icon: "Table2", trailing: "1",
          children: [{ id: "object:users", label: "users", icon: "Table2", trailing: "12" }],
        },
        {
          id: "group:views", label: "Views", kind: "group", icon: "Eye", trailing: "1",
          children: [{ id: "object:active_users", label: "active_users", icon: "Eye" }],
        },
      ],
    }],
  });
  expect(host.setFooter).toHaveBeenLastCalledWith({
    label: "users",
    items: [
      { text: "Cloudflare D1", icon: "database", tone: "muted", title: "Connected to Orders DB" },
      { text: "12 rows", tone: "muted", title: "Rows in users" },
      {
        text: "Changes allowed",
        icon: "pencil",
        tone: "default",
        id: "access-mode",
        title: "Edits are allowed — open database settings",
      },
    ],
  });

  // Host sidebar actions reach the grid's existing handlers.
  await act(async () => host.sendAction({
    type: "select", blockId: "tables", id: "object:users", ids: ["object:users"], modified: false,
  }));
  expect(actions.openTable).toHaveBeenCalledWith("users");
  await act(async () => host.sendAction({ type: "toolbar", id: "refresh-tables" }));
  expect(actions.refresh).toHaveBeenCalledTimes(1);
  await act(async () => host.sendAction({ type: "toolbar", id: "create-table" }));
  expect(actions.createTable).toHaveBeenCalledTimes(1);
  await act(async () => host.sendAction({ type: "search", query: "active" }));
  expect(actions.setSearch).toHaveBeenCalledWith("active");
  await act(async () => host.sendAction({
    type: "expand", blockId: "tables", expanded: ["group:tables", "group:views"],
  }));
  expect(actions.setExpandedGroupIds).toHaveBeenCalledWith(["tables", "views"]);

  // Table rows offer Clear / Drop, confirmed before running the grid's handler.
  await act(async () => host.sendAction({
    type: "contextMenu", token: "menu-1", blockId: "tables", id: "object:users", ids: ["object:users"],
  }));
  expect(host.openSidebarMenu).toHaveBeenCalledWith("menu-1", [
    { id: "0", label: "Clear Table", icon: "Eraser" },
    { id: "1", label: "Drop Table", icon: "Trash2", danger: true },
  ]);
  await act(async () => host.sendAction({ type: "menuItem", token: "menu-1", itemId: "0" }));
  const dialog = () => document.querySelector<HTMLElement>(".comp-confirm-dialog");
  expect(dialog()?.textContent).toContain("Clear Table");
  expect(dialog()?.textContent).toContain("This will delete all rows from users. The table structure will be preserved.");
  await act(async () => Array.from(dialog()!.querySelectorAll("button")).find((b) => b.textContent === "Clear")!.click());
  expect(actions.clearTable).toHaveBeenCalledWith("users");
  expect(actions.dropTable).not.toHaveBeenCalled();

  await act(async () => host.sendAction({
    type: "contextMenu", token: "menu-2", blockId: "tables", id: "object:users", ids: ["object:users"],
  }));
  await act(async () => host.sendAction({ type: "menuItem", token: "menu-2", itemId: "1" }));
  expect(dialog()?.textContent).toContain("Drop Table");
  expect(dialog()?.textContent).toContain("This will permanently delete users and all its data. This cannot be undone.");
  await act(async () => Array.from(dialog()!.querySelectorAll("button")).find((b) => b.textContent === "Drop")!.click());
  expect(actions.dropTable).toHaveBeenCalledWith("users");

  // A click on the footer access item opens the database settings.
  connection.settings.mockResolvedValue(true);
  await act(async () => host.clickFooter("access-mode"));
  expect(connection.settings).toHaveBeenCalledTimes(1);
  await act(async () => host.clickFooter("something-else"));
  expect(connection.settings).toHaveBeenCalledTimes(1);

  // Leaving the page clears its host footer.
  await act(async () => root.unmount());
  expect(host.setFooter).toHaveBeenLastCalledWith(null);
  root = createRoot(el);
});

it("keeps its own navigator and footer when the host cannot show them", async () => {
  const host = hostWorkspaces({ shown: false });
  await open(connection, host);
  await gridReports();
  await wait(80);
  expect(host.setSidebar).toHaveBeenCalled();
  expect(shown.hideSidebar.at(-1)).toBe(false);
  expect(host.setFooter).toHaveBeenLastCalledWith(null);
  expect(el.querySelector(".page-resource-tables__footer")).toBeTruthy();
  expect(button("View only")).toBeTruthy();
});

it("keeps the local footer when the host sidebar exists without a global footer", async () => {
  const { setFooter: _setFooter, ...olderHost } = hostWorkspaces();
  await open(connection, olderHost);
  await gridReports();
  await wait(80);
  expect(shown.hideSidebar.at(-1)).toBe(true);
  expect(el.querySelector(".page-resource-tables__footer")).toBeTruthy();
  expect(button("View only")).toBeTruthy();
});

it("sends no host sidebar while the installed grid cannot hand its navigator over", async () => {
  const host = hostWorkspaces();
  await open(connection, host);
  await wait(80);
  expect(host.setSidebar.mock.calls.every(([model]) => model === null)).toBe(true);
  expect(shown.hideSidebar.at(-1)).toBe(false);
  expect(el.querySelector(".page-resource-tables__footer")).toBeTruthy();
});
