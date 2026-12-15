// Playwright init script only. Never bundled or imported by the application.
// Injected into an offline Chromium context; no filesystem, clipboard or network.
(() => {
  const options = new URLSearchParams(location.search);
  const version = "1.1.1";
  const label = options.get("view") === "launcher" ? "launcher" : "main";
  const iso = Date.now();
  const image = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#214857"/><stop offset="1" stop-color="#f7b695"/></linearGradient></defs><path fill="url(#s)" d="M0 0h960v540H0z"/><circle cx="648" cy="232" r="62" fill="#ffdeb4"/><path fill="#3f6871" d="M0 275 220 105 651 370 842 204 960 294V540H0Z"/><path fill="#233f4c" d="M0 217 480 456 960 289V540H0Z"/><path fill="#182f38" d="M0 434 360 514 960 354V540H0Z"/></svg>'
  );

  // The real endpoint returns a bounded PNG, not the list's inline SVG.
  // Track in-flight calls independently of how many cards are mounted.
  const thumbs = { active: 0, peak: 0 };
  async function thumbnail(item) {
    if (item?.kind !== "image" || item.sensitive) throw Error("Unexpected image");
    thumbs.peak = Math.max(thumbs.peak, ++thumbs.active);
    try {
      await new Promise(resolve => setTimeout(resolve, 80));
      const source = new Image();
      source.src = item.meta.thumb;
      await source.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 480;
      canvas.height = 270;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    } finally {
      thumbs.active--;
    }
  }
  let settings = {
    capture_enabled: true, capture_images: true, capture_files: true,
    max_capture_bytes: 33554432, encrypt_secrets: true, respect_ignore_list: true,
    retention: "forever", max_items: 500000, trash_days: 30,
    theme: options.get("theme") || "system", density: "comfortable",
    accent: options.get("accent") || "#10b981", launcher_follows_cursor: false,
    paste_on_select: true, hide_after_paste: true, blur_secrets: true,
    hotkey_launcher: "CommandOrControl+Shift+V", hotkey_palette: "CommandOrControl+Shift+P",
    hotkey_quick_paste: "CommandOrControl+Shift+B",
    start_with_system: false, start_minimized: true, show_tray_icon: true,
    ai: { provider: "disabled", api_key_set: false, model: "", auto_summarize: false, summarize_threshold: 800 },
    sync_folder: "", sync_enabled: false,
  };
  const vault = { configured: true, unlocked: false, requires_passphrase: true };
  let ignored = ["keepass.exe"];
  const tags = [
    { id: 1, name: "Design", color: "#10b981", count: 0 },
    { id: 2, name: "Development", color: "#818cf8", count: 0 },
    { id: 3, name: "Research", color: "#fbbf24", count: 0 },
  ];
  const collections = [
    { id: 1, name: "Studio", icon: "folder", color: "#10b981", sort: 1, count: 0 },
    { id: 2, name: "References", icon: "folder", color: "#818cf8", sort: 2, count: 0 },
  ];
  const samples = [
    ["code", "const palette = buildPalette(seed);\n\nexport function buildPalette(seed: string) {\n  return {\n    primary: seed,\n    surface: mix(seed, '#101514', 0.08),\n    outline: mix(seed, '#ffffff', 0.24),\n  };\n}", "Code.exe", { language: "typescript", lines: 9 }, 2],
    ["link", "https://m3.material.io/styles/color/overview", "msedge.exe", { host: "m3.material.io" }, 3],
    ["text", "Release notes · Desktop experience\n\nReview the new keyboard shortcuts and test the quick picker in both light and dark mode.", "Notepad.exe", { words: 20 }, 1],
    ["image", "Alpine sunset", "Photos.exe", { width: 960, height: 540, thumb: image }, 1],
    ["color", "#10B981", "Figma.exe", { color: "#10B981" }, 1],
    ["json", '{"theme": "mint", "density": "comfortable", "preview": true}', "Code.exe", { language: "json" }, 2],
    ["files", "Brand guide.pdf, Tokens.json", "explorer.exe", { files: ["C:\\Studio\\Brand guide.pdf", "C:\\Studio\\Tokens.json"] }, 1],
    ["text", "رنگ‌ها و میان‌برهای نسخهٔ جدید را بررسی کن\n\nپیش از انتشار، خوانایی متن فارسی را در هر شش تم امتحان کن.\n\nفهرست کارها\n۱. مرور تاریخچه و جست‌وجو\n۲. کنترل میان‌برهای صفحه‌کلید\n۳. بررسی فاصله‌گذاری در پنجرهٔ کوچک", "Notepad.exe", { words: 37 }, 3],
    ["email", "studio@example.com", "outlook.exe", {}, 3],
    ["phone", "+1 202 555 0148", "outlook.exe", {}, 3],
    ["rich", "Typography and spacing", "WINWORD.EXE", { html: "<b>Typography and spacing</b>" }, 1],
    ["secret", "Protected ••••••••", "Terminal.exe", { secret_reason: "Synthetic test entry" }, 2],
  ];
  const items = new Map();
  const membership = new Map(collections.map((c) => [c.id, new Set()]));
  const trashed = new Set();
  // 3+ pages for virtual scrolling, selection and stale-query tests.
  // Fixed IPC response order only. Rust integration tests cover the real FTS index.
  const searchSamples = [
    "Quarterly notes\nکیهان Aurora builds are scheduled for review.",
    "کیهان Aurora · Design notes",
    "Aurora only",
    "فقط کیهان",
  ];
  const search = options.has("search-samples");
  const photos = options.has("images");
  // A tiny deterministic vector series keeps the full preview and its
  // corresponding tile in agreement. Reuse these strings across all pages.
  const landscapes = [
    ["Alpine sunset", image],
    ...[
      ["Coastal mist", "#12455c", "#97e4c8", "#2b7f80", "#1f5666", "#16384e", 284, 228],
      ["Rose valley", "#75495b", "#ffd5a8", "#b36c61", "#783f5c", "#472f4b", 658, 168],
      ["Blue hour", "#221d47", "#7898db", "#4d5497", "#34356a", "#202044", 475, 112],
      ["Summer dunes", "#fbad60", "#ffe9aa", "#e77c40", "#bc4a36", "#782a43", 292, 156],
      ["Northern lights", "#152460", "#50d2ae", "#2a7481", "#214869", "#15274d", 710, 222],
      ["Lilac lake", "#785584", "#f2acb9", "#975e88", "#5a457a", "#352f56", 354, 241],
      ["Pine ridge", "#396758", "#f3df9e", "#628d72", "#396558", "#224a45", 598, 151],
    ].map(([title, sky, horizon, far, mid, near, x, y], n) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540">
        <defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="0.85" stop-color="${horizon}"/></linearGradient></defs>
        <path fill="url(#s)" d="M0 0h960v540H0z"/>
        <circle cx="${x}" cy="${y}" r="${44+n*7}" fill="#fff5cf"/>
        <path fill="${far}" d="M0 255 Q${x} ${y-90} 550 305 T960 225V540H0Z"/>
        <path fill="${mid}" d="M0 336 Q${960-x} ${y} 612 400 T960 260V540H0Z"/>
        <path fill="${near}" d="M0 448 Q${x} ${460-n*18} 632 466 T960 374V540H0Z"/>
      </svg>`;
      return [title, "data:image/svg+xml," + encodeURIComponent(svg)];
    }),
  ];
  const rows = search ? searchSamples.length : Math.min(10000, Math.max(0, Number(options.get("rows") ?? 248)));
  for (let i = 0; i < rows; i++) {
    const [kind, sample, app, meta, tag] = samples[search ? 2 : photos ? 3 : i % samples.length];
    const id = rows - i;
    const at = iso - (i + 1) * (i + 2) * 30000;
    const sensitive = kind === "secret";
    const [title, thumb] = landscapes[i % landscapes.length];
    const body = photos ? title : search ? searchSamples[i] : i < samples.length || sensitive ? sample : sample + " · " + id;
    items.set(id, {
      id, uuid: "fixture-" + id, kind, preview: body.split("\n")[0],
      body: sensitive ? undefined : body, meta: photos ? { ...meta, thumb } : meta, source_app: app,
      bytes: kind === "image" ? 1572864 : new TextEncoder().encode(body).length,
      pinned: !search && i % 41 === 0, favorite: i % 15 === 2, encrypted: sensitive, sensitive,
      use_count: (23 + i * 7) % 12, created_at: at, updated_at: at, last_used_at: at,
      tags: i % 3 === 0 ? [tags[tag - 1]] : [],
    });
    if (!photos && i > 0 && i % 83 === 0) trashed.add(id);
    if (i % 4 === 0) membership.get(1).add(id);
    if (i % 5 === 1) membership.get(2).add(id);
  }

  const active = () => [...items.values()].filter((i) => !trashed.has(i.id));
  const today = (i) => iso - i.updated_at <= 86_400_000;
  function countBy(rows, key, field) {
    const counts = new Map();
    for (const row of rows) counts.set(row[key], (counts.get(row[key]) || 0) + 1);
    return [...counts].map(([name, count]) => ({ [field]: name, count })).sort((a, b) => b.count - a.count);
  }
  function stats() {
    const rows = active();
    for (const t of tags) t.count = rows.filter((i) => i.tags.includes(t)).length;
    for (const c of collections) c.count = rows.filter((i) => membership.get(c.id).has(i.id)).length;
    return {
      total: rows.length, pinned: rows.filter(i => i.pinned).length,
      favorites: rows.filter(i => i.favorite).length, today: rows.filter(today).length,
      vault: rows.filter(i => i.sensitive).length, trash: trashed.size,
      bytes: rows.reduce((sum, i) => sum + i.bytes, 0),
      by_kind: countBy(rows, "kind", "kind"), by_app: countBy(rows, "source_app", "app"),
    };
  }
  function list(q) {
    const text = q.text.toLowerCase().trim().replaceAll("ي", "ی").replaceAll("ك", "ک");
    const filters = {
      pinned: i => i.pinned, favorites: i => i.favorite, today,
      vault: i => i.sensitive, frequent: i => i.use_count >= 5, unused: i => !i.use_count,
      large: i => i.bytes > 1048576,
    };
    const matches = [...items.values()].filter(i =>
      trashed.has(i.id) === (q.filter === "trash") &&
      (!filters[q.filter] || filters[q.filter](i)) &&
      (!text || (!i.sensitive && (i.body || "").toLowerCase().includes(text))) &&
      (!q.kinds.length || q.kinds.includes(i.kind)) &&
      (!q.collection || membership.get(q.collection)?.has(i.id)) &&
      (!q.source_app || q.source_app === i.source_app) &&
      q.tags.every(id => i.tags.some(t => t.id === id))
    );
    const key = { size: "bytes", frequency: "use_count", created: "created_at" }[q.sort] || "last_used_at";
    if (search && text && q.sort === "relevance") {
      matches.sort((a,b) => a.body.toLowerCase().indexOf(text) - b.body.toLowerCase().indexOf(text));
    } else matches.sort((a,b) => b[key] - a[key] || b.id - a.id);
    const start = q.cursor ? matches.findIndex(i => i.id === q.cursor.id) + 1 : 0;
    const page = matches.slice(start, start + q.limit);
    const last = page.at(-1);
    return {
      items: page.map(i => ({ ...i, body: undefined })),
      next: last && start + page.length < matches.length ? { key: last[key], id: last.id, pinned: last.pinned, rank: q.sort === "relevance" ? "-1.0" : undefined } : null,
      total: matches.length,
    };
  }

  let id = 0;
  const callbacks = new Map(), listeners = new Map();
  const calls = [], unexpected = [], faults = {};
  if (options.has("fail-boot")) faults.bootstrap = { error: "Fixture initialization failed" };
  const emit = (event, payload) => {
    for (const [id, entry] of listeners) {
      if (entry.event === event) callbacks.get(entry.handler)?.({ event, id, payload });
    }
  };
  const unlisten = (_, id) => { callbacks.delete(listeners.get(id)?.handler); listeners.delete(id); };
  const affected = (ids, apply) => { for (const id of ids) apply(id); return ids.length; };
  async function dispatch(cmd, a) {
    const item = items.get(a.id);
    switch (cmd) {
      case "plugin:event|listen": listeners.set(++id, a); return id;
      case "plugin:event|unlisten": return unlisten(a.event, a.eventId);
      case "bootstrap": return { settings, stats: stats(), tags, collections, vault, version, platform: "windows" };
      case "get_settings": return settings;
      case "save_settings": {
        const next = structuredClone(a.settings);
        next.ai.api_key_set = next.ai.api_key === undefined ? settings.ai.api_key_set : !!next.ai.api_key;
        delete next.ai.api_key;
        settings = next;
        emit("settings:changed", structuredClone(settings));
        return settings;
      }
      case "list_items": return list(a.query);
      case "get_stats": return stats();
      case "get_item":
        if (!item) throw { code: "not_found", message: "Missing test item" };
        if (a.reveal && item.sensitive && vault.unlocked) return { ...item, body: "QA_ONLY_REVEALED" };
        return item;
      case "get_image": return item.meta.thumb;
      case "get_image_thumbnail": return thumbnail(item);
      case "list_tags": return tags;
      case "list_collections": return collections;
      case "create_tag": {
        const tag = { id: Math.max(0, ...tags.map(t => t.id)) + 1, name: a.name, color: a.color, count: 0 };
        tags.push(tag); return tag;
      }
      case "create_collection": {
        const c = { ...a, id: Math.max(0, ...collections.map(c => c.id)) + 1, count: 0, sort: collections.length + 1 };
        collections.push(c); membership.set(c.id, new Set()); return c;
      }
      case "update_tag": Object.assign(tags.find(t => t.id === a.id), a); break;
      case "update_collection": Object.assign(collections.find(c => c.id === a.id), a); break;
      case "delete_collection":
        collections.splice(collections.findIndex(c => c.id === a.id), 1);
        membership.delete(a.id); break;
      case "delete_tag":
        tags.splice(tags.findIndex(t => t.id === a.id), 1);
        for (const row of items.values()) row.tags = row.tags.filter(t => t.id !== a.id);
        break;
      case "tag_items": return affected(a.ids, id => {
        const row = items.get(id), tag = tags.find(t => t.id === a.tagId);
        if (!row.tags.includes(tag)) row.tags.push(tag);
      });
      case "untag_items": return affected(a.ids, id => { items.get(id).tags = items.get(id).tags.filter(t => t.id !== a.tagId); });
      case "add_to_collection": return affected(a.ids, id => membership.get(a.collectionId).add(id));
      case "remove_from_collection": return affected(a.ids, id => membership.get(a.collectionId).delete(id));
      case "set_pinned": item.pinned = a.pinned; break;
      case "set_favorite": item.favorite = a.favorite; break;
      case "update_item": item.body = a.body; item.preview = a.body.split("\n")[0]; return item;
      case "delete_items": return affected(a.ids, id => trashed.add(id));
      case "restore_items": return affected(a.ids, id => trashed.delete(id));
      case "purge_items": return affected(a.ids, id => { items.delete(id); trashed.delete(id); });
      case "empty_trash": return affected([...trashed], id => { items.delete(id); trashed.delete(id); });
      case "is_capture_paused": return !settings.capture_enabled;
      case "set_capture_paused": settings.capture_enabled = !a.paused; emit("capture:state", !a.paused); break;
      case "vault_status": return vault;
      case "vault_set_passphrase": vault.requires_passphrase = !!a.passphrase; return;
      case "vault_lock": case "vault_unlock":
        vault.unlocked = cmd === "vault_unlock"; emit("vault:state", vault.unlocked); break;
      case "list_ignored_apps": return ignored;
      case "add_ignored_app": ignored.push(a.name); return ignored;
      case "remove_ignored_app": ignored = ignored.filter(n => n !== a.name); return ignored;
      case "diagnostics": return { version, data_dir: "C:\\Fixture", db_bytes: 1048576, blob_bytes: 0, schema_version: 5, watcher_running: true, vault_unlocked: vault.unlocked };
      case "transform_text":
        if (a.transform.kind === "upper") return a.text.toUpperCase();
        unexpected.push(cmd + ":" + a.transform.kind);
        throw new Error("Transform not supported in QA");

      // No OS integrations in UI tests. Call assertions inspect the arguments.
      case "use_item": case "copy_text": case "hide_launcher": case "show_main":
      case "remember_focus": case "open_url": case "open_data_dir": case "reveal_path": return;
      case "plugin:dialog|open": return window.__qa.file ?? null;
      case "plugin:dialog|save": return null;
      case "restore_backup": return "scheduled";
      case "quit_app": return;
      case "run_maintenance": return { expired: 0, overflowed: 0, purged: 0, blobs_removed: 0, bytes_freed: 0 };
      default:
        unexpected.push(cmd);
        throw new Error("Unexpected IPC: " + cmd);
    }
  }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { label } },
    transformCallback(fn) { callbacks.set(++id, fn); return id; },
    async invoke(cmd, args = {}) {
      const a = structuredClone(args);
      calls.push({ cmd, args: a });
      const fault = faults[cmd];
      if (fault) {
        delete faults[cmd];
        if (fault.hold) await new Promise(resolve => { window.__qa.release = resolve; });
        if (fault.delay) await new Promise(resolve => setTimeout(resolve, fault.delay));
        if (fault.error) throw { code: "qa", message: fault.error };
      }
      return structuredClone(await dispatch(cmd, a));
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: unlisten };
  window.__qa = { calls, unexpected, faults, emit, stats, thumbs, settings: () => structuredClone(settings) };
})();
