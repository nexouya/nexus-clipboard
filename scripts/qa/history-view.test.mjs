// Run after pnpm install: node --test scripts/qa/history-view.test.mjs
// Import the real TS modules. Supply the queue's loader explicitly so tests
// cannot read a clipboard, invoke a native decoder, or contact a network.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const vite = await createServer({
  root: fileURLToPath(new URL("../../", import.meta.url)),
  configFile: false, appType: "custom", logLevel: "error",
  resolve: { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } },
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
after(() => vite.close());
const { historyColumns, historyStep, readHistoryView, saveHistoryView } =
  await vite.ssrLoadModule("/src/lib/historyView.ts");
const { ThumbnailQueue } = await vite.ssrLoadModule("/src/lib/thumbnails.ts");
const turn = () => new Promise((resolve) => setImmediate(resolve));
const png = "data:image/png;base64,";
const noop = () => {};

test("history view defaults to list, survives reload and tolerates restricted storage", () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const prefs = new Map([["nexus.historyView", "unknown"]]);
  const install = (value) => Object.defineProperty(globalThis, "localStorage", { value, configurable: true });
  try {
    install({ getItem: (key) => prefs.get(key), setItem: (key, value) => prefs.set(key, value) });
    assert.equal(readHistoryView(), "list");
    for (const view of ["gallery", "grid", "list"]) {
      saveHistoryView(view);
      assert.equal(readHistoryView(), view);
    }
    const denied = () => { throw new Error("Storage denied"); };
    install({ getItem: denied, setItem: denied });
    saveHistoryView("grid");
    assert.equal(readHistoryView(), "list");
  } finally {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  }
});

test("grid is three across at the ordinary minimum and adapts to zoom", () => {
  const widths = [170, 234, 350, 424, 715, 950, 2000];
  const columns = (view) => widths.map((width) => historyColumns(view, width));
  assert.deepEqual(columns("list"), [1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(columns("grid"), [1, 2, 3, 3, 3, 3, 3]);
  assert.deepEqual(columns("gallery"), [1, 1, 1, 2, 3, 4, 4]);
});

test("vertical navigation stays in-column except for an incomplete final row", () => {
  for (const columns of [2, 3, 4]) {
    for (const count of [1, 2, 3, 4, 5, 7, 80, 6999, 7000]) {
      for (let index = 0; index < count; index++) {
        const up = index + historyStep(index, count, columns, -1);
        const down = index + historyStep(index, count, columns, 1);
        assert.equal(up, index < columns ? index : index - columns);
        const finalRow = Math.floor((count - 1) / columns);
        assert.equal(down, Math.floor(index / columns) === finalRow ? index : Math.min(index + columns, count - 1));
      }
    }
  }
});

test("gallery deduplicates, caps in-flight decodes at two and drops offscreen work", async () => {
  const started = [];
  const pending = new Map();
  const queue = new ThumbnailQueue((id) => {
    started.push(id);
    return new Promise((resolve) => pending.set(id, () => resolve(png + id)));
  });
  const shown = [];
  const watch = (id) => queue.watch(String(id), id, (uri) => shown.push(uri));
  const offA = watch(1);
  const offB = watch(2);
  watch(2);
  const offC = watch(3);
  watch(4);
  assert.deepEqual(started, [1, 2]);
  offA(); offB(); offC();
  pending.get(1)();
  await turn();
  assert.deepEqual(started, [1, 2, 4]);
  assert.deepEqual(shown, []);
  pending.get(2)();
  pending.get(4)();
  await turn();
  assert.deepEqual(shown, [png + 2, png + 4]);
  watch(1); // Abandoned in-flight request did not fill cache.
  watch(2); // Served from cache immediately.
  assert.deepEqual(started, [1, 2, 4, 1]);
  assert.equal(shown.at(-1), png + 2);
  pending.get(1)();
  await turn();
});

test("failed or non-image upgrades do not poison the queue or cache", async () => {
  const queue = new ThumbnailQueue(async (id) => {
    if (id === 1) throw new Error("missing image");
    if (id === 2) return "https://example.invalid/untrusted";
    return png + id;
  });
  const shown = [];
  for (const id of [1, 2, 3]) queue.watch(String(id), id, (uri) => shown.push(uri));
  await turn();
  assert.deepEqual(shown, [png + 3]);
  queue.watch("1", 4, (uri) => shown.push(uri));
  queue.watch("2", 5, (uri) => shown.push(uri));
  await turn();
  assert.deepEqual(shown, [png + 3, png + 4, png + 5]);
});

test("thumbnail LRU refreshes hits, evicts after 32 entries and clears on exit", async () => {
  const started = [];
  const queue = new ThumbnailQueue(async (id) => { started.push(id); return png + id; });
  const watch = (id) => queue.watch(String(id), id, noop);
  for (let id = 0; id < 32; id++) watch(id);
  await turn();
  watch(0); watch(32);
  await turn();
  watch(0); watch(1);
  await turn();
  assert.equal(started.length, 34);
  assert.deepEqual(started.slice(-2), [32, 1]);
  queue.clear();
  watch(0);
  assert.equal(started.length, 35);
  await turn();
});

test("thumbnail cache also enforces its independent string-size budget", async () => {
  const started = [];
  // Just over half of the 16 MiB budget at the conservative two bytes/char.
  const payload = png + "a".repeat(4 * 1024 * 1024);
  const queue = new ThumbnailQueue(async (id) => { started.push(id); return payload; });
  for (const id of [1, 1, 2, 2, 1]) {
    queue.watch(String(id), id, noop);
    await turn();
  }
  assert.deepEqual(started, [1, 2, 1]);
});
