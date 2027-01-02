//! TS-vs-Rust parity. `parity.json` was recorded by running the TypeScript
//! handlers (`../src/methods/*.ts`) with a fake ctx whose `invoke` records the
//! command and args and replays scripted replies. Each case is replayed here:
//! the exact `core.invoke` requests must match, and so must the result or the
//! error message.

use super::*;
use rp_applet_guest::testing::set_op_handler;

fn ctx() -> Ctx {
    Ctx { applet_id: APPLET_ID.to_owned(), resource_id: None }
}

#[test]
fn health_matches_the_documented_shape() {
    let out = health(&ctx(), json!({})).unwrap();
    assert_eq!(out["ok"], true);
    assert_eq!(out["appletId"], APPLET_ID);
    assert_eq!(out["pid"], 0);
    assert_eq!(out["nodeVersion"], "unknown");
    assert!(out["serverTs"].is_i64());
    let anon = health(&Ctx::default(), json!({})).unwrap();
    assert_eq!(anon["appletId"], APPLET_ID);
}

#[test]
fn missing_required_params_are_invalid() {
    let err = query(&ctx(), json!({ "resourceId": "R" })).unwrap_err();
    assert_eq!(err.code.as_deref(), Some("invalid_params"));
}


#[test]
fn unknown_keys_never_reach_the_command() {
    set_op_handler(|op, params| {
        assert_eq!(op, "sqlConnection.listTables");
        assert_eq!(*params, json!({}));
        Ok(json!([]))
    });
    list_tables(&ctx(), json!({ "resourceId": "R", "extra": 1 })).unwrap();
}

#[test]
fn sql_that_deletes_is_told_from_sql_that_does_not() {
    for sql in [
        "INSERT INTO t VALUES (1)", "update t set deleted_at = 1 where id = ?;", "CREATE TABLE a (id INT)",
        "ALTER TABLE a ADD COLUMN b TEXT", "ALTER TABLE a RENAME TO c",
    ] {
        assert!(approval::keeps(sql), "{sql}");
    }
    for sql in [
        "", "DELETE FROM t", "drop table t", "TRUNCATE t", "REPLACE INTO t VALUES (1)", "INSERT OR REPLACE INTO t VALUES (1)",
        "INSERT INTO t VALUES (1); DELETE FROM t", "INSERT INTO t VALUES (1); PREPARE s FROM @x", "WITH x AS (SELECT 1) DELETE FROM t",
        "/* INSERT */ DELETE FROM t", "/*!50000 DROP TABLE t */", "ALTER TABLE a DROP COLUMN b", "ALTER TABLE a ALTER COLUMN b TYPE INT",
        "ALTER TABLE a MODIFY b TINYINT", "CREATE TRIGGER x AFTER INSERT ON t BEGIN SELECT 1; END", "CALL clean()", "EXECUTE s", "VACUUM",
        "/* UPDATE */ CALL clean()", "-- INSERT INTO\nEXECUTE s", "/* UPDATE */ ALTER TABLE a ALTER COLUMN b TYPE INT", "UPDATE t SET a = 1 -- x", "'UPDATE' CALL x()",
    ] {
        assert!(!approval::keeps(sql), "{sql}");
    }
}

#[test]
fn the_person_sees_the_sql_and_the_rows_that_go() {
    use std::{cell::RefCell, rc::Rc};
    let left = Rc::new(RefCell::new(2));
    let now = left.clone();
    set_op_handler(move |op, params| {
        assert_eq!(op, "sqlConnection.query", "the check only reads");
        match params["sql"].as_str().unwrap() {
            "SELECT COUNT(*) AS n FROM logs WHERE kind = ?" => Ok(json!({ "rows": [{ "n": *now.borrow() }] })),
            "SELECT * FROM logs WHERE kind = ? LIMIT 500" => Ok(json!({ "rows": [{ "id": *now.borrow() }] })),
            "SELECT COUNT(*) AS n FROM `logs`" => Ok(json!({ "rows": [{ "n": "7" }] })),
            "SELECT * FROM `logs` LIMIT 500" => Ok(json!({ "rows": [] })),
            _ => Err(("failed".to_owned(), "no such table".to_owned())),
        }
    });
    let ask = |sql: &str, values: Value| check_approval(&ctx(), json!({ "method": "@rightplace/database.execute", "params": { "sql": sql, "params": values }, "caller": { "kind": "agent" } })).unwrap();
    let asked = ask("delete FROM logs WHERE kind = ?;", json!(["old"]));
    assert_eq!(asked["title"], "Delete 2 rows of a table with SQL");
    assert_eq!(asked["items"], json!(["Rows of this table that go now: 2", "delete FROM logs WHERE kind = ?;", "Values: [\"old\"]"]));
    *left.borrow_mut() = 3;
    assert_ne!(ask("DELETE FROM logs WHERE kind = ?", json!(["old"]))["state"], asked["state"]);
    assert_eq!(ask("INSERT INTO logs VALUES (?)", json!(["old"]))["answer"], "run");
    assert_eq!(ask("drop table if exists `logs`", json!([]))["items"][0], "Rows of this table that go now: 7");
    let other = ask("DROP VIEW logs", json!([]));
    assert_eq!((other["answer"].as_str(), other["items"][1].as_str()), (Some("ask"), Some("DROP VIEW logs")));
    // Shown line by line as it runs, and nothing in it that does not show.
    assert_eq!(ask("DELETE -- all\n  FROM logs", json!([]))["items"], json!(["Which rows go could not be read, and is not compared before it runs.", "DELETE -- all", "  FROM logs"]));
    for hidden in ["DELETE FROM logs\u{202E}", "DELETE FROM lo\u{200B}gs", "DELETE FROM logs\u{7}"] {
        assert_eq!(ask(hidden, json!([]))["answer"], "refuse");
    }
    assert_eq!(ask(&format!("DELETE FROM t WHERE id IN ({})", "1,".repeat(20_000)), json!([]))["answer"], "refuse");
}
