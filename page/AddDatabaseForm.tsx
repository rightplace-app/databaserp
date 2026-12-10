import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { hostInvoke, hostDialogOpen } from "@rightplace/applet-host-compat/host-invoke";
import { useAppletCtx } from "@rightplace/applet-host-compat/compat/appletCtx";
import { useProjectsSnapshot } from "@rightplace/applet-sdk/v2";
import { databasesPath } from "@/lib/resourcePaths";
import {
  Button,
  Input,
  Label,
  Switch,
  FilePathInput,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@rightplace/ui";
import { Database, X, Loader2, Check, ChevronDown } from "lucide-react";
import { pathBasename } from "@/lib/pathUtils";
import { NameEnvironmentRow, type Environment } from "@/components/resource/NameEnvironmentRow";

interface AddDatabaseFormProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  onCreated: (info?: { id: string; resourceType: string; name: string }) => void;
  embedded?: boolean;
}

const DB_TYPES = [
  { value: "sqlite", label: "SQLite", port: "" },
  { value: "mysql", label: "MySQL", port: "3306" },
  { value: "postgres", label: "PostgreSQL", port: "5432" },
  { value: "supabase", label: "Supabase", port: "" },
  { value: "d1", label: "D1", port: "" },
] as const;

type DbType = (typeof DB_TYPES)[number]["value"];

const SQLITE_EXTENSIONS = [".sqlite", ".db", ".sqlite3", ".db3"];

const MIN_ENCRYPTION_KEY_LENGTH = 8;

