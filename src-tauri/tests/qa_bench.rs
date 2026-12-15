//! Reproducible storage benchmark. Does not run a clipboard listener, touch the
//! normal profile, launch Tauri or time a browser. See scripts/qa/README.md.
use std::path::PathBuf;
use std::time::Instant;

use nexus_lib::domain::{Cursor, Kind, Meta, NewItem, Query, SortBy};
use nexus_lib::infra::db::{self, items};
use nexus_lib::util;
use serde_json::{json, Value};

const WARMUPS: usize = 4;
const SAMPLES: usize = 32;
const PAGE: u32 = 80;

struct Scratch(PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        // The pool and connection are dropped before this unique directory.
        if let Err(e) = std::fs::remove_dir_all(&self.0) {
            eprintln!("Could not remove temporary benchmark directory: {e}");
        }
    }
}

fn seed(conn: &mut rusqlite::Connection, n: i64) {
    for first in (0..n).step_by(2000) {
        let tx = conn.transaction().unwrap();
        for i in first..(first + 2000).min(n) {
            // Equal-size buckets exercise common and selective searches. Repeated
            // timestamps, tied ranks, and pins make boundary bugs observable.
            let text = format!(
                "Studio notebook {i:07} group{:03} desk{:02} team{} · {}",
                i % 1000,
                i % 100,
                i % 10,
                if i % 100 == 0 {
                    "یادداشت فارسی"
                } else {
                    "Weekly review"
                }
            );
            let row = NewItem {
                kind: Kind::Text,
                preview: text.clone(),
                bytes: text.len() as i64,
                hash: util::hash_bytes(text.as_bytes()),
                body: Some(text),
                blob: None,
                meta: Meta::default(),
                source_app: Some("fixture.exe".into()),
                source_title: None,
                sensitive: false,
            };
            let result = items::insert(&tx, &row, None, 1_730_000_000_000 + i / 10).unwrap();
            assert!(result.is_new());
            if i % 197 == 0 {
                items::set_pinned(&tx, result.id(), true).unwrap();
            }
        }
        tx.commit().unwrap();
    }
}

fn measure(
    conn: &rusqlite::Connection,
    make_query: impl Fn(usize) -> Query,
    expected_rows: i64,
) -> Value {
    let mut micros = Vec::<u64>::with_capacity(SAMPLES);
    for j in 0..(WARMUPS + SAMPLES) {
        let q = make_query(j);
        let start = Instant::now();
        let page = items::list(conn, &q).unwrap();
        let elapsed = start.elapsed().as_micros() as u64;
        assert_eq!(page.items.len() as i64, expected_rows.min(PAGE as i64));
        if q.cursor.is_none() {
            assert_eq!(
                page.total,
                Some(expected_rows),
                "wrong count for {}",
                q.text
            );
        }
        if j >= WARMUPS {
            micros.push(elapsed);
        }
    }
    micros.sort_unstable();
    let percentile = |p: usize| micros[(SAMPLES * p).div_ceil(100) - 1];
    json!({
        "p50_us": percentile(50), "p95_us": percentile(95),
        "min_us": micros[0], "max_us": micros[SAMPLES - 1],
        "matches_or_remaining": expected_rows
    })
}

fn search(text: String) -> Query {
    Query {
        text,
        sort: SortBy::Relevance,
        limit: PAGE,
        ..Default::default()
    }
}

