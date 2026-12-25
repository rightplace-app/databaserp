import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useConfirm } from "@rightplace/ui";
import { useSidebarHost } from "@rightplace/applet-sdk/v2";
import type { FooterContent, SidebarAction, SidebarHostMenuPresenter } from "@rightplace/applet-sdk/v2";
import { useViewState } from "../compat/useViewState.js";
import { useTabParams } from "../compat/useTabParams.js";
import { DbTable } from "@rightplace/db-table";
import type { DbAdapter, DbTableSidebarSnapshot, DbTableState, DbStatusInfo } from "@rightplace/db-table";
import { connectResource } from "../compat/tauri-db-adapter";
import { useAppletCtx } from "../compat/appletCtx.js";
import { connectPostgres } from "../compat/postgres-adapter";
import { connectD1 } from "../compat/d1-adapter";
import { buildDatabaseSidebarModel, dispatchDatabaseSidebarAction } from "../lib/database-host-sidebar";
import { buildDatabaseFooter, DATABASE_FOOTER_ACCESS_ID } from "../lib/database-footer";
import { Database, AlertCircle } from "lucide-react";

interface Resource {
  id: string;
  name: string;
  resourceType: string;
  provider: string;
  configJson: string;
}

interface TablesViewState {
  tableState: Record<string, unknown> | null;
  sqlHistory: string[];
}
const DEFAULT_TABLES_STATE: TablesViewState = { tableState: null, sqlHistory: [] };

const NOT_CHOSEN = "No database is chosen on this computer.";

