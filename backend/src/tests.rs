//! TS-vs-Rust parity. `parity.json` was recorded by running the TypeScript
//! handlers (`../src/methods/*.ts`) with a fake ctx whose `invoke` records the
//! command and args and replays scripted replies. Each case is replayed here:
//! the exact `core.invoke` requests must match, and so must the result or the
//! error message.

use super::*;
use rp_applet_guest::testing::set_op_handler;
use std::cell::RefCell;
use std::rc::Rc;

fn ctx() -> Ctx {
    Ctx { applet_id: APPLET_ID.to_owned(), resource_id: None }
}

#[test]
fn replays_every_recorded_typescript_case() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("../parity.json")).unwrap();
    assert!(cases.len() >= 20);
    for case in cases {
        let name = case["name"].as_str().unwrap().to_owned();
        let verb = case["verb"].as_str().unwrap();
        let replies: Vec<Value> = case["replies"].as_array().unwrap().clone();
        let seen: Rc<RefCell<Vec<Value>>> = Rc::default();
        let queue = Rc::new(RefCell::new(replies.into_iter()));
        let (seen_in, queue_in) = (seen.clone(), queue.clone());
        set_op_handler(move |op, params| {
            assert_eq!(op, "core.invoke");
            seen_in.borrow_mut().push(json!({ "cmd": params["cmd"], "args": params["args"] }));
            match queue_in.borrow_mut().next() {
                Some(reply) if reply.get("err").is_some() => Err(("failed".into(), reply["err"].as_str().unwrap().into())),
                Some(reply) => Ok(reply["ok"].clone()),
                None => Ok(Value::Null),
            }
        });
        let handler = RP_METHODS.iter().find(|(v, _)| *v == verb).unwrap().1;
        let outcome = handler(&ctx(), case["params"].clone());
        assert_eq!(Value::Array(seen.borrow().clone()), case["calls"], "{name}: core.invoke requests");
        match (&case["error"], outcome) {
            (Value::Null, Ok(result)) => assert_eq!(result, case["result"], "{name}: result"),
            (Value::String(message), Err(err)) => assert_eq!(&err.message, message, "{name}: error"),
            (expected, got) => panic!("{name}: expected {expected:?}, got {got:?}"),
        }
    }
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
    set_op_handler(|_, params| {
        assert_eq!(params["args"], json!({ "resourceId": "R" }));
        Ok(json!([]))
    });
    list_tables(&ctx(), json!({ "resourceId": "R", "extra": 1 })).unwrap();
}
