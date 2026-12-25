// Pure host-sidebar model builder and action dispatch for the Database applet.
// The page keeps all navigator state inside `@rightplace/db-table`; this module
// maps its snapshot to the host sidebar model and routes the host's actions back
// to the existing grid handlers (open table, refresh, create, clear/drop).
import type { SidebarAction, SidebarBlock, SidebarItem, SidebarModel, SidebarToolbarItem } from "@rightplace/applet-sdk/v2";
import type { DbCatalogGroup, DbTableInfo } from "@rightplace/db-table";
import type { ContextMenuItem } from "@rightplace/ui";
import { Eraser, Trash2 } from "lucide-react";

export const TABLES_BLOCK = "tables";
/** The host draws toolbar.search results in place of the body with this block id. */
export const SEARCH_BLOCK = "search";
export const CREATE_TABLE_ACTION = "create-table";
export const REFRESH_TABLES_ACTION = "refresh-tables";
export const GROUP_ROW_PREFIX = "group:";
export const OBJECT_ROW_PREFIX = "object:";

export const groupRowId = (id: string): string => `${GROUP_ROW_PREFIX}${id}`;
export const objectRowId = (name: string): string => `${OBJECT_ROW_PREFIX}${name}`;

export function groupIdOfRow(id: string): string | null {
  return id.startsWith(GROUP_ROW_PREFIX) ? id.slice(GROUP_ROW_PREFIX.length) : null;
}

export function tableNameOfRow(id: string): string | null {
  return id.startsWith(OBJECT_ROW_PREFIX) ? id.slice(OBJECT_ROW_PREFIX.length) : null;
}

interface CatalogGroup {
  id: string;
  label: string;
  icon: "Table2" | "Eye";
  items: DbTableInfo[];
}

/** Same grouping as the in-page TableList: resolver groups first, then Tables / Views. */
export function buildSidebarCatalog(
  tables: DbTableInfo[],
  catalogGroupResolver?: (tables: DbTableInfo[]) => DbCatalogGroup[],
): CatalogGroup[] {
  const byName = new Map(tables.map((item) => [item.name, item]));
  const claimed = new Set<string>();
  const groups: CatalogGroup[] = [];
  for (const group of catalogGroupResolver?.(tables) ?? []) {
    const items = group.tables
      .map((name) => byName.get(name))
      .filter((item): item is DbTableInfo => Boolean(item));
    for (const item of items) claimed.add(item.name);
    if (items.length > 0) groups.push({ id: group.id, label: group.label, icon: "Table2", items });
  }
  const ungroupedTables = tables.filter((item) => item.type === "table" && !claimed.has(item.name));
  if (ungroupedTables.length > 0) {
    groups.push({ id: "tables", label: "Tables", icon: "Table2", items: ungroupedTables });
  }
  const views = tables.filter((item) => item.type === "view" && !claimed.has(item.name));
  if (views.length > 0) {
    groups.push({ id: "views", label: "Views", icon: "Eye", items: views });
  }
  return groups;
}

export interface DatabaseSidebarInput {
  tables: DbTableInfo[];
  loading: boolean;
  error: Error | string | null;
  selectedTable: string | null;
  search: string;
  expandedGroupIds: string[];
  /** Optional domain grouping, as passed to `DbTable`. */
  catalogGroupResolver?: (tables: DbTableInfo[]) => DbCatalogGroup[];
  allowSchemaMutations: boolean;
}

function errorText(error: Error | string | null): string | null {
  if (!error) return null;
  const text = typeof error === "string" ? error : error.message;
  return text.trim().length > 0 ? text : "Couldn't load tables";
}

function tableIcon(type: DbTableInfo["type"]): "Table2" | "Eye" {
  return type === "view" ? "Eye" : "Table2";
}

function tableItem(item: DbTableInfo, description?: string): SidebarItem {
  return {
    id: objectRowId(item.name),
    label: item.name,
    icon: tableIcon(item.type),
    ...(description ? { description } : {}),
    ...(item.rowCount != null ? { trailing: item.rowCount.toLocaleString("en-US") } : {}),
  };
}

