import { useState, useEffect } from "react";
import { useTabActions } from "@/stores/tabAtoms";
import { hostInvoke as invoke } from "@rightplace/applet-host-compat/host-invoke";
import { Loader2, Save, Trash2 } from "lucide-react";
import {
  Button,
  Input,
  Label,
  Switch,
} from "@rightplace/ui";
import { EnvironmentSelect, type Environment } from "@/components/resource/NameEnvironmentRow";

interface Resource {
  id: string;
  projectId: string;
  name: string;
  resourceType: string;
  provider: string;
  environment: string | null;
  externalId: string | null;
  status: string | null;
  lastSeenAt: number | null;
  configJson: string;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
}

const DB_TYPES = [
  { value: "sqlite", label: "SQLite" },
  { value: "mysql", label: "MySQL" },
  { value: "postgres", label: "PostgreSQL" },
  { value: "supabase", label: "Supabase" },
  { value: "d1", label: "D1" },
] as const;

type DbType = (typeof DB_TYPES)[number]["value"];

export function DbConnectionSection({ resource, onUpdate }: { resourceId: string; resource: Resource; onUpdate: () => void }) {
  const { openTab } = useTabActions();

  // Parse existing config
  const config = (() => {
    try {
      return JSON.parse(resource.configJson) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  })();

  const dbType = (config.dbType as DbType) || "sqlite";

  // Editable resource-level fields
  const [name, setName] = useState(resource.name);
  const [environment, setEnvironment] = useState<Environment>(
    (resource.environment as Environment) || "production"
  );

  // MySQL / PostgreSQL fields
  const [host, setHost] = useState((config.host as string) || "");
  const [port, setPort] = useState(String(config.port ?? (dbType === "mysql" ? 3306 : 5432)));
  const [database, setDatabase] = useState((config.database as string) || "");
  const [user, setUser] = useState((config.user as string) || "");
  const [password, setPassword] = useState("");
  const [ssl, setSsl] = useState(!!(config.ssl));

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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Reset success message after a delay
  useEffect(() => {
    if (!success) return;
    const t = setTimeout(() => setSuccess(false), 2000);
    return () => clearTimeout(t);
  }, [success]);

  const handleSave = async () => {
    setError(null);
    setSaving(true);

    try {
      let updatedConfig: Record<string, unknown> = { dbType };
      let secret = "";
      let authType = "";
      let endpoint = "";

      if (dbType === "mysql" || dbType === "postgres") {
        if (!host.trim()) { setError("Host is required."); setSaving(false); return; }
        if (!database.trim()) { setError("Database name is required."); setSaving(false); return; }
        if (!user.trim()) { setError("Username is required."); setSaving(false); return; }
        updatedConfig = {
          ...updatedConfig,
          host: host.trim(),
          port: parseInt(port) || (dbType === "mysql" ? 3306 : 5432),
          database: database.trim(),
          user: user.trim(),
          ssl,
        };
        secret = password;
        authType = "password";
        endpoint = `${host.trim()}:${port}`;
      } else if (dbType === "sqlite") {
        updatedConfig = { ...updatedConfig, filePath, encrypted };
      } else if (dbType === "supabase") {
        if (!supabaseUrl.trim()) { setError("Project URL is required."); setSaving(false); return; }
        updatedConfig = { ...updatedConfig, url: supabaseUrl.trim() };
        secret = anonKey;
        authType = "api_key";
        endpoint = supabaseUrl.trim();
      } else if (dbType === "d1") {
        if (!accountId.trim()) { setError("Account ID is required."); setSaving(false); return; }
        if (!databaseId.trim()) { setError("Database ID is required."); setSaving(false); return; }
        updatedConfig = { ...updatedConfig, accountId: accountId.trim(), databaseId: databaseId.trim() };
        endpoint = `d1://${accountId.trim()}/${databaseId.trim()}`;
      }

      // Update the resource
      await invoke("cmd_update_resource", {
        id: resource.id,
        params: {
          name: name.trim() || resource.name,
          environment,
          configJson: JSON.stringify(updatedConfig),
        },
      });

      // Store credential only if user entered a new secret
      if (secret) {
        const credentialKey = `db-${resource.id}`;
        await invoke("cmd_store_db_credential", {
          key: credentialKey,
          provider: dbType,
          authType,
          label: name.trim() || resource.name,
          endpoint: endpoint || null,
          secret,
        });
      }

      setSuccess(true);
      setPassword("");
      setAnonKey("");
      onUpdate();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const dbTypeLabel = DB_TYPES.find((t) => t.value === dbType)?.label || dbType;

  return (
    <div className="space-y-4">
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

        {/* Name + Environment */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Database name"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Environment</Label>
            <EnvironmentSelect value={environment} onValueChange={setEnvironment} />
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
                <Input
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="localhost"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Port</Label>
                <Input
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder={dbType === "mysql" ? "3306" : "5432"}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Database</Label>
                <Input
                  value={database}
                  onChange={(e) => setDatabase(e.target.value)}
                  placeholder="my_database"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Username</Label>
                <Input
                  value={user}
                  onChange={(e) => setUser(e.target.value)}
                  placeholder="root"
                />
              </div>
            </div>
            <div className="grid grid-cols-[1fr_auto] items-end gap-3">
              <div className="space-y-1.5">
                <Label>Password</Label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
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
              <Input
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://abc123.supabase.co"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Anon Key</Label>
              <Input
                type="password"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder="••••••••"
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
                <Input
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder="Cloudflare account ID"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Database ID</Label>
                <Input
                  value={databaseId}
                  onChange={(e) => setDatabaseId(e.target.value)}
                  placeholder="D1 database ID"
                />
              </div>
            </div>
            <p>Choose the connection for this database in Settings → Connections → Cloud Servers.</p>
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

        {/* Save button */}
        <div className="flex justify-end">
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Save size={13} />
            )}
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>

      {/* Danger zone */}
      <div className="rounded-lg border border-destructive/20 p-4 space-y-3">
        <div>
          <p className="font-semibold text-destructive">Danger Zone</p>
          <p className="opacity-70 mt-0.5">
            Disconnect this database resource from the project.
          </p>
        </div>
        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  await invoke("cmd_delete_resource", { id: resource.id });
                  openTab(`/project/${resource.projectId}`);
                } catch (err) {
                  setError(String(err));
                } finally {
                  setDeleting(false);
                  setConfirmDelete(false);
                }
              }}
            >
              {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              {deleting ? "Disconnecting..." : "Confirm Disconnect"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmDelete(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmDelete(true)}
            className="border-destructive/30 text-destructive hover:bg-destructive/10"
          >
            <Trash2 size={13} />
            Disconnect Database
          </Button>
        )}
      </div>
    </div>
  );
}