#[test]
#[ignore = "large, opt-in, on-disk storage benchmark"]
fn large_history() {
    let rows = std::env::var("NEXUS_BENCH_ROWS")
        .map(|v| v.parse::<i64>().expect("numeric NEXUS_BENCH_ROWS"))
        .unwrap_or(100_000);
    assert!(rows % 1000 == 0 && (100_000..=1_000_000).contains(&rows));
    let path = std::env::temp_dir().join(format!("nexus-qa-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&path).unwrap();
    let scratch = Scratch(path);
    let pool = db::open(&scratch.0.join("history.db")).unwrap();
    let mut conn = pool.get().unwrap();
    let started = Instant::now();
    seed(&mut conn, rows);
    let seed_ms = started.elapsed().as_millis();
    db::optimize(&conn).unwrap();
    let size = db::size_bytes(&conn).unwrap();

    // Use an actual deep timeline boundary; exclude the setup OFFSET from timing.
    let depth = rows * 9 / 10;
    let boundary = conn
        .query_row(
            "SELECT updated_at, id, pinned FROM items WHERE deleted_at IS NULL
          ORDER BY pinned DESC, updated_at DESC, id DESC LIMIT 1 OFFSET ?1",
            [depth - 1],
            |row| {
                Ok(Cursor {
                    key: row.get(0)?,
                    id: row.get(1)?,
                    pinned: row.get(2)?,
                    rank: None,
                })
            },
        )
        .unwrap();
    let deep_query = Query {
        cursor: Some(boundary),
        limit: PAGE,
        ..Default::default()
    };
    let first_deep = items::list(&conn, &deep_query).unwrap();
    let expected_id: i64 = conn
        .query_row(
            "SELECT id FROM items WHERE deleted_at IS NULL
          ORDER BY pinned DESC, updated_at DESC, id DESC LIMIT 1 OFFSET ?1",
            [depth],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(first_deep.items[0].id, expected_id);

    // Round-trip an actual cursor through JSON as the WebView does and verify
    // the entire tied-rank result set is reachable exactly once.
    let mut q = search("desk01".into());
    let mut seen = std::collections::HashSet::new();
    let mut second = None;
    loop {
        let page = items::list(&conn, &q).unwrap();
        for entry in page.items {
            assert!(entry.preview.contains("desk01"));
            assert!(seen.insert(entry.id), "repeated id across a page boundary");
        }
        let Some(c) = page.next else { break };
        assert!(c.rank.is_some(), "expected an opaque BM25 cursor");
        q.cursor = Some(serde_json::from_value(serde_json::to_value(c).unwrap()).unwrap());
        second.get_or_insert_with(|| q.clone());
    }
    assert_eq!(seen.len() as i64, rows / 100);
    let second = second.unwrap();

    let mut cases = serde_json::Map::new();
    cases.insert(
        "timeline_first".into(),
        measure(&conn, |_| Query::default(), rows),
    );
    cases.insert(
        "timeline_90_percent".into(),
        measure(&conn, |_| deep_query.clone(), rows - depth),
    );
    cases.insert(
        "fts_0_1_percent".into(),
        measure(&conn, |i| search(format!("group{i:03}")), rows / 1000),
    );
    cases.insert(
        "fts_1_percent".into(),
        measure(&conn, |i| search(format!("desk{i:02}")), rows / 100),
    );
    cases.insert(
        "fts_10_percent".into(),
        measure(&conn, |i| search(format!("team{}", i % 10)), rows / 10),
    );
    cases.insert(
        "fts_persian_phrase".into(),
        measure(&conn, |_| search("\"یادداشت فارسی\"".into()), rows / 100),
    );
    cases.insert(
        "fts_second_page".into(),
        measure(&conn, |_| second.clone(), rows / 100 - PAGE as i64),
    );
    cases.insert(
        "fts_no_hits".into(),
        measure(&conn, |i| search(format!("missing{i}")), 0),
    );

    // Unlike a token miss, symbol-only lookup may need a literal fallback.
    // Keep this separate from indexed FTS timings so a scan cannot hide there.
    cases.insert(
        "literal_emoji_no_hits".into(),
        measure(&conn, |_| search("🧭".into()), 0),
    );

    let report = json!({
        "scope": "Rust items::list, synthetic on-disk SQLite WAL, warm cache, no UI/IPC",
        "os": std::env::consts::OS, "arch": std::env::consts::ARCH,
        "debug_assertions": cfg!(debug_assertions), "sqlite": rusqlite::version(),
        "rows": rows, "db_bytes": size, "seed_ms": seed_ms,
        "page_size": PAGE, "warmups": WARMUPS, "samples_per_case": SAMPLES,
        "rank_pagination_unique": seen.len(), "cases": cases
    });
    let json = serde_json::to_string_pretty(&report).unwrap();
    println!("{json}");
    if let Some(path) = std::env::var_os("NEXUS_BENCH_REPORT") {
        std::fs::write(path, json).unwrap();
    }
}
