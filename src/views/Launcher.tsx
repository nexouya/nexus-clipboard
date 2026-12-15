/**
 * The quick picker.
 *
 * Summoned by the global hotkey over whatever the user is working in. It has
 * one job — find an entry and paste it — so it is search-first, keyboard-only,
 * and dismisses itself the moment the job is done.
 */

import clsx from "clsx";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowUpDown, AppWindow, Code2, CornerDownLeft, Files, Image as ImageIcon, Inbox, Layers, Link2, Search, Type, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Brand } from "@/components/Brand";
import { ItemIcon } from "@/components/ItemIcon";
import { Badge, EmptyState, IconButton, Kbd, Spinner, Tooltip } from "@/components/ui";
import * as api from "@/lib/api";
import { EVENTS, on } from "@/lib/events";
import { highlightParts, itemSubtitle, kindColor, kindLabel, relativeTime } from "@/lib/format";
import { highlight } from "@/lib/highlight";
import type { Item, Kind, Settings } from "@/lib/types";
import { errorMessage } from "@/lib/types";
import { pickerQuery } from "@/lib/search";
import { useApp, watchSystemTheme } from "@/store/app";

/** Kinds offered as quick filters, in the order they appear. */
const QUICK_KINDS = ["text", "link", "code", "image", "files"] as const;
const QUICK_GLYPHS = { text: Type, link: Link2, code: Code2, image: ImageIcon, files: Files };

