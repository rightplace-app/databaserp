import { useState, useEffect, useCallback, useRef } from "react";
import { useViewState } from "../compat/useViewState.js";
import { useTabParams } from "../compat/useTabParams.js";
import { DbTable } from "@rightplace/db-table";
import type { DbAdapter, DbTableState, DbStatusInfo } from "@rightplace/db-table";
import { connectResource } from "../compat/tauri-db-adapter";
import { useAppletCtx } from "../compat/appletCtx.js";
import { connectPostgres } from "../compat/postgres-adapter";
import { connectD1 } from "../compat/d1-adapter";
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

  const [statusInfo, setStatusInfo] = useState<DbStatusInfo | null>(null);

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
        allowSchemaMutations={allowChanges && adapter.engine !== "postgresql"}
        initialState={(viewState.tableState as unknown as DbTableState | undefined) ?? undefined}
        onStateChange={handleStateChange}
        initialSqlHistory={viewState.sqlHistory}
        onSqlHistoryChange={handleSqlHistoryChange}
        hideStatusBar
        onStatusInfo={setStatusInfo}
      />
      {/* Status row: a framed page draws its own footer. */}
      <div
        className="page-resource-tables__footer flex items-center justify-between gap-3 border-t border-border px-3"
        style={{ height: "var(--toolbar-height, 32px)" }}
      >
        <span className="page-resource-tables__footer-label truncate">{statusInfo?.table ?? ""}</span>
        {statusInfo?.totalRows != null && (
          <span className="page-resource-tables__footer-rows">{statusInfo.totalRows.toLocaleString()} row{statusInfo.totalRows !== 1 ? "s" : ""}</span>
        )}
        <button className="page-resource-tables__footer-access shrink-0 opacity-70 hover:opacity-100" onClick={openSettings}>
          {allowChanges ? "Changes allowed" : "View only"}
        </button>
      </div>
    </div>
  );
}
