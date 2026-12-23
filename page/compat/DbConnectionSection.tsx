import { useState, useEffect } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { Loader2, Save } from "lucide-react";
import {
  Button,
  Input,
  Label,
  SettingsPanel,
  Switch,
} from "@rightplace/ui";
interface Resource {
  id: string;
  configJson: string;
}

export function ConnectionSettings({ ctx }: { ctx: AppletCtx }) {
  const [resource, setResource] = useState<Resource>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    (ctx.sdk.resources!.get(ctx.resourceId ?? "") as Promise<Resource | null>).then(row => {
      if (!active) return;
      if (!row || row.id !== ctx.resourceId) throw new Error("Database not found.");
      if (!DB_TYPES.some(t => t.value === JSON.parse(row.configJson).dbType)) throw new Error("Unknown database type.");
      setResource(row);
    }).catch(err => { if (active) setError(String(err)); });
    return () => { active = false; };
  }, [ctx.resourceId]);
  return (
    <SettingsPanel title="Connection" className="db-connection-settings">
      {error ? <p className="db-connection__error mt-4 text-destructive" role="alert">{error}</p>
        : !resource || resource.id !== ctx.resourceId ? <p className="db-connection__loading mt-4">Loading connection…</p>
        : <DbConnectionSection key={resource.id} resource={resource} ctx={ctx} />}
    </SettingsPanel>
  );
}

const DB_TYPES = [
  { value: "sqlite", label: "SQLite" },
  { value: "mysql", label: "MySQL" },
  { value: "postgres", label: "PostgreSQL" },
  { value: "supabase", label: "Supabase" },
  { value: "d1", label: "D1" },
] as const;

type DbType = (typeof DB_TYPES)[number]["value"];

