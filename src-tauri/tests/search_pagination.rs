//! Regression tests for list_items' SQLite order, filters and IPC cursor.
//! All contents are synthetic. No OS clipboard or network access is needed.

use std::collections::HashSet;

use nexus_lib::domain::{Kind, Meta, NewItem, Query, SortBy};
use nexus_lib::infra::db::{self, items, meta};
use rusqlite::Connection;

fn add(conn: &Connection, n: i64, text: &str) -> i64 {
    let item = NewItem {
        kind: Kind::Text,
        preview: text.into(),
        body: Some(text.into()),
        blob: None,
        bytes: text.len() as i64,
        meta: Meta::default(),
        hash: format!("sample-{n}"),
        source_app: Some("editor.exe".into()),
        source_title: None,
        sensitive: false,
    };
    items::insert(conn, &item, None, n).unwrap().id()
}

/// Follow every cursor through the same JSON representation used by Tauri.
fn walk(conn: &Connection, mut q: Query) -> Vec<i64> {
    let mut ids = vec![];
    let mut seen = HashSet::new();
    let mut total = None;
    loop {
        let page = items::list(conn, &q).unwrap();
        if q.cursor.is_none() {
            total = page.total;
        } else {
            assert!(page.total.is_none());
            assert!(!page.items.is_empty(), "spurious final cursor: {q:?}");
        }
        assert!(page.items.len() <= q.effective_limit() as usize);
        for item in page.items {
            assert!(seen.insert(item.id), "duplicate {} for {q:?}", item.id);
            ids.push(item.id);
        }
        let Some(cursor) = page.next else { break };
        let serialized = serde_json::to_string(&cursor).unwrap();
        q.cursor = Some(serde_json::from_str(&serialized).unwrap());
    }
    assert_eq!(total, Some(ids.len() as i64), "missing rows for {q:?}");
    ids
}

fn sql_ids(conn: &Connection, sql: &str) -> Vec<i64> {
    conn.prepare(sql)
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

#[test]
fn mixed_pins_cross_the_page_boundary_in_every_sort_and_under_ties() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    for n in 1..=60 {
        let id = add(&conn, n, &"abc".repeat(1 + n as usize % 5));
        items::set_pinned(&conn, id, n % 4 == 1).unwrap();
        for _ in 0..n % 3 {
            items::touch(&conn, id, "copy", n % 7 + 100).unwrap();
        }
    }

    for (sort, column) in [
        (SortBy::Recent, "updated_at"),
        (SortBy::Created, "created_at"),
        (SortBy::Frequency, "use_count"),
        (SortBy::Size, "bytes"),
        (SortBy::Relevance, "updated_at"),
    ] {
        let expected = sql_ids(
            &conn,
            &format!("SELECT id FROM items ORDER BY pinned DESC, {column} DESC, id DESC"),
        );
        for limit in [1, 7, 15, 30, 500] {
            let q = Query {
                sort,
                limit,
                ..Default::default()
            };
            assert_eq!(walk(&conn, q), expected, "{sort:?}, page size {limit}");
        }
    }
}

#[test]
fn exact_bm25_boundaries_survive_ipc_ties_and_a_removed_anchor() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    for n in 1..=72 {
        let text = format!("{}{}", "جستجو ".repeat(1 + n % 4), "نمونه ".repeat(n % 7));
        let id = add(&conn, n as i64, &text);
        items::set_pinned(&conn, id, n % 3 == 0).unwrap();
    }
    let expected = sql_ids(
        &conn,
        "SELECT rowid FROM items_fts WHERE items_fts MATCH 'جستجو*'
         ORDER BY bm25(items_fts) ASC, rowid DESC",
    );
    let mut q = Query {
        text: "جستجو".into(),
        sort: SortBy::Relevance,
        ..Default::default()
    };
    for limit in [1, 5, 9, 18] {
        q.limit = limit;
        assert_eq!(walk(&conn, q.clone()), expected);
    }
    // A soft-deleted item still contributes to FTS statistics, but vanishes
    // from the live results. A row-count offset would skip the next item.
    let first = items::list(&conn, &q).unwrap();
    let cursor = first.next.unwrap();
    assert!(cursor.rank.is_some());
    items::soft_delete(&conn, &[cursor.id], 500).unwrap();
    q.cursor = Some(cursor);
    let next = items::list(&conn, &q).unwrap();
    assert_eq!(next.items[0].id, expected[q.limit as usize]);
}

