/**
 * Application store.
 *
 * One store holds the query, the loaded page, the selection and the reference
 * data (tags, collections, settings). Fetching is centralised here so the
 * components stay declarative and there is exactly one place where a race
 * between an in-flight query and a newer one is resolved.
 */

import { create } from "zustand";

import * as api from "@/lib/api";
import { applyPalette } from "@/lib/palette";
import { automaticSort } from "@/lib/search";
import type {
  Collection,
  Cursor,
  Item,
  Kind,
  Query,
  Settings,
  SmartFilter,
  SortBy,
  Stats,
  Tag,
  VaultStatus,
} from "@/lib/types";
import { emptyQuery, errorMessage } from "@/lib/types";

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

interface AppStore {
  // --- data ---
  ready: boolean;
  items: Item[];
  total: number | null;
  cursor: Cursor | null;
  loading: boolean;
  loadingMore: boolean;
  loadingMoreError: string | null;
  error: string | null;

  query: Query;
  /** null follows automatic recency/best-match ordering. */
  explicitSort: Exclude<SortBy, "relevance"> | null;
  stats: Stats | null;
  tags: Tag[];
  collections: Collection[];
  settings: Settings | null;
  vault: VaultStatus | null;
  version: string;

  // --- ui ---
  /** Ids of selected rows, in selection order. */
  selection: number[];
  /** Row the keyboard cursor is on. */
  activeId: number | null;
  paletteOpen: boolean;
  toasts: Toast[];

  // --- actions ---
  init: () => Promise<void>;
  refresh: (refreshStats?: boolean) => Promise<void>;
  loadMore: (retry?: boolean) => Promise<void>;
  setQuery: (patch: Partial<Query>, debounceMs?: number) => void;
  setSearch: (text: string, debounceMs?: number) => void;
  setFilter: (filter: SmartFilter) => void;
  setSort: (sort: SortBy) => void;
  toggleKind: (kind: Kind) => void;
  toggleTag: (id: number) => void;
  setCollection: (id: number | null) => void;
  resetFilters: () => void;

  select: (id: number, mode?: "replace" | "toggle" | "range") => void;
  clearSelection: () => void;
  setActive: (id: number | null) => void;
  moveActive: (delta: number) => void;

  reloadReference: () => Promise<void>;
  applySettings: (patch: Partial<Settings>) => Promise<void>;
  receiveSettings: (settings: Settings) => void;
  setVault: (vault: VaultStatus) => void;

  setPaletteOpen: (open: boolean) => void;
  toast: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
}

/**
 * Monotonic token identifying the newest request. An older response that
 * arrives late is discarded rather than overwriting fresher results — the
 * classic search-as-you-type bug.
 */
let requestToken = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let statsToken = 0;
let initializing = false;
let savingSettings: Promise<void> | undefined;
let queuedSettings: Partial<Settings> | undefined;
let toastSeq = 0;

function sameDestination(left: Settings["ai"], right: Settings["ai"]) {
  const normalized = (value?: string) => (value ?? "").trim().replace(/\/+$/, "");
  return left.provider === right.provider && normalized(left.base_url) === normalized(right.base_url);
}

/** The write-only provider key must never enter the public store. */
function publicSettings(settings: Settings): Settings {
  if (settings.ai.api_key === undefined) return settings;
  const ai = { ...settings.ai };
  delete ai.api_key;
  return { ...settings, ai };
}

