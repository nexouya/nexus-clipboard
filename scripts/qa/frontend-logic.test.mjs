// Run with "node --test scripts/qa/frontend-logic.test.mjs" after pnpm install.
// Load the actual TypeScript modules with the project's Vite dependency. Only
// the Tauri transport and DOM are synthetic; no real clipboard or vault access.
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const vite = await createServer({
  root, configFile: false, appType: "custom", logLevel: "error",
  resolve: { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } },
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
after(() => vite.close());

const calls = [];
const ipc = new Map();
const waitTurn = () => new Promise((resolve) => setImmediate(resolve));
const rootElement = { dataset: {}, classList: { toggle() {} } };
globalThis.document = { documentElement: rootElement };
globalThis.window = {
  matchMedia: () => ({ matches: false }),
  setTimeout: () => 0,
  __TAURI_INTERNALS__: {
    async invoke(command, args) {
      calls.push({ command, args });
      if (!ipc.has(command)) throw new Error("Unexpected IPC: " + command);
      return ipc.get(command)(args);
    },
  },
};
globalThis.Element = class {
  constructor(name, id = "") {
    this.name = name;
    this.id = id;
  }
  closest(selector) {
    return selector.split(",").includes(this.name) ? this : null;
  }
};

const { useApp } = await vite.ssrLoadModule("/src/store/app.ts");
const { historyShortcut } = await vite.ssrLoadModule("/src/lib/shortcuts.ts");
const { automaticSort, pickerQuery } = await vite.ssrLoadModule("/src/lib/search.ts");
const { on } = await vite.ssrLoadModule("/src/lib/events.ts");
const app = useApp.getState;
const settings = {
  capture_enabled: true, theme: "system", accent: "#10b981",
  ai: { provider: "custom", base_url: "https://example.invalid/v1", model: "test" },
};
const row = (id) => ({ id, tags: [], meta: {} });
const cursor = { id: 4, key: 12, pinned: true, rank: "0.0000001" };

beforeEach(() => {
  ipc.clear();
  calls.length = 0;
  useApp.setState({ ...useApp.getInitialState(), settings }, true);
  ipc.set("list_items", () => ({ items: [row(1), row(2)] }));
  ipc.set("get_stats", () => ({ total: 2 }));
  ipc.set("save_settings", ({ settings }) => settings);
});

test("strict-mode reentry shares one bootstrap and does not repeat stats", async () => {
  const boot = Promise.withResolvers();
  ipc.set("bootstrap", () => boot.promise);
  const init = Promise.all([app().init(), app().init()]);
  boot.resolve({ settings, stats: { total: 2 }, tags: [], collections: [] });
  await init;
  assert.deepEqual(calls.map((c) => c.command), ["bootstrap", "list_items"]);
  assert.equal(app().activeId, 1);
  assert.equal(app().ready, true);
});

test("slow old search cannot overwrite a newer result", async () => {
  const old = Promise.withResolvers();
  ipc.set("list_items", ({ query }) => query.text === "old" ? old.promise : { items: [row(18)] });
  app().setSearch("old");
  app().setSearch("new");
  await waitTurn();
  old.resolve({ items: [row(2)] });
  await waitTurn();
  assert.equal(app().activeId, 18);
  assert.equal(app().query.sort, "relevance");
  assert.equal(calls.some((c) => c.command === "get_stats"), false);
});

test("search clears old rows, counts, selection and preview before the IPC debounce", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  useApp.setState({ cursor, items: [row(4), row(5)], activeId: 4, selection: [4, 5], total: 320 });
  app().setSearch("کلید Nex", 110);
  app().select(4);
  app().setActive(5);
  app().moveActive(1);
  await app().loadMore();
  assert.equal(app().query.text, "کلید Nex");
  assert.equal(app().loading, true);
  assert.equal(app().total, null);
  assert.equal(app().cursor, null);
  assert.equal(app().activeId, null);
  assert.deepEqual(app().selection, []);
  assert.deepEqual(app().items, []);
  t.mock.timers.tick(109);
  assert.equal(calls.length, 0);
  t.mock.timers.tick(1);
  await waitTurn();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.query.text, "کلید Nex");
  assert.equal(calls[0].args.query.sort, "relevance");
  assert.equal(app().activeId, 1);
  assert.equal(app().loading, false);
});