#[test]
fn collection_binds_after_search_tags_kind_source_and_time_filters() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let ids: Vec<_> = (10..=18).map(|n| add(&conn, n, "green widget")).collect();
    let a = meta::upsert_tag(&conn, "work", "#abba00", 1).unwrap();
    let b = meta::upsert_tag(&conn, "later", "#224488", 1).unwrap();
    meta::tag_items(&conn, &ids[..8], a.id).unwrap();
    meta::tag_items(&conn, &ids[2..], b.id).unwrap();
    let c = meta::create_collection(&conn, "Research", "folder", "#224488", 1).unwrap();
    meta::add_to_collection(&conn, &ids[..6], c.id).unwrap();
    let q = Query {
        text: "green wid".into(),
        sort: SortBy::Relevance,
        tags: vec![a.id, b.id, a.id],
        kinds: vec![Kind::Text],
        collection: Some(c.id),
        source_app: Some("editor.exe".into()),
        after: Some(13),
        before_time: Some(17),
        limit: 1,
        ..Default::default()
    };
    assert_eq!(walk(&conn, q), vec![ids[5], ids[4], ids[3]]);
}

#[test]
fn leading_negative_phrases_exclusions_only_and_punctuation_have_valid_cursors() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let one = add(&conn, 1, "rust book");
    let two = add(&conn, 2, "rust notes");
    let three = add(&conn, 3, "python book");
    let four = add(&conn, 4, "rust and python");
    items::set_pinned(&conn, one, true).unwrap();
    for (text, expected) in [
        ("-python rust", vec![two, one]),
        ("rust !python", vec![two, one]),
        ("-python !notes", vec![one]),
        ("-\"rust book\"", vec![four, three, two]),
        ("-python", vec![one, two]),
        ("!!! ___ * ()", vec![]),
    ] {
        let q = Query {
            text: text.into(),
            sort: SortBy::Relevance,
            limit: 1,
            ..Default::default()
        };
        assert_eq!(walk(&conn, q), expected, "query: {text}");
    }
}

#[test]
fn indexed_counts_match_visible_rows_for_live_trash_and_single_tag() {
    use nexus_lib::domain::SmartFilter;

    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let ids: Vec<_> = (11..=18).map(|n| add(&conn, n, "sync report")).collect();
    let tag = meta::upsert_tag(&conn, "review", "#acdc11", 3).unwrap();
    meta::tag_items(&conn, &ids[..5], tag.id).unwrap();
    items::soft_delete(&conn, &ids[3..6], 99).unwrap();

    for sort in [SortBy::Relevance, SortBy::Recent] {
        let mut q = Query {
            text: "sync".into(),
            sort,
            limit: 2,
            ..Default::default()
        };
        assert_eq!(
            walk(&conn, q.clone()),
            vec![ids[7], ids[6], ids[2], ids[1], ids[0]]
        );
        q.filter = SmartFilter::Trash;
        assert_eq!(walk(&conn, q.clone()), vec![ids[5], ids[4], ids[3]]);
        q.tags = vec![tag.id];
        assert_eq!(walk(&conn, q.clone()), vec![ids[4], ids[3]]);
        q.filter = SmartFilter::All;
        assert_eq!(walk(&conn, q), vec![ids[2], ids[1], ids[0]]);
    }
}

fn best_match(text: &str) -> Query {
    Query {
        text: text.into(),
        sort: SortBy::Relevance,
        limit: 1,
        ..Default::default()
    }
}

#[test]
fn punctuation_and_emoji_never_fall_back_to_all_entries() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let code = add(&conn, 1, "Read C++ notes 🔥");
    let alt = add(&conn, 2, "Read C# notes");
    let flag = add(&conn, 3, "tool --version");
    let symbol = add(&conn, 4, "100% done");
    let other = add(&conn, 5, "Read C notes version 100");
    items::set_pinned(&conn, other, true).unwrap();
    for (text, expected) in [
        ("🔥", vec![code]),
        ("++", vec![code]),
        ("c++", vec![code]),
        ("C#", vec![alt]),
        ("--version", vec![flag]),
        ("100%", vec![symbol]),
        ("🚲", vec![]),
        ("___", vec![]),
        ("!", vec![]),
        ("xyznotpresent", vec![]),
        ("\"C++ notes\"", vec![code]),
    ] {
        assert_eq!(walk(&conn, best_match(text)), expected, "query: {text}");
    }
    assert_eq!(walk(&conn, best_match("  ")).len(), 5);
}