export function buildDatabaseSidebarModel(input: DatabaseSidebarInput): SidebarModel {
  const groups = buildSidebarCatalog(input.tables, input.catalogGroupResolver);
  const groupLabels = new Map<string, string>();
  for (const group of groups) {
    for (const item of group.items) groupLabels.set(item.name, group.label);
  }

  // The in-page search filters table names case-insensitively; the host draws
  // the results in place of the body while `query` is not empty.
  const results = input.search
    ? input.tables
        .filter((item) => item.name.toLowerCase().includes(input.search.toLowerCase()))
        .map((item) => tableItem(item, groupLabels.get(item.name)))
    : null;

  const toolbarItems: SidebarToolbarItem[] = [
    ...(input.allowSchemaMutations
      ? [{ type: "button" as const, id: CREATE_TABLE_ACTION, icon: "Plus", label: "Create table" }]
      : []),
    { type: "button", id: REFRESH_TABLES_ACTION, icon: "RefreshCw", label: "Refresh tables", disabled: input.loading },
  ];

  const groupIds = new Set(groups.map((group) => group.id));
  let body: SidebarBlock[];
  if (input.loading && input.tables.length === 0) {
    // Skeleton rows on hosts with `sectionLoading`; the text on older ones.
    body = [{
      type: "section",
      id: "loading-tables",
      label: "Tables",
      loading: true,
      emptyText: "Loading tables…",
      content: { type: "list", id: "loading-tables-rows", items: [] },
    }];
  } else if (groups.length === 0) {
    body = [{ type: "empty", id: "no-tables", text: errorText(input.error) ? "Couldn't load tables" : "No tables found" }];
  } else {
    const selected = input.selectedTable && input.tables.some((item) => item.name === input.selectedTable)
      ? [objectRowId(input.selectedTable)]
      : [];
    body = [{
      type: "tree",
      id: TABLES_BLOCK,
      items: groups.map((group): SidebarItem => ({
        id: groupRowId(group.id),
        label: group.label,
        kind: "group",
        icon: group.icon,
        trailing: String(group.items.length),
        children: group.items.map((item) => tableItem(item)),
      })),
      selected,
      expanded: input.expandedGroupIds.filter((id) => groupIds.has(id)).map(groupRowId),
      multiSelect: false,
      draggable: false,
      flyout: false,
    }];
  }

  const notice = errorText(input.error);
  return {
    toolbar: {
      search: { placeholder: "Search tables", query: input.search, results },
      items: toolbarItems,
    },
    ...(notice ? { notice: { text: notice, tone: "attention" as const } } : {}),
    body,
  };
}

export interface DatabaseSidebarHandlers {
  setSearch(search: string): void;
  setExpandedGroupIds(ids: string[]): void;
  openTable(name: string): void;
  refresh(): void;
  createTable(): void;
  /** Confirms with the user, then runs the grid's clear/drop handler. */
  requestTableAction(table: string, action: "clear" | "drop"): void;
}

export interface DatabaseSidebarDispatchContext {
  tables: DbTableInfo[];
  allowSchemaMutations: boolean;
  handlers: DatabaseSidebarHandlers;
  presentMenu(token: string, items: ContextMenuItem[]): void;
}

/** The same Clear Table / Drop Table menu the in-page TableList opens on a table row. */
export function buildTableMenuItems(
  table: string,
  requestTableAction: (table: string, action: "clear" | "drop") => void,
): ContextMenuItem[] {
  return [
    { label: "Clear Table", icon: Eraser, onAction: () => requestTableAction(table, "clear") },
    { label: "Drop Table", icon: Trash2, danger: true, onAction: () => requestTableAction(table, "drop") },
  ];
}

export function dispatchDatabaseSidebarAction(
  action: SidebarAction,
  context: DatabaseSidebarDispatchContext,
): void {
  const { handlers } = context;
  switch (action.type) {
    case "search":
      handlers.setSearch(action.query);
      return;
    case "toolbar":
      if (action.id === CREATE_TABLE_ACTION) {
        if (context.allowSchemaMutations) handlers.createTable();
      } else if (action.id === REFRESH_TABLES_ACTION) {
        handlers.refresh();
      }
      return;
    case "select": {
      if (action.blockId !== TABLES_BLOCK && action.blockId !== SEARCH_BLOCK) return;
      const name = tableNameOfRow(action.id);
      if (name) handlers.openTable(name);
      return;
    }
    case "expand": {
      if (action.blockId !== TABLES_BLOCK) return;
      handlers.setExpandedGroupIds(
        action.expanded.flatMap((id) => {
          const groupId = groupIdOfRow(id);
          return groupId === null ? [] : [groupId];
        }),
      );
      return;
    }
    case "contextMenu": {
      if (action.blockId !== TABLES_BLOCK && action.blockId !== SEARCH_BLOCK) return;
      if (action.id === null || !context.allowSchemaMutations) return;
      const name = tableNameOfRow(action.id);
      if (!name) return;
      const table = context.tables.find((entry) => entry.name === name);
      // Views have no Clear / Drop actions, as in the in-page menu.
      if (!table || table.type !== "table") return;
      context.presentMenu(action.token, buildTableMenuItems(table.name, handlers.requestTableAction));
      return;
    }
    default:
      return;
  }
}