export function LauncherView() {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
  const [results, setResults] = useState<Item[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const settings = useApp((s) => s.settings);
  const [revision, setRevision] = useState(0);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const visible = useRef(true);
  const pasting = useRef(false);
  const keepOpen = useRef(false);
  const session = useRef(0);
  const filterKey = JSON.stringify([query, kind]);
  // A stale result should not even be visible (including its preview and
  // aria-activedescendant) during the next search's debounce or IPC latency.
  const items = loadedFor === filterKey && !error ? results : [];
  const selected = items[index];
  const activeId = useRef<number | undefined>(undefined);
  useLayoutEffect(() => { activeId.current = selected?.id; }, [selected?.id]);

  useLayoutEffect(() => {
    setLoadedFor(null);
    setResults([]);
    setIndex(0);
    setError(null);
    setLoading(true);
  }, [filterKey]);

  // Settings are shared between Tauri windows, not between JS runtimes.
  useEffect(() => {
    let stale = false;
    const receive = useApp.getState().receiveSettings;
    const stopTheme = watchSystemTheme();
    const stopSettings = on<Settings>(EVENTS.settingsChanged, (next) => {
      stale = true;
      receive(next);
    });
    void api.getSettings().then((value) => {
      if (!stale) receive(value);
    }).catch((e) => {
      if (!stale) setError(errorMessage(e));
    });
    return () => {
      stale = true;
      stopTheme();
      stopSettings();
    };
  }, []);

  // Invalidate the *previous* request immediately, not when the debounce ends.
  // An old row must never be pasted while the user types a different search.
  useLayoutEffect(() => {
    if (!visible.current) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(async () => {
      try {
        const page = await api.listItems(pickerQuery(query, kind));
        if (cancelled || !visible.current) return;
        setResults(page.items);
        setLoadedFor(filterKey);
        // A background capture can insert a new first row while the user
        // navigates. Preserve their actual target, never its former index.
        const previous = activeId.current;
        setIndex(previous == null ? 0 : Math.max(0, page.items.findIndex((i) => i.id === previous)));
      } catch (e) {
        if (cancelled || !visible.current) return;
        setLoadedFor(null);
        setResults([]);
        setError(errorMessage(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, query ? 110 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, kind, filterKey, revision]);

  const hide = useCallback(async () => {
    if (!visible.current) return;
    visible.current = false;
    ++session.current;
    try {
      await api.hideLauncher();
    } catch (e) {
      visible.current = true;
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    let refreshTimer = 0;
    let focusFrame = 0;
    const stopHotkey = on<string>(EVENTS.hotkey, (action) => {
      if (action !== "launcher") return;
      window.clearTimeout(refreshTimer);
      ++session.current;
      visible.current = true;
      keepOpen.current = false;
      setLoadedFor(null);
      setResults([]);
      setQuery("");
      setKind(null);
      setIndex(0);
      setRevision((n) => n + 1);
      window.cancelAnimationFrame(focusFrame);
      focusFrame = window.requestAnimationFrame(() => inputRef.current?.focus());
    });
    const stopHistory = on(EVENTS.historyChanged, () => {
      if (!visible.current || document.hidden) return;
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        if (visible.current) setRevision((n) => n + 1);
      }, 150);
    });

    return () => {
      window.clearTimeout(refreshTimer);
      window.cancelAnimationFrame(focusFrame);
      stopHotkey();
      stopHistory();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const stop = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (disposed) return;
      if (focused) {
        keepOpen.current = false;
      } else if (!keepOpen.current) {
        void hide();
      }
    });
    return () => {
      disposed = true;
      void stop.then((fn) => fn()).catch(() => {});
    };
  }, [hide]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [index, loadedFor]);

  const paste = useCallback(async (item: Item, plain = false) => {
    if (!visible.current || pasting.current || loading || error || loadedFor !== filterKey) return;
    pasting.current = true;
    const currentSession = session.current;
    const mode = plain ? "copy_plain" : settings?.paste_on_select ? "paste" : "copy_only";
    // use_item owns hide-before-focus on Windows. A second hide here both
    // ignores hide_after_paste and can close an already-reopened picker.
    keepOpen.current = mode === "paste" && !settings?.hide_after_paste;
    try {
      await api.useItem(item.id, mode);
    } catch (e) {
      if (currentSession === session.current) {
        keepOpen.current = false;
        setError(errorMessage(e));
      }
    } finally {
      pasting.current = false;
    }
  }, [error, filterKey, loadedFor, loading, settings]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.altKey) return;
    if (e.ctrlKey || e.metaKey) {
      if (/^[1-5]$/.test(e.key)) {
        e.preventDefault();
        const target = QUICK_KINDS[Number(e.key) - 1];
        if (target) setKind((k) => (k === target ? null : target));
        inputRef.current?.focus();
      }
      return;
    }
    const inSearch = e.target === inputRef.current;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setIndex((i) => Math.max(0, Math.min(items.length - 1, i + 1)));
        break;
      case "ArrowUp":
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
        break;
      case "Home":
      case "End":
        if (inSearch && query) return;
        e.preventDefault();
        setIndex(e.key === "Home" ? 0 : Math.max(0, items.length - 1));
        break;
      case "Enter":
        if (!inSearch) return;
        e.preventDefault();
        if (selected && !e.repeat) void paste(selected, e.shiftKey);
        break;
      case "Escape":
        e.preventDefault();
        if (query || kind) {
          setQuery("");
          setKind(null);
          inputRef.current?.focus();
        } else {
          void hide();
        }
        break;
      case "Tab": {
        if (!inSearch) return;
        e.preventDefault();
        const order: Array<Kind | null> = [null, ...QUICK_KINDS];
        const current = order.indexOf(kind);
        const next = order[(current + (e.shiftKey ? -1 : 1) + order.length) % order.length];
        setKind(next ?? null);
        break;
      }
    }
  };

  // --- render -------------------------------------------------------------

  return (
    <div
      onKeyDown={onKeyDown}
      className="nx-picker"
    >
      {/* Search ---------------------------------------------------------- */}
      <div className="nx-quick-bar drag-region" data-tauri-drag-region="">
        <Brand compact />
        <div className="nx-quick-search no-drag">
          <Search aria-hidden />
          <input
            ref={inputRef}
            aria-label="Search clipboard"
            dir="auto"
            aria-controls="quick-entries"
            aria-busy={loading}
            autoComplete="off"
            aria-autocomplete="list"
            aria-activedescendant={selected && !error ? `quick-row-${index}` : undefined}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your clipboard history…"
            spellCheck={false}
            className={clsx(
              "no-drag min-w-0 flex-1 bg-transparent text-[14.5px] text-text",
              "outline-none placeholder:text-text-faint selectable",
            )}
          />
          {loading && <Spinner className="size-3.5 text-text-faint" />}
          {query && <IconButton
            aria-label="Clear search"
            variant="ghost"
            size="xs"
            icon={<X />}
            onClick={() => { setQuery(""); inputRef.current?.focus(); }}
          />}
        </div>
        <Tooltip label="Open the full window" side="bottom">
          <IconButton
            aria-label="Open the full window"
            icon={<AppWindow />}
            onClick={() => void api.showMain().catch((e) => setError(errorMessage(e)))}
          />
        </Tooltip>
        <Tooltip label="Close quick picker" side="bottom">
          <IconButton
            aria-label="Close quick picker"
            variant="ghost"
            icon={<X />}
            onClick={() => void hide()}
          />
        </Tooltip>
      </div>

      {/* Kind filters ---------------------------------------------------- */}
      <div className="nx-quick-filters no-drag scroll-area" role="group" aria-label="Filter by type">
        <FilterPill active={kind === null} onClick={() => { setKind(null); inputRef.current?.focus(); }}>
          <Layers /> All
        </FilterPill>
        {QUICK_KINDS.map((k, i) => {
          const Glyph = QUICK_GLYPHS[k];
          return (
            <FilterPill
              key={k}
              active={kind === k}
              hint={`Ctrl ${i + 1}`}
              onClick={() => { setKind(kind === k ? null : k); inputRef.current?.focus(); }}
            >
              <Glyph /> {kindLabel(k)}
            </FilterPill>
          );
        })}
      </div>

      {/* Results + preview ----------------------------------------------- */}
      <div className="nx-quick-content">
        <div ref={listRef} id="quick-entries" role="listbox" aria-label="Quick entries" className="nx-quick-list scroll-area">
          {error ? (
            <p className="px-4 py-6 text-center text-[12px] text-[var(--danger)]">{error}</p>
          ) : items.length === 0 && !loading ? (
            <EmptyState
              icon={<Inbox />}
              title={query.trim() || kind ? "No matches" : "Nothing yet"}
              description={query.trim() || kind ? undefined : "Copy something to get started."}
            />
          ) : (
            items.map((item, i) => (
              <Row
                key={item.id}
                item={item}
                index={i}
                active={i === index}
                search={query}
                blur={item.sensitive || item.encrypted}
                onHover={() => setIndex(i)}
                onClick={() => void paste(item)}
              />
            ))
          )}
        </div>

        <div className="nx-quick-preview">
          {selected && !error ? (
            <>
              <div className="nx-quick-heading">
                <Badge color={kindColor(selected.kind)}>{kindLabel(selected.kind)}</Badge>
                <span className="truncate">{itemSubtitle(selected)}</span>
              </div>
              <div className="min-h-0 flex-1">
                <QuickPreview key={selected.id} item={selected} blur={selected.sensitive || selected.encrypted} />
              </div>
            </>
          ) : (
            <div className="h-full" />
          )}
        </div>
      </div>

      {/* Footer ---------------------------------------------------------- */}
      <div className="nx-quick-footer">
        <span className="flex items-center gap-1">
          <Kbd>
            <CornerDownLeft className="size-2.5" />
          </Kbd>
          {settings?.paste_on_select ? "paste" : "copy"}
        </span>
        <span className="flex items-center gap-1">
          <Kbd>⇧</Kbd>
          <Kbd>
            <CornerDownLeft className="size-2.5" />
          </Kbd>
          copy plain text
        </span>
        <span className="flex items-center gap-1">
          <Kbd>
            <ArrowUpDown className="size-2.5" />
          </Kbd>
          navigate
        </span>
        <span className="flex items-center gap-1">
          <Kbd>Tab</Kbd> filter
        </span>
        <div className="flex-1" />
        <span className="tabular-nums">{items.length ? `${index + 1} / ${items.length}` : "—"}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function FilterPill({
  children,
  active,
  hint,
  onClick,
}: {
  children: React.ReactNode;
  active: boolean;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={hint}
      className="nx-quick-filter"
      aria-pressed={active}
    >
      {children}
    </button>
  );
}

function Row({
  item,
  index,
  active,
  search,
  blur,
  onHover,
  onClick,
}: {
  item: Item;
  index: number;
  active: boolean;
  search: string;
  blur: boolean;
  onHover: () => void;
  onClick: () => void;
}) {
  const parts = useMemo(
    () => blur ? [{ text: "Protected entry", hit: false }] : highlightParts(item.preview, search),
    [item.preview, search, blur],
  );

  return (
    <div
      data-index={index}
      role="option"
      aria-selected={active}
      id={`quick-row-${index}`}
      onMouseMove={onHover}
      onClick={onClick}
      className="nx-quick-row"
    >
      <ItemIcon item={item} size={34} />
      <div className="min-w-0 flex-1">
        <div className="truncate nx-quick-title" dir="auto">
          {parts.map((part, i) =>
            part.hit ? (
              <mark key={i} className="nexus-hit">
                {part.text}
              </mark>
            ) : (
              <span key={i}>{part.text}</span>
            ),
          )}
        </div>
        <div className="truncate nx-quick-info">{itemSubtitle(item)}</div>
      </div>
      <span className="nx-quick-info shrink-0 tabular-nums">
        {relativeTime(item.updated_at)}
      </span>
    </div>
  );
}

function QuickPreview({ item, blur }: { item: Item; blur: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [body, setBody] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setImage(null);
    setBody(null);
    setFailed(false);

    if (blur) return;
    if (item.kind === "image") {
      api.getImage(item.id).then((uri) => !cancelled && setImage(uri)).catch(() => { if (!cancelled) setFailed(true); });
    } else if (!item.encrypted) {
      api
        .getItem(item.id, false)
        .then((full) => !cancelled && setBody(full.body ?? full.preview))
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [item.id, item.kind, item.encrypted, blur]);

  const highlighted = useMemo(() => {
    if (!body) return null;
    if (item.kind !== "code" && item.kind !== "json") return null;
    return highlight(body, item.kind === "json" ? "json" : item.meta.language);
  }, [body, item.kind, item.meta.language]);

  if (blur) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-[12px] text-text-muted">
        Protected entry · Reveal in the main window
      </div>
    );
  }

  if (item.kind === "image") {
    return (
      <div className="flex h-full items-center justify-center p-3">
        {failed ? <p className="text-text-muted">Preview unavailable</p> : image ? (
          <img
            src={image}
            onError={() => setFailed(true)}
            alt="Clipboard image"
            className="max-h-full max-w-full rounded-[var(--radius-sm)] object-contain"
            draggable={false}
          />
        ) : (
          <Spinner className="size-4 text-text-faint" />
        )}
      </div>
    );
  }

  if (item.kind === "color" && item.meta.color) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4">
        <div
          className="size-24 rounded-[var(--radius-lg)] border border-border"
          style={{ backgroundColor: item.meta.color }}
        />
        <span className="font-mono text-[13px]">{item.preview}</span>
      </div>
    );
  }

  const isMono = item.kind === "code" || item.kind === "json";
  const text = item.encrypted ? item.preview : (body ?? item.preview);

  return (
    <div className="scroll-area h-full overflow-auto p-3">
      <pre
        dir={isMono ? "ltr" : "auto"}
        className={clsx(
          "nx-quick-text whitespace-pre-wrap break-words",
          isMono ? "font-mono leading-[1.6]" : "font-sans leading-relaxed",
          blur && "blur-[4px]",
        )}
      >
        {highlighted ? (
          <code className="hljs" dangerouslySetInnerHTML={{ __html: highlighted }} />
        ) : isMono ? <code>{text}</code> : text}
      </pre>
    </div>
  );
}
