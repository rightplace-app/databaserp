//! What the person is asked before an agent, or another Applet, runs SQL that deletes
//! (`approval: "check"`). It only reads. SQL that plainly adds or changes one thing runs
//! without a question; everything else is asked about, also what this cannot judge.

use crate::{sql_row, R};
use rp_applet_guest::Ctx;
use serde_json::{json, Value};
use std::hash::{DefaultHasher, Hash, Hasher};

const DELETES: &[&str] = &["DELETE", "DROP", "TRUNCATE", "REPLACE", "MERGE", "PURGE"];
/// The person reads the whole statement: 100 lines of 280 characters are shown.
const LINE: usize = 280;
const LINES: usize = 90;
/// Rows that are compared when the person has answered.
const ROWS: usize = 500;

/// The words of `sql` in capitals, in strings and comments too: a word too many only asks once more.
fn words(sql: &str) -> Vec<String> {
    sql.split(|c: char| !c.is_alphanumeric() && c != '_').filter(|word| !word.is_empty()).map(str::to_uppercase).collect()
}

fn one_statement(sql: &str) -> &str {
    sql.trim().trim_end_matches(';').trim_end()
}

/// Does `sql` plainly delete nothing?
pub fn keeps(sql: &str) -> bool {
    let words = words(sql);
    let has = |list: &[&str]| words.iter().any(|word| list.contains(&word.as_str()));
    if one_statement(sql).contains(';') || has(DELETES) {
        return false;
    }
    match (words.first().map(String::as_str), words.get(1).map(String::as_str)) {
        (Some("INSERT"), Some("INTO")) | (Some("UPDATE"), _) => true,
        (Some("CREATE"), Some("TABLE" | "INDEX" | "UNIQUE" | "VIEW" | "TEMP" | "TEMPORARY")) => !has(&["TRIGGER"]),
        (Some("ALTER"), Some("TABLE")) => has(&["ADD", "RENAME"]) && !has(&["MODIFY", "CHANGE", "TYPE", "ALTER_COLUMN"]) && words.iter().filter(|word| *word == "ALTER").count() == 1,
        _ => false,
    }
}

/// `FROM ...` of one plain `DELETE FROM ...`, whose rows a SELECT can read.
fn deleted_from(sql: &str) -> Option<&str> {
    let sql = one_statement(sql);
    let words = words(sql);
    let plain = words.first().is_some_and(|word| word == "DELETE")
        && words.get(1).is_some_and(|word| word == "FROM")
        && !sql.contains([';', '#'])
        && !sql.contains("--")
        && !sql.contains("/*")
        && !words.iter().any(|word| ["LIMIT", "ORDER", "RETURNING", "USING", "JOIN", "PARTITION"].contains(&word.as_str()));
    plain.then(|| sql[6..].trim_start())
}

/// How many rows go now, and a print of them; `None` when it cannot be told.
fn rows(ctx: &Ctx, from: &str, params: &Value) -> Option<(i64, String)> {
    let read = |sql: String| sql_row(ctx, "sqlConnection.query", json!({ "sql": sql, "params": params })).ok().map(|answer| answer["rows"].clone());
    let count = read(format!("SELECT COUNT(*) AS n {from}"))?;
    let count = &count[0]["n"];
    let count = count.as_i64().or_else(|| count.as_str()?.parse().ok())?;
    let mut shown: Vec<String> = read(format!("SELECT * {from} LIMIT {ROWS}"))?.as_array()?.iter().map(Value::to_string).collect();
    shown.sort();
    Some((count, shown.join("\n")))
}

fn lines(text: &str) -> Vec<String> {
    let text: Vec<char> = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().collect();
    text.chunks(LINE).map(|line| line.iter().collect()).collect()
}

pub fn check(ctx: &Ctx, params: Value) -> R {
    let refuse = |reason: &str| Ok(json!({ "answer": "refuse", "reason": reason }));
    let call = &params["params"];
    let (Some("@rightplace/database.execute"), Some(sql)) = (params["method"].as_str(), call["sql"].as_str()) else {
        return refuse("Database asks for nothing else.");
    };
    if keeps(sql) {
        return Ok(json!({ "answer": "run" }));
    }
    let values: Vec<&str> = call["params"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    let mut items = lines(sql);
    if !values.is_empty() {
        items.extend(lines(&format!("Values: {}", json!(values))));
    }
    if items.is_empty() || items.len() > LINES {
        return refuse("This SQL is too long to show to the person. Run it in smaller parts.");
    }
    let found = deleted_from(sql).and_then(|from| rows(ctx, from, &call["params"]));
    let (title, state) = match found {
        Some((count, print)) => {
            items.insert(0, format!("Rows it deletes now: {count}"));
            let mut hash = DefaultHasher::new();
            print.hash(&mut hash);
            (format!("Delete {count} {} with SQL", if count == 1 { "row" } else { "rows" }), format!("{count}:{:016x}", hash.finish()))
        }
        None => ("Run SQL that can delete data".to_owned(), String::new()),
    };
    Ok(json!({
        "answer": "ask", "action": "execute", "actionLabel": "Delete data with SQL", "title": title,
        "itemCount": items.len(), "items": items,
        "warning": "What it deletes cannot be brought back from here.",
        "state": state,
    }))
}
