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

export default function ResourceTablesPage() {
  const ctx = useAppletCtx();
  const { resourceId } = useTabParams<{ resourceId: string }>();
  const [viewState, setViewState] = useViewState("db-tables", DEFAULT_TABLES_STATE);
  const [adapter, setAdapter] = useState<DbAdapter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const adapterRef = useRef<DbAdapter | null>(null);

  const [revision, reconnect] = useState(0);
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

        const newAdapter =
          dbType === "postgres"
            ? await connectPostgres(ctx, resourceId, res.name)
            : dbType === "d1"
            ? connectD1(ctx, resourceId, String(config.accountId ?? ""), String(config.databaseId ?? ""), res.name)
            : await connectResource(ctx.sdk.dbTable!.invoke, resourceId, res.name);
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
          <button className="db-connection__retry mt-3 underline" onClick={() => reconnect(v => v + 1)}>Retry</button>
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
        allowSchemaMutations={adapter.engine !== "postgresql"}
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
      </div>
    </div>
  );
}