export const useApp = create<AppStore>((set, get) => ({
  ready: false,
  items: [],
  total: null,
  cursor: null,
  loading: false,
  loadingMore: false,
  loadingMoreError: null,
  error: null,

  query: emptyQuery(),
  explicitSort: null,
  stats: null,
  tags: [],
  collections: [],
  settings: null,
  vault: null,
  version: "",

  selection: [],
  activeId: null,
  paletteOpen: false,
  toasts: [],

  // -------------------------------------------------------------------------

  async init() {
    // StrictMode remounts effects in development. Bootstrap is shared and
    // needs to run once, even if the first IPC response is still pending.
    if (initializing || (get().ready && get().settings)) return;
    initializing = true;
    try {
      const boot = await api.bootstrap();
      set({
        settings: publicSettings(boot.settings),
        stats: boot.stats,
        tags: boot.tags,
        collections: boot.collections,
        vault: boot.vault,
        version: boot.version,
        ready: true,
      });
      applyTheme(boot.settings);
      await get().refresh(false);
    } catch (e) {
      set({ error: errorMessage(e), ready: true });
    } finally {
      initializing = false;
    }
  },

  async refresh(refreshStats = true) {
    // A filter, tray or history event can refresh the pending query early.
    // In that case its scheduled request would be redundant.
    clearTimeout(searchTimer);
    searchTimer = undefined;
    const token = ++requestToken;
    // Superseding loadMore invalidates its token. Reset its flag here as the
    // stale request is deliberately prevented from touching state again.
    set({ loading: true, loadingMore: false, loadingMoreError: null, error: null });

    // Counts are independent of the active query. Typing must not rescan the
    // whole history, nor should a stats failure hide an otherwise valid page.
    if (refreshStats) {
      const revision = ++statsToken;
      void api.getStats().then((stats) => {
        if (revision === statsToken) set({ stats });
      }).catch(() => { /* Leave the last valid counts in place. */ });
    }

    try {
      const query = { ...get().query, cursor: null };
      const page = await api.listItems(query);
      if (token !== requestToken) return;

      const activeId = page.items.some((i) => i.id === get().activeId)
        ? get().activeId
        : (page.items[0]?.id ?? null);

      set({
        items: page.items,
        total: page.total ?? null,
        cursor: page.next ?? null,
        loading: false,
        activeId,
        // Drop selected ids that fell out of the current result set.
        selection: get().selection.filter((id) => page.items.some((i) => i.id === id)),
      });
    } catch (e) {
      if (token !== requestToken) return;
      set({
        loading: false, error: errorMessage(e),
        items: [], selection: [], activeId: null, cursor: null, total: null,
      });
    }
  },

  async loadMore(retry = false) {
    const { cursor, loadingMore, loadingMoreError, loading, items, query } = get();
    if (!cursor || loadingMore || loading || (loadingMoreError && !retry)) return;

    const token = requestToken;
    set({ loadingMore: true, loadingMoreError: null });

    try {
      const page = await api.listItems({ ...query, cursor });
      if (token !== requestToken) return;

      // Guard against a duplicate page arriving from a double-triggered scroll.
      const known = new Set(items.map((i) => i.id));
      const fresh = page.items.filter((i) => !known.has(i.id));

      set({
        items: [...items, ...fresh],
        cursor: page.next ?? null,
        loadingMore: false,
      });
    } catch (e) {
      if (token !== requestToken) return;
      // The viewport still intersects the end of the list. Automatically
      // retrying from that observer would spin on a persistent IPC failure.
      set({ loadingMore: false, loadingMoreError: errorMessage(e) });
    }
  },

  setQuery(patch, debounceMs = 0) {
    // Debounce *only* IPC. The field, list, preview, keyboard selection and
    // command palette must describe the same query even before its timer fires.
    // Bump the epoch now so a superseded request cannot repopulate old rows.
    clearTimeout(searchTimer);
    ++requestToken;
    set({
      query: { ...get().query, ...patch, cursor: null },
      items: [],
      cursor: null,
      total: null,
      activeId: null,
      selection: [],
      loading: true,
      loadingMore: false,
      loadingMoreError: null,
      error: null,
    });
    if (debounceMs > 0) {
      searchTimer = setTimeout(() => void get().refresh(false), debounceMs);
    } else {
      void get().refresh(false);
    }
  },

  setSearch(text, debounceMs = 0) {
    if (text === get().query.text) return;
    // An explicit sort survives typing, deleting and clearing the field.
    // Choosing Best match returns to automatic ranking for future searches.
    const sort = get().explicitSort ?? automaticSort(text);
    get().setQuery({ text, sort }, text.trim() ? debounceMs : 0);
  },

  setFilter(filter) {
    get().setQuery({ filter, collection: null });
  },

  setSort(sort) {
    set({ explicitSort: sort === "relevance" ? null : sort });
    get().setQuery({ sort: sort === "relevance" ? automaticSort(get().query.text) : sort });
  },

  toggleKind(kind) {
    const kinds = get().query.kinds;
    get().setQuery({
      kinds: kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind],
    });
  },

  toggleTag(id) {
    const tags = get().query.tags;
    get().setQuery({
      tags: tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id],
    });
  },

  setCollection(id) {
    get().setQuery({ collection: id, filter: "all" });
  },

  resetFilters() {
    const { text, sort } = get().query;
    get().setQuery({ ...emptyQuery(), text, sort });
  },

  // -------------------------------------------------------------------------

  select(id, mode = "replace") {
    const { selection, items } = get();
    // A late pointer event from a row removed by an input change must not
    // reactivate its preview while the next search is still pending.
    if (!items.some((entry) => entry.id === id)) return;

    if (mode === "toggle") {
      set({
        selection: selection.includes(id)
          ? selection.filter((s) => s !== id)
          : [...selection, id],
        activeId: id,
      });
      return;
    }

    if (mode === "range" && selection.length) {
      const anchor = selection[selection.length - 1]!;
      const from = items.findIndex((i) => i.id === anchor);
      const to = items.findIndex((i) => i.id === id);
      if (from !== -1 && to !== -1) {
        const [lo, hi] = from < to ? [from, to] : [to, from];
        const range = items.slice(lo, hi + 1).map((i) => i.id);
        const merged = [...new Set([...selection, ...range])];
        set({ selection: merged, activeId: id });
        return;
      }
    }

    set({ selection: [id], activeId: id });
  },

  clearSelection() {
    set({ selection: [] });
  },

  setActive(id) {
    if (id != null && !get().items.some((entry) => entry.id === id)) return;
    set({ activeId: id });
  },

  moveActive(delta) {
    const { items, activeId } = get();
    if (!items.length) return;

    const current = items.findIndex((i) => i.id === activeId);
    const next = current < 0 ? 0 : Math.max(0, Math.min(items.length - 1, current + delta));
    const target = items[next];
    if (!target) return;

    set({ activeId: target.id, selection: [target.id] });

    // Fetch ahead when the cursor approaches the end of the loaded window.
    if (next > items.length - 12) void get().loadMore();
  },

  // -------------------------------------------------------------------------

  async reloadReference() {
    const revision = ++statsToken;
    try {
      const [tags, collections, stats] = await Promise.all([
        api.listTags(),
        api.listCollections(),
        api.getStats(),
      ]);
      set({ tags, collections, ...(revision === statsToken && { stats }) });
    } catch (e) {
      set({ error: errorMessage(e) });
    }
  },

  receiveSettings(settings) {
    // save_settings echoes the saved object to both webviews. On the writer,
    // a newer local edit may already be queued when that echo arrives.
    if (savingSettings) return;
    set({ settings: publicSettings(settings) });
    applyTheme(settings);
  },

  async applySettings(patch) {
    const before = get().settings;
    if (!before) return;
    const next = publicSettings({ ...before, ...patch });
    if (patch.ai && !sameDestination(before.ai, patch.ai)) {
      next.ai = { ...next.ai, api_key_set: false };
    }
    set({ settings: next });
    if (patch.theme !== undefined || patch.accent !== undefined) applyTheme(next);

    // Coalesce edits made during an IPC call and serialize writes. A slow
    // response must never roll back newer keystrokes, toggles or theme edits.
    const pendingAi = queuedSettings?.ai;
    queuedSettings = { ...queuedSettings, ...patch };
    // A key belongs only to the provider and endpoint it was submitted for.
    // Never forward it when a second edit switches either destination.
    if (patch.ai && patch.ai.api_key === undefined && pendingAi?.api_key !== undefined
      && sameDestination(pendingAi, patch.ai)) {
      queuedSettings.ai = { ...patch.ai, api_key: pendingAi.api_key };
    }
    if (savingSettings) return savingSettings;
    savingSettings = Promise.resolve().then(async () => {
      let persisted = before;
      try {
        while (queuedSettings) {
          const changes = queuedSettings;
          queuedSettings = undefined;
          try {
            persisted = publicSettings(await api.saveSettings({ ...persisted, ...changes }));
          } catch (e) {
            get().toast(errorMessage(e), "error");
          }
        }
        set({ settings: persisted });
        applyTheme(persisted);
      } finally {
        savingSettings = undefined;
      }
    });
    return savingSettings;
  },

  setVault(vault) {
    set({ vault });
  },

  setPaletteOpen(open) {
    set({ paletteOpen: open });
  },

  toast(message, tone = "info") {
    const id = ++toastSeq;
    set({ toasts: [...get().toasts.slice(-3), { id, message, tone }] });
    // Errors stay long enough to read; confirmations get out of the way.
    window.setTimeout(() => get().dismissToast(id), tone === "error" ? 6000 : 2600);
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

/**
 * Push theme and accent into the document. Mirrored into `localStorage` so the
 * bootstrap script in `index.html` can apply them before the next first paint.
 */
export function applyTheme(settings: Settings) {
  const dark =
    settings.theme === "dark" ||
    (settings.theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  document.documentElement.classList.toggle("dark", dark);
  applyPalette(settings.accent);

  try {
    localStorage.setItem("nexus.theme", settings.theme);
    localStorage.setItem("nexus.accent", settings.accent);
  } catch {
    // Private mode or a locked-down webview; the in-memory value still applies.
  }
}

/** Keep "system" theme reactive to OS changes while the app is open. */
export function watchSystemTheme() {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => {
    const settings = useApp.getState().settings;
    if (settings?.theme === "system") applyTheme(settings);
  };
  media.addEventListener("change", handler);
  return () => media.removeEventListener("change", handler);
}