export default function ResourceTablesPage() {
  const ctx = useAppletCtx();
  const { resourceId } = useTabParams<{ resourceId: string }>();
  const [viewState, setViewState] = useViewState("db-tables", DEFAULT_TABLES_STATE);
  const [adapter, setAdapter] = useState<DbAdapter | null>(null);
  const [statusInfo, setStatusInfo] = useState<DbStatusInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const adapterRef = useRef<DbAdapter | null>(null);

  const [allowChanges, setAllowChanges] = useState(false);

  const [revision, reconnect] = useState(0);
  // Someone else changed the data (an agent, another page). A new identity makes the grid read
  // again; open tabs and unsaved edits stay.
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    void ctx.sdk.dataChanges?.subscribe(() => {
      setAdapter((shown) => shown && (Object.create(shown) as DbAdapter));
    }).then((unsubscribe) => {
      if (live) stop = unsubscribe;
      else unsubscribe();
    });
    return () => { live = false; stop?.(); };
  }, [ctx]);

  useEffect(() => {
    // The settings tab is another frame: it posts "database-changed" through ctx.views (T1).
    return ctx.views?.on("database-changed", (data) => {
      if (data === resourceId) reconnect(v => v + 1);
    });
  }, [ctx, resourceId]);

  // Load resource and connect
  useEffect(() => {
    if (!resourceId) return;
    let cancelled = false;
    setError(null);
    setLoading(true);
    setAdapter(null);
    setSidebar(null);
    setStatusInfo(null);

    (async () => {
      try {
        const res = (await ctx.sdk.resources!.get(resourceId)) as Resource | null;
        if (cancelled) return;
        if (!res) { setError("Resource not found"); setLoading(false); return; }

        const config = JSON.parse(res.configJson);
        const dbType = config.dbType || res.provider;
        if (dbType !== "sqlite" && dbType !== "d1" && dbType !== "postgres") {
          setError(`${String(dbType || "").charAt(0).toUpperCase() + String(dbType || "").slice(1)} connections are not yet supported.`);
          setLoading(false);
          return;
        }

        // Disconnect previous if switching resources
        if (adapterRef.current) {
          try { await adapterRef.current.disconnect(); } catch { /* ok */ }
        }

        // Core asks the user once per computer which database this is.
        const connection = ctx.sdk.sqlConnection;
        if (!connection) throw new Error("Update RightPlace to open this database.");
        const chosen = await connection.choose();
        if (cancelled) return;
        if (!chosen) { setError(NOT_CHOSEN); return; }
        const { allowChanges: changes } = await connection.status();
        if (cancelled) return;
        setAllowChanges(changes);

        const newAdapter =
          dbType === "postgres"
            ? await connectPostgres(ctx, resourceId, res.name)
            : dbType === "d1"
            ? connectD1(ctx, resourceId, res.name, changes)
            : await connectResource(ctx.sdk.dbTable!.invoke, resourceId, res.name, changes);
        if (cancelled) { await newAdapter.disconnect(); return; }
        adapterRef.current = newAdapter;
        setAdapter(newAdapter);
      } catch (err) {
        if (!cancelled) setError(String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [ctx, resourceId, revision]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (adapterRef.current) {
        adapterRef.current.disconnect().catch(() => {});
        adapterRef.current = null;
      }
    };
  }, []);

  const handleStateChange = useCallback((state: DbTableState) => {
    setViewState({ tableState: state as unknown as Record<string, unknown> });
  }, [setViewState]);

  const handleSqlHistoryChange = useCallback((history: string[]) => {
    setViewState({ sqlHistory: history });
  }, [setViewState]);

  // The grid owns the navigator's state (tables, search, expanded groups). Its snapshot
  // lets the host sidebar draw the same navigator and call the same handlers.
  const [sidebar, setSidebar] = useState<DbTableSidebarSnapshot | null>(null);
  const confirm = useConfirm();
  const allowSchemaMutations = Boolean(adapter && allowChanges && adapter.engine !== "postgresql");

  const openSettings = useCallback(() => {
    const connection = ctx.sdk.sqlConnection;
    if (!connection) return;
    const before = allowChanges;
    void (async () => {
      try {
        const chosen = await connection.settings();
        // Disconnected there: say so, and ask again only when the user wants it open.
        if (!chosen) { setError(NOT_CHOSEN); return; }
        if ((await connection.status()).allowChanges !== before) reconnect((v) => v + 1);
      } catch (err) {
        setError(String(err));
      }
    })();
  }, [ctx, allowChanges]);

  // ── Host sidebar (`ctx.sdk.workspaces.setSidebar`) ──────────────────
  // No snapshot: the installed Core UI's grid predates `hideSidebar`, so it keeps its own
  // navigator. The host menu is sent only when the grid can hand the navigator over.
  const sidebarModel = useMemo(() => {
    if (!adapter || loading || error || !sidebar) return null;
    return buildDatabaseSidebarModel({
      tables: sidebar.tables,
      loading: sidebar.loading,
      error: sidebar.error,
      selectedTable: sidebar.selectedTable,
      search: sidebar.search,
      expandedGroupIds: sidebar.expandedGroupIds,
      allowSchemaMutations,
    });
  }, [adapter, loading, error, sidebar, allowSchemaMutations]);

  const requestTableAction = useCallback(async (table: string, action: "clear" | "drop") => {
    if (!sidebar || !allowSchemaMutations) return;
    const ok = await confirm(action === "clear"
      ? {
          title: "Clear Table",
          description: <>This will delete all rows from <span className="font-medium text-foreground">{table}</span>. The table structure will be preserved.</>,
          confirmLabel: "Clear",
          variant: "warning",
        }
      : {
          title: "Drop Table",
          description: <>This will permanently delete <span className="font-medium text-foreground">{table}</span> and all its data. This cannot be undone.</>,
          confirmLabel: "Drop",
          variant: "danger",
        });
    if (!ok) return;
    if (action === "clear") sidebar.actions.clearTable(table);
    else sidebar.actions.dropTable(table);
  }, [sidebar, allowSchemaMutations, confirm]);

  const handleSidebarAction = useCallback((action: SidebarAction, host: SidebarHostMenuPresenter) => {
    dispatchDatabaseSidebarAction(action, {
      tables: sidebar?.tables ?? [],
      allowSchemaMutations,
      handlers: {
        setSearch: (search) => sidebar?.actions.setSearch(search),
        setExpandedGroupIds: (ids) => sidebar?.actions.setExpandedGroupIds(ids),
        openTable: (name) => sidebar?.actions.openTable(name),
        refresh: () => sidebar?.actions.refresh(),
        createTable: () => sidebar?.actions.createTable(),
        requestTableAction: (table, kind) => void requestTableAction(table, kind),
      },
      presentMenu: (token, items) => host.presentMenu(token, items),
    });
  }, [sidebar, allowSchemaMutations, requestTableAction]);

  const { hostSidebar } = useSidebarHost({ ctx, model: sidebarModel, onAction: handleSidebarAction });

  // ── Host footer (`ctx.sdk.workspaces.setFooter`) ────────────────────
  const workspaces = ctx.sdk.workspaces;
  const hostFooter = hostSidebar && typeof workspaces?.setFooter === "function";
  const sendFooter = useCallback((next: FooterContent | null) => {
    try {
      void workspaces?.setFooter?.(next)?.catch(() => {});
    } catch {
      /* an older host without the global footer */
    }
  }, [workspaces]);

  const connected = adapter !== null;
  const adapterEngine = adapter?.engine ?? null;
  const adapterDisplayName = adapter?.displayName ?? null;
  const tableCount = sidebar?.tables.length ?? 0;
  const statusTable = statusInfo?.table ?? null;
  const statusRows = statusInfo?.totalRows ?? null;
  const statusEngine = statusInfo?.engine;
  const statusDisplayName = statusInfo?.displayName;
  const footer = useMemo(() => {
    if (!connected || loading || error) return null;
    return buildDatabaseFooter({
      table: statusTable,
      rowCount: statusRows,
      tableCount,
      engine: statusEngine ?? adapterEngine,
      displayName: statusDisplayName ?? adapterDisplayName,
      allowChanges,
    });
  }, [
    connected,
    loading,
    error,
    statusTable,
    statusRows,
    statusEngine,
    statusDisplayName,
    adapterEngine,
    adapterDisplayName,
    tableCount,
    allowChanges,
  ]);

  useEffect(() => {
    sendFooter(hostFooter ? footer : null);
  }, [hostFooter, footer, sendFooter]);

  useEffect(() => () => sendFooter(null), [sendFooter]);

  useEffect(() => {
    if (typeof workspaces?.onFooterAction !== "function") return;
    const stop = workspaces.onFooterAction(({ id }) => {
      if (id === DATABASE_FOOTER_ACCESS_ID) openSettings();
    });
    return typeof stop === "function" ? stop : undefined;
  }, [workspaces, openSettings]);

  if (loading) {
    return (
      <div className="page-resource-tables flex h-full bg-background items-center justify-center">
        <span>Connecting...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-resource-tables flex h-full bg-background items-center justify-center">
        <div className="text-center max-w-[320px]">
          <AlertCircle size={24} className="mx-auto mb-3 opacity-30" />
          <p>{error}</p>
          <button className="db-connection__retry mt-3 underline" onClick={() => reconnect(v => v + 1)}>Open database</button>
        </div>
      </div>
    );
  }

  if (!adapter) {
    return (
      <div className="page-resource-tables flex h-full bg-background items-center justify-center">
        <div className="text-center">
          <Database size={24} className="mx-auto mb-3 opacity-20" />
          <p>No connection</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-resource-tables flex h-full bg-background flex-col">
      <DbTable
        adapter={adapter}
        allowSchemaMutations={allowSchemaMutations}
        initialState={(viewState.tableState as unknown as DbTableState | undefined) ?? undefined}
        onStateChange={handleStateChange}
        initialSqlHistory={viewState.sqlHistory}
        onSqlHistoryChange={handleSqlHistoryChange}
        hideStatusBar
        onStatusInfo={setStatusInfo}
        hideSidebar={hostSidebar}
        onSidebarChange={setSidebar}
      />
      {/* Status row: only where the host's global footer is not available. */}
      {!hostFooter && footer && (
        <div
          className="page-resource-tables__footer flex items-center justify-between gap-3 border-t border-border px-3"
          style={{ height: "var(--toolbar-height, 32px)" }}
        >
          <span className="page-resource-tables__footer-label truncate">{footer.label ?? ""}</span>
          <span className="page-resource-tables__footer-items flex items-center gap-3">
            {(footer.items ?? []).map((item, index) =>
              item.id ? (
                <button
                  key={item.id}
                  className="page-resource-tables__footer-access shrink-0 opacity-70 hover:opacity-100"
                  onClick={openSettings}
                >
                  {item.text}
                </button>
              ) : (
                <span key={`${index}:${item.text}`} className="page-resource-tables__footer-meta opacity-70">
                  {item.text}
                </span>
              )
            )}
          </span>
        </div>
      )}
    </div>
  );
}
