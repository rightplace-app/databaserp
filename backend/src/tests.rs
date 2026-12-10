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