#[test]
fn persian_and_arabic_keyboards_match_without_unrelated_language_hits() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let fa = add(&conn, 1, "نکته کلید Nexus");
    let ar = add(&conn, 2, "نكته كليد Nexus");
    add(&conn, 3, "Nexus تنظیمات");
    add(&conn, 4, "کلید Windows");
    for text in [
        "کلید Nex",
        "كليد Nex",
        "Nexus کلی",
        "Nexus كلي",
        "\"نکته کلید\"",
    ] {
        let mut result = walk(&conn, best_match(text));
        result.sort_unstable();
        assert_eq!(result, vec![fa, ar], "query: {text}");
    }
    assert!(walk(&conn, best_match("کلید macOS")).is_empty());
}

#[test]
fn match_excerpt_explains_deep_body_hits_without_returning_full_text() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let id = add(&conn, 1, "Unrelated opening line");
    let body = format!(
        "{} Here is a Needle with explanatory text",
        "مقدمه ".repeat(250)
    );
    conn.execute(
        "UPDATE items SET body = ?1 WHERE id = ?2",
        rusqlite::params![body, id],
    )
    .unwrap();
    for sort in [SortBy::Relevance, SortBy::Recent] {
        let page = items::list(
            &conn,
            &Query {
                sort,
                ..best_match("needle")
            },
        )
        .unwrap();
        assert_eq!(page.items.len(), 1);
        let item = &page.items[0];
        assert!(item.preview.contains("Needle"), "{}", item.preview);
        assert!(item.preview.len() < 512);
        assert!(item.body.is_none());
    }
    assert_eq!(
        items::get(&conn, id).unwrap().preview,
        "Unrelated opening line"
    );
    assert_eq!(
        items::get(&conn, id).unwrap().body.as_deref(),
        Some(body.as_str())
    );
}

#[test]
fn exact_word_beats_an_equivalent_prefix_and_quote_restricts_to_whole_word() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let exact = add(&conn, 1, "Read note here");
    let longer = add(&conn, 2, "Read notebook here");
    add(&conn, 3, "Read keynote here");
    assert_eq!(walk(&conn, best_match("note")), vec![exact, longer]);
    assert_eq!(walk(&conn, best_match("\"note\"")), vec![exact]);
    assert!(walk(&conn, best_match("\"note read\"")).is_empty());
}

#[test]
fn literal_and_negative_search_never_include_quarantined_entries() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let hidden = add(&conn, 1, "internal 🔥 C++");
    conn.execute(
        "UPDATE items SET sensitive = 1, preview = '••••' WHERE id = ?1",
        [hidden],
    )
    .unwrap();
    let visible = add(&conn, 2, "public 🔥 C++");
    for text in ["🔥", "++", "C++", "public 🔥", "-nomatch", "-\"rust book\""] {
        assert_eq!(
            walk(&conn, best_match(text)),
            vec![visible],
            "query: {text}"
        );
    }
    for text in ["internal 🔥", "••••", "public 🚲", "public -C++"] {
        assert!(walk(&conn, best_match(text)).is_empty(), "query: {text}");
    }
}

#[test]
fn punctuation_fallback_obeys_pins_and_filters_across_pages() {
    let pool = db::open_memory().unwrap();
    let conn = pool.get().unwrap();
    let first = add(&conn, 1, "one 🔥");
    let trash = add(&conn, 2, "two 🔥");
    add(&conn, 3, "three");
    let last = add(&conn, 4, "four 🔥");
    items::set_pinned(&conn, first, true).unwrap();
    items::soft_delete(&conn, &[trash], 20).unwrap();
    let mut q = best_match("🔥");
    assert_eq!(walk(&conn, q.clone()), vec![first, last]);
    q.filter = nexus_lib::domain::SmartFilter::Trash;
    assert_eq!(walk(&conn, q.clone()), vec![trash]);
    q.kinds = vec![Kind::Image];
    assert!(walk(&conn, q).is_empty());
}