test("an old response arriving inside the new debounce cannot briefly repopulate rows", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const delayed = Promise.withResolvers();
  ipc.set("list_items", ({ query }) => query.text === "previous" ? delayed.promise : { items: [row(3)] });
  app().setSearch("previous");
  app().setSearch("ک", 110);
  app().setSearch("کل", 110);
  app().setSearch("كلید 🔥", 110);
  delayed.resolve({ items: [row(82)] });
  await waitTurn();
  assert.equal(app().activeId, null);
  assert.equal(app().loading, true);
  assert.deepEqual(app().items, []);
  t.mock.timers.tick(110);
  await waitTurn();
  assert.deepEqual(calls.map((call) => call.args.query.text), ["previous", "كلید 🔥"]);
  assert.equal(app().activeId, 3);
});

test("changing filters before the debounce sends the latest term only once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  app().setSearch("C++", 110);
  app().toggleKind("code");
  t.mock.timers.tick(200);
  await waitTurn();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.query.text, "C++");
  assert.deepEqual(calls[0].args.query.kinds, ["code"]);
  assert.equal(app().loading, false);
});

test("typing preserves explicit sort until Best match restores automatic ranking", async () => {
  app().setSort("size");
  app().setSearch("note");
  app().setSearch("notebook");
  app().setSearch("");
  app().setSort("recent");
  app().setSearch("کلید");
  app().setSort("relevance");
  app().setSearch("کلید Nexus");
  app().setSearch("  ");
  await waitTurn();
  assert.deepEqual(calls.map((call) => call.args.query.sort),
    ["size", "size", "size", "size", "recent", "recent", "relevance", "relevance", "recent"]);
});

test("main and quick picker report a ranked sort only for positive indexed terms", async () => {
  const cases = [
    ["🔥", "recent"], ["+++!", "recent"], ["   ", "recent"], ['-"دو کلمه" !word', "recent"],
    ["-word 🔥", "recent"], ["C++", "relevance"], ["--version", "relevance"],
    ["-1", "relevance"], ["کلید !word", "relevance"], ['"دو کلمه"', "relevance"],
  ];
  for (const [text, sort] of cases) {
    assert.equal(automaticSort(text), sort, text);
    app().setSearch(text);
    assert.equal(app().query.sort, sort, text);
    assert.equal(pickerQuery(text, null).sort, sort, text);
  }
  await waitTurn();
});

test("quick queries preserve Persian, exclusion syntax and exact punctuation without inheriting library filters", () => {
  const text = 'كلید "Nexus 1" C++ -موقت';
  const quick = pickerQuery(text, "code");
  assert.equal(quick.text, text);
  assert.deepEqual(quick.kinds, ["code"]);
  assert.equal(quick.sort, "relevance");
  assert.equal(quick.limit, 60);
  assert.equal(quick.collection, null);
  assert.equal(quick.cursor, null);
  assert.deepEqual(pickerQuery("", null).kinds, []);
});

test("a superseded pagination cannot append stale rows or wedge loadingMore", async () => {
  const slow = Promise.withResolvers();
  const next = { ...cursor, id: 9 };
  useApp.setState({ cursor, items: [row(4)] });
  ipc.set("list_items", ({ query }) => {
    if (query.cursor === cursor) return slow.promise;
    if (query.cursor === next) return { items: [row(9), row(10)] };
    return { items: [row(9)], next };
  });
  const page = app().loadMore();
  assert.equal(app().loadingMore, true);
  app().setSearch("second");
  await waitTurn();
  assert.equal(app().loadingMore, false);
  await app().loadMore();
  slow.resolve({ items: [row(5)] });
  await page;
  assert.deepEqual(app().items.map((i) => i.id), [9, 10]);
  assert.equal(app().cursor, null);
  assert.equal(app().loadingMore, false);
});

