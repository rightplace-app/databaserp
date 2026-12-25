import { describe, expect, it, vi } from "vitest";
import { Eraser, Trash2 } from "lucide-react";
import type { DbTableInfo } from "@rightplace/db-table";
import type { ContextMenuItem } from "@rightplace/ui";
import {
  buildDatabaseSidebarModel,
  buildTableMenuItems,
  dispatchDatabaseSidebarAction,
  CREATE_TABLE_ACTION,
  REFRESH_TABLES_ACTION,
  SEARCH_BLOCK,
  TABLES_BLOCK,
  type DatabaseSidebarDispatchContext,
  type DatabaseSidebarHandlers,
  type DatabaseSidebarInput,
} from "../../page/lib/database-host-sidebar";

const tables: DbTableInfo[] = [
  { name: "users", type: "table", rowCount: 120 },
  { name: "orders", type: "table" },
  { name: "active_users", type: "view", rowCount: 5 },
];

const base: DatabaseSidebarInput = {
  tables,
  loading: false,
  error: null,
  selectedTable: null,
  search: "",
  expandedGroupIds: [],
  allowSchemaMutations: true,
};

function treeOf(model: ReturnType<typeof buildDatabaseSidebarModel>) {
  const block = model.body[0];
  if (block.type !== "tree") throw new Error(`expected tree, got ${block.type}`);
  return block;
}

describe("buildDatabaseSidebarModel", () => {
  it("shows the catalog as a Tables / Views tree with search and toolbar actions", () => {
    const model = buildDatabaseSidebarModel({ ...base, selectedTable: "users", expandedGroupIds: ["tables", "missing"] });

    expect(model.toolbar).toEqual({
      search: { placeholder: "Search tables", query: "", results: null },
      items: [
        { type: "button", id: CREATE_TABLE_ACTION, icon: "Plus", label: "Create table" },
        { type: "button", id: REFRESH_TABLES_ACTION, icon: "RefreshCw", label: "Refresh tables", disabled: false },
      ],
    });
    expect(model.notice).toBeUndefined();

    const tree = treeOf(model);
    expect(tree).toMatchObject({
      type: "tree",
      id: TABLES_BLOCK,
      selected: ["object:users"],
      expanded: ["group:tables"],
      multiSelect: false,
      draggable: false,
      flyout: false,
    });
    expect(tree.items).toEqual([
      {
        id: "group:tables",
        label: "Tables",
        kind: "group",
        icon: "Table2",
        trailing: "2",
        children: [
          { id: "object:users", label: "users", icon: "Table2", trailing: "120" },
          { id: "object:orders", label: "orders", icon: "Table2" },
        ],
      },
      {
        id: "group:views",
        label: "Views",
        kind: "group",
        icon: "Eye",
        trailing: "1",
        children: [
          { id: "object:active_users", label: "active_users", icon: "Eye", trailing: "5" },
        ],
      },
    ]);
  });

  it("omits Create table when schema mutations are not allowed", () => {
    const model = buildDatabaseSidebarModel({ ...base, allowSchemaMutations: false });
    expect(model.toolbar?.items).toEqual([
      { type: "button", id: REFRESH_TABLES_ACTION, icon: "RefreshCw", label: "Refresh tables", disabled: false },
    ]);
  });

  it("filters search results case-insensitively and keeps the group label as description", () => {
    const model = buildDatabaseSidebarModel({ ...base, search: "USER" });
    expect(model.toolbar?.search).toEqual({
      placeholder: "Search tables",
      query: "USER",
      results: [
        { id: "object:users", label: "users", icon: "Table2", description: "Tables", trailing: "120" },
        { id: "object:active_users", label: "active_users", icon: "Eye", description: "Views", trailing: "5" },
      ],
    });
  });

  it("puts domain groups from the catalog resolver before Tables and Views", () => {
    const model = buildDatabaseSidebarModel({
      ...base,
      catalogGroupResolver: () => [{ id: "core", label: "Core", tables: ["users"] }],
    });
    const tree = treeOf(model);
    expect(tree.items.map((item) => [item.id, item.label, item.children?.map((child) => child.id)])).toEqual([
      ["group:core", "Core", ["object:users"]],
      ["group:tables", "Tables", ["object:orders"]],
      ["group:views", "Views", ["object:active_users"]],
    ]);
  });

  it("shows loading, empty and error states", () => {
    const loading = buildDatabaseSidebarModel({ ...base, tables: [], loading: true });
    expect(loading.body).toEqual([{
      type: "section", id: "loading-tables", label: "Tables", loading: true, emptyText: "Loading tables…",
      content: { type: "list", id: "loading-tables-rows", items: [] },
    }]);
    expect(loading.toolbar?.items?.at(-1)).toMatchObject({ disabled: true });

    const empty = buildDatabaseSidebarModel({ ...base, tables: [] });
    expect(empty.body).toEqual([{ type: "empty", id: "no-tables", text: "No tables found" }]);
    expect(empty.notice).toBeUndefined();

    const failed = buildDatabaseSidebarModel({ ...base, tables: [], error: new Error("permission denied") });
    expect(failed.body).toEqual([{ type: "empty", id: "no-tables", text: "Couldn't load tables" }]);
    expect(failed.notice).toEqual({ text: "permission denied", tone: "attention" });
  });

  it("keeps the tree and notice when tables exist alongside an error or refresh", () => {
    const model = buildDatabaseSidebarModel({
      ...base,
      loading: true,
      error: new Error("refresh failed"),
      selectedTable: "gone",
    });
    const tree = treeOf(model);
    expect(tree.selected).toEqual([]);
    expect(model.toolbar?.items?.at(-1)).toMatchObject({ disabled: true });
    expect(model.notice).toEqual({ text: "refresh failed", tone: "attention" });
  });
});

