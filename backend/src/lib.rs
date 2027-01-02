//! `@rightplace/database` methods in Rust (profile `portable-wasm-v1`).
//!
//! A port of the Node sidecar methods in `../src/methods/`. Every Tauri
//! command the sidecar reached with `ctx.invoke(cmd, args)` goes through the
//! `core.invoke` command bridge (desktop-design.md section 23.1) with the same
//! args object; the commands are declared in `applet.json`
//! `portable.commands`.
//!
//! The Zod params schemas of the TypeScript dropped unknown keys before the
//! body ran, so the args here contain only the keys the schema declares.

mod approval;
mod js;

use js::{error_string, null_read_error, to_js_string, truthy};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

const APPLET_ID: &str = "@rightplace/database";

rp_applet_guest::methods! {
    health => health,
    saveConnectionSecret => save_connection_secret,
    getResourceContext => get_resource_context,
    query => query,
    execute => execute,
    checkApproval => check_approval,
    listTables => list_tables,
}

type R = Result<Value, MethodError>;

/// Copy the declared keys that are present; a missing required key is the
/// params validation failure the Zod schema raised.
fn pick(params: &Value, required: &[&str], optional: &[&str]) -> Result<Value, MethodError> {
    let object = params.as_object();
    let mut out = Map::new();
    for key in required {
        match object.and_then(|o| o.get(*key)) {
            Some(v) => {
                out.insert((*key).to_owned(), v.clone());
            }
            None => return Err(MethodError::invalid(format!("params.{key} is required"))),
        }
    }
    for key in optional {
        if let Some(v) = object.and_then(|o| o.get(*key)) {
            out.insert((*key).to_owned(), v.clone());
        }
    }
    Ok(Value::Object(out))
}

/// The `sqlConnection.*` rows run the Database commands' code on the invocation's Resource
/// (in-app layout); the params are checked here as the methods always did.
fn sql_row(ctx: &Ctx, row: &str, args: Value) -> R {
    let mut body = serde_json::Map::new();
    for key in ["sql", "params"] {
        if let Some(v) = args.get(key) {
            body.insert(key.to_owned(), v.clone());
        }
    }
    Ok(ctx.op(row, Value::Object(body))?)
}

fn health(ctx: &Ctx, _: Value) -> R {
    let applet = if ctx.applet_id.is_empty() { APPLET_ID.to_owned() } else { ctx.applet_id.clone() };
    Ok(json!({ "ok": true, "appletId": applet, "pid": 0, "nodeVersion": "unknown", "serverTs": rp_applet_guest::now_ms() as i64 }))
}

fn query(ctx: &Ctx, params: Value) -> R {
    sql_row(ctx, "sqlConnection.query", pick(&params, &["resourceId", "sql"], &["params"])?)
}

fn execute(ctx: &Ctx, params: Value) -> R {
    sql_row(ctx, "sqlConnection.execute", pick(&params, &["resourceId", "sql"], &["params"])?)
}

fn check_approval(ctx: &Ctx, params: Value) -> R {
    approval::check(ctx, params)
}

fn list_tables(ctx: &Ctx, params: Value) -> R {
    sql_row(ctx, "sqlConnection.listTables", pick(&params, &["resourceId"], &[])?)
}

fn get_resource_context(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, &["resourceId"], &[])?;
    let resource_id = args["resourceId"].as_str().unwrap_or_default().to_owned();
    let mut lines: Vec<String> = vec!["# Database".into(), String::new(), format!("- **Resource:** `{resource_id}`")];
    let markdown = |lines: &[String]| Ok(json!({ "markdown": format!("{}\n", lines.join("\n")) }));

    let row = match ctx.op("resources.get", json!({ "id": resource_id })).map_err(MethodError::from) {
        Ok(row) => row,
        Err(err) => {
            lines.push(format!("_(Could not load context: {})_", error_string(&err.message)));
            return markdown(&lines);
        }
    };
    if !truthy(&row) {
        lines.push("- **Status:** _(resource not found)_".into());
        return markdown(&lines);
    }
    if truthy(&row["name"]) {
        lines.push(format!("- **Name:** {}", to_js_string(&row["name"])));
    }
    if truthy(&row["environment"]) {
        lines.push(format!("- **Environment:** {}", to_js_string(&row["environment"])));
    }

    // `JSON.parse(row.configJson ?? "{}")`; a parse failure leaves `{}`.
    let cfg: Value = match &row["configJson"] {
        Value::Null => json!({}),
        Value::String(s) => serde_json::from_str(s).unwrap_or_else(|_| json!({})),
        _ => json!({}),
    };
    if cfg.is_null() {
        // `cfg.dbType` on null throws a TypeError that the outer catch reports.
        lines.push(format!("_(Could not load context: {})_", null_read_error("dbType")));
        return markdown(&lines);
    }

    let text = |lines: &mut Vec<String>, key: &str, label: &str, code: bool| {
        if truthy(&cfg[key]) {
            let value = to_js_string(&cfg[key]);
            lines.push(if code { format!("- **{label}:** `{value}`") } else { format!("- **{label}:** {value}") });
        }
    };
    text(&mut lines, "dbType", "Type", false);
    text(&mut lines, "host", "Host", true);
    if cfg["port"].is_number() {
        lines.push(format!("- **Port:** {}", to_js_string(&cfg["port"])));
    }
    text(&mut lines, "database", "Database", true);
    text(&mut lines, "user", "User", true);
    if let Some(ssl) = cfg["ssl"].as_bool() {
        lines.push(format!("- **SSL:** {}", if ssl { "yes" } else { "no" }));
    }
    text(&mut lines, "filePath", "File path", true);
    if let Some(encrypted) = cfg["encrypted"].as_bool() {
        lines.push(format!("- **Encrypted:** {}", if encrypted { "yes (SQLCipher)" } else { "no" }));
    }
    text(&mut lines, "url", "URL", true);
    text(&mut lines, "accountId", "Cloudflare account", true);
    text(&mut lines, "databaseId", "D1 database id", true);

    lines.push(String::new());
    lines.push("_Secrets are stored in the host vault and not echoed._".into());
    markdown(&lines)
}

#[cfg(test)]
mod tests;

fn save_connection_secret(ctx: &Ctx, params: Value) -> R {
    let id = ctx.resource_id.as_deref().ok_or_else(|| MethodError::invalid("Select a database."))?;
    if params["resourceId"].as_str() != Some(id) { return Err(MethodError::invalid("Database selection changed.")); }
    let secret = params["secret"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| MethodError::invalid("Missing secret."))?;
    let row = ctx.op("resources.get", json!({ "id": id }))?;
    let config: Value = serde_json::from_str(row["configJson"].as_str().unwrap_or_default())
        .map_err(|_| MethodError::invalid("Invalid connection."))?;
    let provider = config["dbType"].as_str().unwrap_or_default();
    let auth = match provider {
        "mysql" | "postgres" => "password",
        "supabase" => "api_key",
        _ => return Err(MethodError::invalid("Unsupported credential type.")),
    };
    // Kept at db-<id>, where Core's connection reads it.
    ctx.op("sqlConnection.storeSecret", json!({ "provider": provider, "authType": auth, "label": row["name"], "secret": secret }))?;
    Ok(json!({"saved":true}))
}