test("failed pagination waits for manual retry and keeps the current page usable", async () => {
  useApp.setState({ cursor, items: [row(4)], activeId: 4 });
  ipc.set("list_items", () => { throw new Error("Could not load next page"); });
  await app().loadMore();
  await app().loadMore();
  assert.equal(calls.length, 1);
  assert.equal(app().activeId, 4);
  assert.equal(app().loadingMoreError, "Could not load next page");
  ipc.set("list_items", () => ({ items: [row(5)] }));
  await app().loadMore(true);
  assert.equal(calls.length, 2);
  assert.equal(app().loadingMoreError, null);
  assert.deepEqual(app().items.map((i) => i.id), [4, 5]);
});

test("sort and search start at the first result but a passive refresh keeps focus", async () => {
  useApp.setState({ items: [row(1), row(2)], activeId: 2, selection: [2] });
  await app().refresh(false);
  assert.equal(app().activeId, 2);
  app().setSort("size");
  await waitTurn();
  assert.equal(app().activeId, 1);
  assert.deepEqual(app().selection, []);
  app().select(2);
  app().setSearch("text");
  await waitTurn();
  assert.equal(app().activeId, 1);
});

test("a failed search clears old activation, selection and cursor", async () => {
  useApp.setState({ cursor, items: [row(4)], activeId: 4, selection: [4] });
  ipc.set("list_items", () => { throw new Error("No results available"); });
  await app().refresh(false);
  assert.equal(app().activeId, null);
  assert.equal(app().cursor, null);
  assert.deepEqual(app().selection, []);
  assert.deepEqual(app().items, []);
  assert.equal(app().loading, false);
  assert.equal(app().error, "No results available");
});

test("a failed stats refresh does not hide a valid list", async () => {
  ipc.set("get_stats", () => { throw new Error("Stats unavailable"); });
  await app().refresh();
  assert.equal(app().items.length, 2);
  assert.equal(app().error, null);
});

test("smart filters leave a collection; clearing filters retains search and sort", async () => {
  app().setCollection(91);
  app().setFilter("trash");
  assert.equal(app().query.collection, null);
  app().setSearch("hello");
  app().toggleKind("text");
  app().toggleTag(27);
  app().resetFilters();
  await waitTurn();
  const { text, sort, kinds, tags, filter } = app().query;
  assert.deepEqual({ text, sort, kinds, tags, filter }, {
    text: "hello", sort: "relevance", kinds: [], tags: [], filter: "all",
  });
});

test("out-of-order settings echoes do not roll back a newer local edit", async () => {
  const first = Promise.withResolvers();
  ipc.set("save_settings", ({ settings }) => calls.length === 1 ? first.promise : settings);
  const initial = app().applySettings({ theme: "dark" });
  await waitTurn();
  const latest = app().applySettings({ accent: "#f43f5e", capture_enabled: false });
  app().receiveSettings({ ...settings, theme: "dark" });
  assert.equal(app().settings.accent, "#f43f5e");
  assert.equal(rootElement.dataset.palette, "rose");
  first.resolve({ ...settings, theme: "dark" });
  await Promise.all([initial, latest]);
  assert.equal(calls.length, 2);
  assert.deepEqual(app().settings, { ...settings, theme: "dark", accent: "#f43f5e", capture_enabled: false });
});