function dispatchFixture(overrides: Partial<Omit<DatabaseSidebarDispatchContext, "handlers" | "tables">> = {}) {
  const handlers: DatabaseSidebarHandlers & { [K in keyof DatabaseSidebarHandlers]: ReturnType<typeof vi.fn> } = {
    setSearch: vi.fn(),
    setExpandedGroupIds: vi.fn(),
    openTable: vi.fn(),
    refresh: vi.fn(),
    createTable: vi.fn(),
    requestTableAction: vi.fn(),
  };
  const presentMenu = vi.fn();
  const context: DatabaseSidebarDispatchContext = {
    tables,
    allowSchemaMutations: true,
    handlers,
    presentMenu,
    ...overrides,
  };
  return { handlers, presentMenu, context };
}

describe("dispatchDatabaseSidebarAction", () => {
  it("routes search, refresh and create back to the grid handlers", () => {
    const { handlers, context } = dispatchFixture();
    dispatchDatabaseSidebarAction({ type: "search", query: "us" }, context);
    dispatchDatabaseSidebarAction({ type: "toolbar", id: REFRESH_TABLES_ACTION }, context);
    dispatchDatabaseSidebarAction({ type: "toolbar", id: CREATE_TABLE_ACTION }, context);
    expect(handlers.setSearch).toHaveBeenCalledWith("us");
    expect(handlers.refresh).toHaveBeenCalledTimes(1);
    expect(handlers.createTable).toHaveBeenCalledTimes(1);
  });

  it("does not create tables when schema mutations are not allowed", () => {
    const { handlers, context } = dispatchFixture({ allowSchemaMutations: false });
    dispatchDatabaseSidebarAction({ type: "toolbar", id: CREATE_TABLE_ACTION }, context);
    expect(handlers.createTable).not.toHaveBeenCalled();
  });

  it("opens tables from the catalog tree and from search results", () => {
    const { handlers, context } = dispatchFixture();
    dispatchDatabaseSidebarAction({
      type: "select", blockId: TABLES_BLOCK, id: "object:users", ids: ["object:users"], modified: false,
    }, context);
    dispatchDatabaseSidebarAction({
      type: "select", blockId: SEARCH_BLOCK, id: "object:orders", ids: ["object:orders"], modified: false,
    }, context);
    dispatchDatabaseSidebarAction({
      type: "select", blockId: TABLES_BLOCK, id: "group:tables", ids: ["group:tables"], modified: false,
    }, context);
    dispatchDatabaseSidebarAction({
      type: "select", blockId: "other", id: "object:users", ids: ["object:users"], modified: false,
    }, context);
    expect(handlers.openTable.mock.calls).toEqual([["users"], ["orders"]]);
  });

  it("strips group row prefixes when expanding groups", () => {
    const { handlers, context } = dispatchFixture();
    dispatchDatabaseSidebarAction({
      type: "expand", blockId: TABLES_BLOCK, expanded: ["group:tables", "group:views"],
    }, context);
    expect(handlers.setExpandedGroupIds).toHaveBeenCalledWith(["tables", "views"]);
  });

  it("presents the Clear Table / Drop Table menu on table rows only", () => {
    const { handlers, presentMenu, context } = dispatchFixture();
    dispatchDatabaseSidebarAction({
      type: "contextMenu", token: "t1", blockId: TABLES_BLOCK, id: "object:users", ids: ["object:users"],
    }, context);
    expect(presentMenu).toHaveBeenCalledTimes(1);
    const [token, items] = presentMenu.mock.calls[0] as [string, ReturnType<typeof buildTableMenuItems>];
    expect(token).toBe("t1");
    expect(items.map((item) => [item.label, item.icon, item.danger])).toEqual([
      ["Clear Table", Eraser, undefined],
      ["Drop Table", Trash2, true],
    ]);
    items[0].onAction();
    items[1].onAction();
    expect(handlers.requestTableAction.mock.calls).toEqual([["users", "clear"], ["users", "drop"]]);

    // Views, group rows, empty areas and read-only schemas have no menu.
    dispatchDatabaseSidebarAction({
      type: "contextMenu", token: "t2", blockId: TABLES_BLOCK, id: "object:active_users", ids: ["object:active_users"],
    }, context);
    dispatchDatabaseSidebarAction({
      type: "contextMenu", token: "t3", blockId: TABLES_BLOCK, id: "group:tables", ids: [],
    }, context);
    dispatchDatabaseSidebarAction({
      type: "contextMenu", token: "t4", blockId: TABLES_BLOCK, id: null, ids: [],
    }, context);
    expect(presentMenu).toHaveBeenCalledTimes(1);

    const readOnly = dispatchFixture({ allowSchemaMutations: false });
    dispatchDatabaseSidebarAction({
      type: "contextMenu", token: "t5", blockId: TABLES_BLOCK, id: "object:users", ids: ["object:users"],
    }, readOnly.context);
    expect(readOnly.presentMenu).not.toHaveBeenCalled();
  });
});

describe("buildTableMenuItems", () => {
  it("builds the same two actions the in-page navigator shows", () => {
    const request = vi.fn();
    const items: ContextMenuItem[] = buildTableMenuItems("orders", request);
    expect(items.map((item) => [item.label, item.icon, item.danger])).toEqual([
      ["Clear Table", Eraser, undefined],
      ["Drop Table", Trash2, true],
    ]);
    items[0].onAction();
    items[1].onAction();
    expect(request.mock.calls).toEqual([["orders", "clear"], ["orders", "drop"]]);
  });
});