export default function AddDatabaseForm({
  open,
  onClose,
  projectId,
  onCreated,
  embedded,
}: AddDatabaseFormProps) {
  const ctx = useAppletCtx();
  const projects = useProjectsSnapshot(ctx);
  const project = projects.find((p) => p.id === projectId);
  const [dbType, setDbType] = useState<DbType>("sqlite");
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState<Environment>("production");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // MySQL / PostgreSQL fields
  const [host, setHost] = useState("");
  const [port, setPort] = useState("3306");
  const [database, setDatabase] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [ssl, setSsl] = useState(false);

  // SQLite fields — open existing
  const [filePath, setFilePath] = useState("");

  // SQLite fields — create new
  const [sqliteMode, setSqliteMode] = useState<"open" | "create">("create");
  const [sqliteFolder, setSqliteFolder] = useState("");
  const [sqliteFileName, setSqliteFileName] = useState("");
  const [sqliteExt, setSqliteExt] = useState(".sqlite");
  const [extDropdownOpen, setExtDropdownOpen] = useState(false);
  const extRef = useRef<HTMLDivElement>(null);

  // SQLite encryption (shared between open/create)
  const [encrypted, setEncrypted] = useState(false);
  const [dbKey, setDbKey] = useState("");

  // Supabase fields
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [anonKey, setAnonKey] = useState("");

  // D1 fields
  const [accountId, setAccountId] = useState("");
  const [databaseId, setDatabaseId] = useState("");

  // Default SQLite folder inside rightplace (see resourcePaths.ts)
  const defaultFolder = useMemo(() => {
    if (!project?.folderPath) return "";
    return databasesPath(project.folderPath);
  }, [project?.folderPath]);

  // Pre-fill folder when modal opens and folder is empty
  useEffect(() => {
    if (open && defaultFolder && !sqliteFolder) {
      setSqliteFolder(defaultFolder);
    }
  }, [open, defaultFolder]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close extension dropdown on outside click
  useEffect(() => {
    if (!extDropdownOpen) return;
    function handleClick(e: MouseEvent) {
      if (extRef.current && !extRef.current.contains(e.target as Node)) {
        setExtDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [extDropdownOpen]);

  const reset = useCallback(() => {
    setDbType("sqlite");
    setName("");
    setEnvironment("production");
    setError(null);
    setSaving(false);
    setHost("");
    setPort("3306");
    setDatabase("");
    setUser("");
    setPassword("");
    setSsl(false);
    setFilePath("");
    setSqliteMode("create");
    setSqliteFolder(defaultFolder);
    setSqliteFileName("");
    setSqliteExt(".sqlite");
    setExtDropdownOpen(false);
    setEncrypted(false);
    setDbKey("");
    setSupabaseUrl("");
    setAnonKey("");
    setAccountId("");
    setDatabaseId("");
  }, [defaultFolder]);

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleTypeChange = (type: DbType) => {
    setDbType(type);
    setError(null);
    const info = DB_TYPES.find((t) => t.value === type);
    if (info?.port) setPort(info.port);
  };

  /** Resolved full path for SQLite create mode */
  const sqliteCreatePath = sqliteFolder && sqliteFileName
    ? `${sqliteFolder.replace(/\/+$/, "")}/${sqliteFileName.trim()}${sqliteExt}`
    : "";

  /** Resolved SQLite path for either mode */
  const resolvedSqlitePath = sqliteMode === "create" ? sqliteCreatePath : filePath.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validate
    if (dbType === "mysql" || dbType === "postgres") {
      if (!host.trim()) { setError("Host is required."); return; }
      if (!database.trim()) { setError("Database name is required."); return; }
      if (!user.trim()) { setError("Username is required."); return; }
    } else if (dbType === "sqlite") {
      if (sqliteMode === "create") {
        if (!sqliteFolder.trim()) { setError("Folder is required."); return; }
        if (!sqliteFileName.trim()) { setError("File name is required."); return; }
      } else {
        if (!filePath.trim()) { setError("File path is required."); return; }
      }
      if (encrypted) {
        if (!dbKey) { setError("Encryption key is required."); return; }
        if (dbKey.length < MIN_ENCRYPTION_KEY_LENGTH) {
          setError(`Encryption key must be at least ${MIN_ENCRYPTION_KEY_LENGTH} characters.`);
          return;
        }
      }
    } else if (dbType === "supabase") {
      if (!supabaseUrl.trim()) { setError("Project URL is required."); return; }
      if (!anonKey.trim()) { setError("Anon key is required."); return; }
    } else if (dbType === "d1") {
      if (!accountId.trim()) { setError("Account ID is required."); return; }
      if (!databaseId.trim()) { setError("Database ID is required."); return; }
    }

    setSaving(true);
    try {
      let configJson: Record<string, unknown> = { dbType };
      let secret = "";
      let authType = "";
      let endpoint = "";

      if (dbType === "mysql" || dbType === "postgres") {
        configJson = { ...configJson, host: host.trim(), port: parseInt(port) || (dbType === "mysql" ? 3306 : 5432), database: database.trim(), user: user.trim(), ssl };
        secret = password;
        authType = "password";
        endpoint = `${host.trim()}:${port}`;
      } else if (dbType === "sqlite") {
        const finalPath = resolvedSqlitePath;
        configJson = { ...configJson, filePath: finalPath, created: sqliteMode === "create", encrypted };
        secret = encrypted ? dbKey : "";
        authType = "encryption_key";
        endpoint = finalPath;
      } else if (dbType === "supabase") {
        configJson = { ...configJson, url: supabaseUrl.trim() };
        secret = anonKey;
        authType = "api_key";
        endpoint = supabaseUrl.trim();
      } else if (dbType === "d1") {
        configJson = { ...configJson, accountId: accountId.trim(), databaseId: databaseId.trim() };
        endpoint = `d1://${accountId.trim()}/${databaseId.trim()}`;
      }

      const resourceName = name.trim() || defaultName();

      // 0. Create SQLite file (create mode only)
      if (dbType === "sqlite" && sqliteMode === "create") {
        await hostInvoke("cmd_create_sqlite_file", {
          filePath: resolvedSqlitePath,
          dbKey: encrypted ? dbKey : null,
        });
      }

      // 1. Create resource
      const resource = await hostInvoke<{ id: string }>("cmd_create_resource", {
        params: {
          projectId,
          name: resourceName,
          resourceType: "database",
          provider: dbType,
          environment,
          status: "active",
          configJson: JSON.stringify(configJson),
          origin: "core/add_database",
        },
      });

      // 2. Store credential (if there's a secret)
      const credentialKey = `db-${resource.id}`;
      if (secret) {
        await hostInvoke("cmd_store_db_credential", {
          key: credentialKey,
          provider: dbType,
          authType,
          label: resourceName,
          endpoint: endpoint || null,
          secret,
        });
      }

      // 3. Create connection record
      await hostInvoke("cmd_create_connection", {
        params: {
          projectId,
          resourceId: resource.id,
          connectionType: "database",
          name: resourceName,
          endpoint: endpoint || null,
          configJson: JSON.stringify({ dbType }),
          credentialKey: secret ? credentialKey : null,
        },
      });

      reset();
      onCreated({ id: resource.id, resourceType: "database", name: resourceName });
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  function defaultName(): string {
    if (dbType === "mysql" || dbType === "postgres") return database.trim() || host.trim();
    if (dbType === "sqlite") {
      if (sqliteMode === "create") return sqliteFileName.trim() || "SQLite";
      return pathBasename(filePath.trim(), "SQLite");
    }
    if (dbType === "supabase") return supabaseUrl.trim().replace(/^https?:\/\//, "").split(".")[0] || "Supabase";
    if (dbType === "d1") return databaseId.trim() || "D1";
    return "Database";
  }

  const canSubmit = (() => {
    if (dbType === "mysql" || dbType === "postgres") return !!(host.trim() && database.trim() && user.trim());
    if (dbType === "sqlite") {
      const hasPath = sqliteMode === "create"
        ? !!(sqliteFolder.trim() && sqliteFileName.trim())
        : !!filePath.trim();
      if (!hasPath) return false;
      if (encrypted && dbKey.length < MIN_ENCRYPTION_KEY_LENGTH) return false;
      return true;
    }
    if (dbType === "supabase") return !!(supabaseUrl.trim() && anonKey.trim());
    if (dbType === "d1") return !!(accountId.trim() && databaseId.trim());
    return false;
  })();

  if (!open) return null;

  const formContent = (
    <form onSubmit={handleSubmit} className={embedded ? "flex flex-1 flex-col" : "flex h-[460px] flex-col"}>
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
        {/* Type selector */}
        <div className="space-y-1.5">
          <Label>Database Type</Label>
          <Tabs value={dbType} onValueChange={(v) => handleTypeChange(v as DbType)}>
            <TabsList className="w-full h-8">
              {DB_TYPES.map(({ value, label }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="flex-1 h-7 px-3 tracking-tight data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none"
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        {/* Dynamic fields */}
        <div className="space-y-4">
        {(dbType === "mysql" || dbType === "postgres") && (
          <>
            <div className="grid grid-cols-[1fr_90px] gap-2">
              <div className="space-y-1.5">
                <Label>Host</Label>
                <Input
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="localhost"
                  autoFocus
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
                  placeholder="Enter password"
                />
              </div>
              <label className="flex h-9 cursor-pointer items-center gap-2 select-none">
                <Switch checked={ssl} onCheckedChange={setSsl} />
                <span className="font-medium">SSL</span>
              </label>
            </div>
          </>
        )}

        {dbType === "sqlite" && (
          <>
            {/* Open / Create toggle */}
            <Tabs value={sqliteMode} onValueChange={(v) => { setSqliteMode(v as "open" | "create"); setError(null); }}>
              <TabsList className="w-full h-8">
                <TabsTrigger
                  value="create"
                  className="flex-1 h-7 px-3 tracking-tight data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none"
                >
                  Create New
                </TabsTrigger>
                <TabsTrigger
                  value="open"
                  className="flex-1 h-7 px-3 tracking-tight data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none"
                >
                  Open Existing
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {sqliteMode === "create" ? (
              <>
                {/* Folder */}
                <div className="space-y-1.5">
                  <Label>Folder</Label>
                  <FilePathInput
                    value={sqliteFolder}
                    onChange={setSqliteFolder}
                    onBrowse={async () => {
                      const selected = await hostDialogOpen({
                        directory: true,
                        multiple: false,
                        title: "Select folder for new database",
                      });
                      return typeof selected === "string" ? selected : null;
                    }}
                    placeholder="Select a folder"
                    autoFocus
                  />
                </div>
                {/* File name + extension */}
                <div className="grid grid-cols-[1fr_110px] gap-2">
                  <div className="space-y-1.5">
                    <Label>File Name</Label>
                    <Input
                      value={sqliteFileName}
                      onChange={(e) => setSqliteFileName(e.target.value.replace(/[^a-zA-Z0-9_\-]/g, ""))}
                      placeholder="my_database"
                    />
                  </div>
                  <div className="relative space-y-1.5" ref={extRef}>
                    <Label>Extension</Label>
                    <div className="flex">
                      <Input
                        value={sqliteExt}
                        onChange={(e) => {
                          let v = e.target.value;
                          if (v && !v.startsWith(".")) v = "." + v;
                          setSqliteExt(v);
                        }}
                        className="rounded-r-none pr-7"
                      />
                      <button
                        type="button"
                        onClick={() => setExtDropdownOpen((v) => !v)}
                        className="flex h-9 w-8 shrink-0 items-center justify-center rounded-r-lg border border-l-0 border-border bg-input/10 hover:bg-foreground/[0.06]"
                      >
                        <ChevronDown size={12} className="opacity-70" />
                      </button>
                    </div>
                    {extDropdownOpen && (
                      <div className="absolute right-0 top-full z-50 mt-1 w-full rounded-lg border border-border bg-card py-1 shadow-sm">
                        {SQLITE_EXTENSIONS.map((ext) => (
                          <button
                            key={ext}
                            type="button"
                            onClick={() => { setSqliteExt(ext); setExtDropdownOpen(false); }}
                            className="flex w-full items-center px-3 py-1.5 text-left hover:bg-foreground/[0.05]"
                          >
                            {ext}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                {/* Preview path */}
                {sqliteCreatePath && (
                  <p className="truncate rounded-md bg-foreground/[0.03] px-3 py-2">
                    {sqliteCreatePath}
                  </p>
                )}
              </>
            ) : (
              /* Open existing */
              <div className="space-y-1.5">
                <Label>File Path</Label>
                <FilePathInput
                  value={filePath}
                  onChange={setFilePath}
                  onBrowse={async () => {
                    const selected = await hostDialogOpen({
                      multiple: false,
                      title: "Select SQLite Database",
                      filters: [
                        { name: "SQLite", extensions: ["db", "sqlite", "sqlite3", "db3", "s3db", "sl3"] },
                        { name: "All Files", extensions: ["*"] },
                      ],
                    });
                    return typeof selected === "string" ? selected : null;
                  }}
                  placeholder="/path/to/database.db"
                  autoFocus
                />
              </div>
            )}

            {/* Encryption toggle */}
            <div className="space-y-3">
              <label className="flex cursor-pointer items-center gap-2.5 select-none">
                <Switch
                  checked={encrypted}
                  onCheckedChange={(v) => { setEncrypted(v); if (!v) setDbKey(""); }}
                />
                <span className="font-medium">Encryption</span>
              </label>
              {encrypted && (
                <div className="space-y-1.5">
                  <Label>Encryption Key</Label>
                  <Input
                    type="password"
                    value={dbKey}
                    onChange={(e) => setDbKey(e.target.value)}
                    placeholder={`Min ${MIN_ENCRYPTION_KEY_LENGTH} characters`}
                  />
                  {dbKey.length > 0 && dbKey.length < MIN_ENCRYPTION_KEY_LENGTH && (
                    <p className="text-destructive">
                      {MIN_ENCRYPTION_KEY_LENGTH - dbKey.length} more character{MIN_ENCRYPTION_KEY_LENGTH - dbKey.length !== 1 ? "s" : ""} required
                    </p>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {dbType === "supabase" && (
          <>
            <div className="space-y-1.5">
              <Label>Project URL</Label>
              <Input
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://abc123.supabase.co"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label>Anon Key</Label>
              <Input
                type="password"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder="eyJ..."
              />
            </div>
          </>
        )}

        {dbType === "d1" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Account ID</Label>
                <Input
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder="Cloudflare account ID"
                  autoFocus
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
          </>
        )}
        </div>

        {/* Name + Environment */}
        <NameEnvironmentRow
          name={name}
          onNameChange={setName}
          environment={environment}
          onEnvironmentChange={setEnvironment}
          nameOptional
          namePlaceholder={defaultName() || "Database name"}
        />

        {/* Error */}
        {error && (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">
            {error}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="flex gap-2 px-5 py-4">
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={handleClose}
          disabled={saving}
          className="flex-1"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="lg"
          disabled={saving || !canSubmit}
          className="flex-1"
        >
          {saving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Check size={14} />
          )}
          {saving ? "Adding..." : "Add Database"}
        </Button>
      </div>
    </form>
  );

  if (embedded) return formContent;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={handleClose} />
      <div
        className="relative w-full max-w-[560px] rounded-xl border border-border/40 bg-background p-0 shadow-sm"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10">
              <Database size={15} className="text-primary" />
            </div>
            <h2 className="font-semibold tracking-tight">Add Database</h2>
          </div>
          <button
            onClick={handleClose}
            className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-foreground/5"
          >
            <X size={14} className="opacity-70" />
          </button>
        </div>

        {/* Body */}
        {formContent}
      </div>
    </div>,
    document.body,
  );
}