test("settings rollback preserves later queued edits after a rejected write", async () => {
  const rejected = Promise.withResolvers();
  ipc.set("save_settings", ({ settings }) => calls.length === 1 ? rejected.promise : settings);
  const initial = app().applySettings({ theme: "light" });
  await waitTurn();
  const latest = app().applySettings({ capture_enabled: false });
  rejected.reject(new Error("Write failed"));
  await Promise.all([initial, latest]);
  assert.equal(app().settings.theme, "system");
  assert.equal(app().settings.capture_enabled, false);
  assert.equal(app().toasts[0].tone, "error");
});

test("write-only key never enters Zustand or travels to another endpoint", async () => {
  const save = app().applySettings({ ai: { ...settings.ai, api_key: "fictitious-test-value" } });
  assert.equal(app().settings.ai.api_key, undefined);
  const changed = app().applySettings({ ai: { ...settings.ai, base_url: "https://other.invalid" } });
  await Promise.all([save, changed]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.settings.ai.api_key, undefined);
  assert.equal(app().settings.ai.api_key, undefined);
});

test("switching provider drops a pending key even if the base URL matches", async () => {
  const save = app().applySettings({ ai: { ...settings.ai, api_key: "fictitious-test-value" } });
  const changed = app().applySettings({ ai: { ...settings.ai, provider: "disabled" } });
  await Promise.all([save, changed]);
  assert.equal(calls[0].args.settings.ai.api_key, undefined);
});

test("simultaneous same-destination model edit keeps a submitted key only in IPC", async () => {
  const save = app().applySettings({ ai: { ...settings.ai, api_key: "fictitious-test-value" } });
  const changed = app().applySettings({ ai: { ...settings.ai, model: "new", base_url: settings.ai.base_url + "/" } });
  await Promise.all([save, changed]);
  assert.equal(calls[0].args.settings.ai.api_key, "fictitious-test-value");
  assert.equal(app().settings.ai.api_key, undefined);
  assert.equal(app().settings.ai.model, "new");
});

test("search lends arrows and Enter but not text editing to the list", () => {
  const target = new Element("input", "nexus-search");
  for (const key of ["j", "k", "p", "/", "Delete", "Backspace"]) {
    assert.equal(historyShortcut({ target, key }, false), undefined);
  }
  assert.equal(historyShortcut({ target, key: "Enter" }, false), "activate");
  assert.equal(historyShortcut({ target, key: "ArrowDown" }, false), "next");
  assert.equal(historyShortcut({ target, key: "k", ctrlKey: true }, false), "commands");
});

test("editor, password, focused buttons, dialogs and IME cannot activate underlying rows", () => {
  for (const name of ["input", "textarea", "select", "button", "[role=textbox]"]) {
    for (const key of ["Enter", "Delete", "ArrowUp", "p"]) {
      assert.equal(historyShortcut({ target: new Element(name), key }, false), undefined);
    }
  }
  const event = { target: new Element("div"), key: "Enter" };
  for (const flag of ["repeat", "defaultPrevented", "isComposing", "altKey", "shiftKey", "metaKey"]) {
    assert.equal(historyShortcut({ ...event, [flag]: true }, false), undefined);
  }
  assert.equal(historyShortcut({ ...event, keyCode: 229 }, false), undefined);
  assert.equal(historyShortcut(event, true), undefined);
  assert.equal(historyShortcut(event, false), "activate");
});

test("late Tauri listener setup after unmount unsubscribes and never dispatches", async () => {
  const ready = Promise.withResolvers();
  let callback;
  let dispatched = false;
  window.__TAURI_INTERNALS__.transformCallback = (fn) => { callback = fn; return 9; };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  ipc.set("plugin:event|listen", () => ready.promise);
  ipc.set("plugin:event|unlisten", () => undefined);
  const stop = on("test", () => { dispatched = true; });
  stop();
  callback({ payload: true });
  ready.resolve(42);
  await waitTurn();
  assert.equal(dispatched, false);
  assert.equal(calls.at(-1).command, "plugin:event|unlisten");
  assert.equal(calls.at(-1).args.eventId, 42);
});