function DbConnectionSection({ resource, ctx }: { resource: Resource; ctx: AppletCtx }) {
  const config = JSON.parse(resource.configJson) as Record<string, unknown>;
  const dbType = config.dbType as DbType;

  // MySQL / PostgreSQL fields
  const [host, setHost] = useState((config.host as string) || "");
  const [port, setPort] = useState(String(config.port || (dbType === "mysql" ? 3306 : 5432)));
  const [database, setDatabase] = useState((config.database as string) || "");
  const [user, setUser] = useState((config.user as string) || "");
  const [password, setPassword] = useState("");
  // Core connects to another computer over SSL only; without a saved value it decides by the host.
  const [ssl, setSsl] = useState(config.ssl === undefined ? !/^(localhost|127\.|::1$)/i.test(String(config.host ?? "")) : !!config.ssl);

  // SQLite fields
  const filePath = (config.filePath as string) || "";
  const encrypted = !!(config.encrypted);

  // Supabase fields
  const [supabaseUrl, setSupabaseUrl] = useState((config.url as string) || "");
  const [anonKey, setAnonKey] = useState("");

  // D1 fields
  const [accountId, setAccountId] = useState((config.accountId as string) || "");
  const [databaseId, setDatabaseId] = useState((config.databaseId as string) || "");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  // Reset success message after a delay
  useEffect(() => {
    if (!success) return;
    const t = setTimeout(() => setSuccess(false), 2000);
    return () => clearTimeout(t);
  }, [success]);

  const handleSave = async () => {
    setError(null);
    setSaving(true);
    setSuccess(false);
    let savedConfig = false;

    try {
      let updatedConfig: Record<string, unknown> = { dbType };
      let secret = "";

      if (dbType === "mysql" || dbType === "postgres") {
        if (!host.trim()) { setError("Host is required."); setSaving(false); return; }
        if (!database.trim()) { setError("Database name is required."); setSaving(false); return; }
        if (!user.trim()) { setError("Username is required."); setSaving(false); return; }
        if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
          setError("Port must be between 1 and 65535."); return;
        }
        updatedConfig = {
          ...updatedConfig,
          host: host.trim(),
          port: Number(port),
          database: database.trim(),
          user: user.trim(),
          ssl,
        };
        secret = password;
      } else if (dbType === "sqlite") {
        updatedConfig = { ...updatedConfig, filePath, encrypted };
      } else if (dbType === "supabase") {
        if (!supabaseUrl.trim()) { setError("Project URL is required."); setSaving(false); return; }
        updatedConfig = { ...updatedConfig, url: supabaseUrl.trim() };
        secret = anonKey;
      } else if (dbType === "d1") {
        if (!accountId.trim()) { setError("Account ID is required."); setSaving(false); return; }
        if (!databaseId.trim()) { setError("Database ID is required."); setSaving(false); return; }
        updatedConfig = { ...updatedConfig, accountId: accountId.trim(), databaseId: databaseId.trim() };
      }

      if (!ctx.sdk.resource) throw new Error("Connection settings are unavailable.");
      await ctx.sdk.resource.setConfig(resource.id, updatedConfig);
      savedConfig = true;
      if (secret) await ctx.methods.saveConnectionSecret({ resourceId: resource.id, secret });
      // The settings only suggest a database: Core asks before it uses another one.
      await ctx.sdk.sqlConnection?.choose({ replace: true });
      setSuccess(true);
      setPassword("");
      setAnonKey("");
      ctx.views?.post("database-changed", resource.id);
    } catch (err) {
      setError(savedConfig ? `The settings are saved, but not in use yet. ${String(err)}` : String(err));
    } finally {
      setSaving(false);
    }
  };

  const dbTypeLabel = DB_TYPES.find((t) => t.value === dbType)?.label || dbType;

  return (
    <div className="db-connection mt-4 space-y-4">
      {/* Connection card */}
      <div className="rounded-lg border border-border bg-card p-4 space-y-4">
        {/* DB type badge */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-primary/10 px-2 py-0.5 font-medium text-primary">
              {dbTypeLabel}
            </span>
            {encrypted && dbType === "sqlite" && (
              <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-500">
                Encrypted
              </span>
            )}
          </div>
        </div>

        {/* SQLite fields */}
        {dbType === "sqlite" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>File Path</Label>
              <div className="truncate rounded-md bg-foreground/[0.03] px-3 py-2 opacity-70">
                {filePath || "N/A"}
              </div>
            </div>
          </div>
        )}

        {/* MySQL / PostgreSQL fields */}
        {(dbType === "mysql" || dbType === "postgres") && (
          <div className="space-y-3">
            <div className="grid grid-cols-[1fr_90px] gap-2">
              <div className="space-y-1.5">
                <Label>Host</Label>
                <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="localhost"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Port</Label>
                <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder={dbType === "mysql" ? "3306" : "5432"}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Database</Label>
                <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  value={database}
                  onChange={(e) => setDatabase(e.target.value)}
                  placeholder="my_database"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Username</Label>
                <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  value={user}
                  onChange={(e) => setUser(e.target.value)}
                  placeholder="root"
                />
              </div>
            </div>
            <div className="grid grid-cols-[1fr_auto] items-end gap-3">
              <div className="space-y-1.5">
                <Label>Password</Label>
                <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Leave blank to keep the saved secret"
                />
              </div>
              <label className="flex h-9 cursor-pointer items-center gap-2 select-none">
                <Switch checked={ssl} onCheckedChange={setSsl} />
                <span className="font-medium opacity-70">SSL</span>
              </label>
            </div>
          </div>
        )}

        {/* Supabase fields */}
        {dbType === "supabase" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Project URL</Label>
              <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://abc123.supabase.co"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Anon Key</Label>
              <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                type="password"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder="Leave blank to keep the saved secret"
              />
            </div>
          </div>
        )}

        {/* D1 fields */}
        {dbType === "d1" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Account ID</Label>
                <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder="Cloudflare account ID"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Database ID</Label>
                <Input autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  value={databaseId}
                  onChange={(e) => setDatabaseId(e.target.value)}
                  placeholder="D1 database ID"
                />
              </div>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">
            {error}
          </p>
        )}

        {/* Success */}
        {success && (
          <p className="rounded-md bg-emerald-500/10 px-3 py-2 text-emerald-500">
            Saved successfully.
          </p>
        )}

        {/* What may be done to the database on this computer */}
        <div className="flex justify-end gap-2">
          <Button className="db-connection__access" size="sm" variant="outline" disabled={saving} onClick={() => {
            setError(null);
            void ctx.sdk.sqlConnection?.settings()
              .then(() => ctx.views?.post("database-changed", resource.id))
              .catch((err) => setError(String(err)));
          }}>
            Access on this computer…
          </Button>
        {/* Save button */}
        {dbType !== "sqlite" && <>
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Save size={13} />
            )}
            {saving ? "Saving..." : "Save"}
          </Button>
        </>}
        </div>
      </div>
    </div>
  );
}
