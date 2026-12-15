/**
 * The main window: sidebar, search, list and preview.
 */

import clsx from "clsx";
import {
  ArchiveRestore,
  ArrowDownUp,
  Command,
  PanelLeft,
  Pause,
  Play,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { EmptyStack } from "@/components/Brand";
import { CommandPalette } from "@/components/CommandPalette";
import { HistoryViewMenu } from "@/components/HistoryViewMenu";
import { ItemList } from "@/components/ItemList";
import { OrganizeButton } from "@/components/Organizer";
import { Preview } from "@/components/Preview";
import { SettingsPanel } from "@/components/Settings";
import { Sidebar } from "@/components/Sidebar";
import {
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  Kbd,
  Menu,
  MenuItem,
  MenuLabel,

  Tooltip,
} from "@/components/ui";
import * as api from "@/lib/api";
import { EVENTS, on } from "@/lib/events";
import { historyColumns, historyStep, readHistoryView, saveHistoryView } from "@/lib/historyView";
import { historyShortcut } from "@/lib/shortcuts";
import { automaticSort } from "@/lib/search";
import { count, kindLabel } from "@/lib/format";
import type { SmartFilter, SortBy } from "@/lib/types";
import { errorMessage } from "@/lib/types";
import { useApp } from "@/store/app";

const FILTER_TITLES: Record<SmartFilter, string> = {
  all: "History", today: "Today", pinned: "Pinned", favorites: "Favourites",
  frequent: "Frequent", vault: "Vault", trash: "Trash", unused: "Unused", large: "Large entries",
};

const SORT_LABELS: Record<SortBy, string> = {
  recent: "Recent",
  created: "Captured",
  frequency: "Most used",
  size: "Largest",
  relevance: "Best match",
};

export function MainView() {
  const store = useApp();
  const [showSettings, setShowSettings] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [view, setView] = useState(readHistoryView);
  const [columns, setColumns] = useState(1);
  // React restores the pane on return from Settings. A callback ref binds the
  // observer to that fresh element, and disconnects on unmount or mode change.
  const measureLibrary = useCallback((pane: HTMLElement | null) => {
    if (!pane) return;
    const update = () => setColumns(historyColumns(view, pane.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [view]);
  const search = store.query.text;
  const setSearch = store.setSearch;
  const [clearRequest, setClearRequest] = useState(0);
  const copying = useRef(false);

  const {
    items,
    activeId,
    selection,
    query,
    settings,
    stats,
    loading,
    loadingMore,
    loadingMoreError,
    cursor,
    error,
  } = store;

  // Only the launcher records the previous foreground window. A paste from
  // the main window could otherwise target a stale, unrelated application.
  const stale = loading || !!error;
  const trash = query.filter === "trash";
  const activate = useCallback(async (id: number) => {
    if (copying.current || stale || useApp.getState().query !== store.query) return;
    copying.current = true;
    try {
      await api.useItem(id, "copy_only");
      store.toast("Copied", "success");
    } catch (e) {
      store.toast(errorMessage(e), "error");
    } finally {
      copying.current = false;
    }
  }, [stale, store]);

  const moveSelection = useCallback(async () => {
    if (stale || !selection.length || useApp.getState().query !== store.query) return;
    try {
      const n = await (trash ? api.restoreItems(selection) : api.deleteItems(selection));
      store.toast(`${trash ? "Restored" : "Moved to trash:"} ${count(n)}`, "success");
      await store.refresh();
    } catch (e) {
      store.toast(errorMessage(e), "error");
    }
  }, [selection, stale, trash, store]);

  useEffect(() => {
    const navigate = on<string>(EVENTS.navigate, (route) => {
      if (route !== "/settings" && route !== "/settings?confirm=clear") return;
      useApp.getState().setPaletteOpen(false);
      setShowSettings(true);
      if (route === "/settings?confirm=clear") setClearRequest((n) => n + 1);
    });
    const hotkey = on<string>(EVENTS.hotkey, (which) => {
      if (which === "palette" && !showSettings && !document.querySelector('[role="dialog"]')) {
        useApp.getState().setPaletteOpen(true);
      }
    });
    return () => {
      navigate();
      hotkey();
    };
  }, [showSettings]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const overlay = store.paletteOpen || !!document.querySelector('[role="dialog"],[role="menu"]');
      if (showSettings) {
        if (!overlay && !e.defaultPrevented && !e.isComposing && e.key === "Escape") {
          e.preventDefault();
          setShowSettings(false);
          setClearRequest(0);
        }
        return;
      }
      const action = historyShortcut(e, overlay, view !== "list");
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case "commands":
          store.setPaletteOpen(true);
          break;
        case "settings":
          setShowSettings(true);
          break;
        case "search":
          document.querySelector<HTMLInputElement>("#nexus-search")?.focus();
          break;
        case "next":
        case "previous": {
          if (stale) break;
          const direction = action === "next" ? 1 : -1;
          const vertical = e.key === "ArrowDown" || e.key === "ArrowUp";
          const step = vertical && columns > 1
            ? historyStep(items.findIndex((item) => item.id === activeId), items.length, columns, direction)
            : direction;
          if (step) store.moveActive(step);
          break;
        }
        case "activate":
          if (activeId != null) void activate(activeId);
          break;
        case "delete":
          if (!trash) void moveSelection();
          break;
        case "escape":
          if (search) setSearch("");
          else store.clearSelection();
          break;
        case "pin": {
          const item = items.find((i) => i.id === activeId);
          if (!stale && !trash && item) {
            void api.setPinned(item.id, !item.pinned)
              .then(() => store.refresh())
              .catch((e) => store.toast(errorMessage(e), "error"));
          }
          break;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, activeId, items, columns, view, search, activate, stale, trash, moveSelection, showSettings]);

  if (showSettings) {
    return (
      <div className="h-full bg-bg">
        <SettingsPanel clearRequest={clearRequest} onClose={() => {
          setShowSettings(false);
          setClearRequest(0);
        }} />
      </div>
    );
  }

  const filtersActive =
    query.kinds.length > 0 || query.tags.length > 0 || query.source_app != null;

  const title = query.text.trim() ? "Search results" :
    (store.collections.find((collection) => collection.id === query.collection)?.name ?? FILTER_TITLES[query.filter]);
  const empty = !loading && !error && !items.length;

  return (
    <div className={clsx("nx-workspace", empty && "is-empty")}>
      {/* Sidebar ---------------------------------------------------------- */}
      <aside className="nx-sidebar">
        <Sidebar onOpenSettings={() => setShowSettings(true)} />
      </aside>

      <Dialog open={libraryOpen} onClose={() => setLibraryOpen(false)} title="Library" width={360}
        footer={<Button variant="primary" onClick={() => setLibraryOpen(false)}>Done</Button>}>
        <div className="nx-small-library">
          <Sidebar onOpenSettings={() => { setLibraryOpen(false); setShowSettings(true); }} />
        </div>
      </Dialog>

      {/* List ------------------------------------------------------------- */}
      <main className="nx-library" ref={measureLibrary}>
        <header className="nx-tools">
          <IconButton className="nx-show-library" aria-label="Open library"
            onClick={() => setLibraryOpen(true)} icon={<PanelLeft />} />
          <Input
            id="nexus-search"
            icon={<Search className="size-4.5" />}
            aria-label="Search history"
            dir="auto"
            placeholder="Search history…"
            value={search}
            spellCheck={false}
            autoComplete="off"
            aria-busy={loading}
            onChange={(e) => setSearch(e.target.value, 110)}
            className="flex-1"
            suffix={
              search ? (
                <button
                  onClick={() => {
                    setSearch("");
                    document.querySelector<HTMLInputElement>("#nexus-search")?.focus();
                  }}
                  className="rounded p-0.5 transition-colors hover:text-text"
                  aria-label="Clear search"
                >
                  <X className="size-3" />
                </button>
              ) : (
                <Kbd>/</Kbd>
              )
            }
          />

          <Tooltip label="Command palette" side="bottom">
            <IconButton
              aria-label="Command palette"
              onClick={() => store.setPaletteOpen(true)}
              icon={<Command className="size-3.5" />}
            />
          </Tooltip>

          <Tooltip label={settings?.capture_enabled ? "Pause capture" : "Resume capture"}>
            <Button
              aria-label="Toggle capture"
              aria-pressed={settings?.capture_enabled}
              className="nx-capture"
              variant={settings?.capture_enabled ? "ghost" : "primary"}
              onClick={() => settings && void store.applySettings({ capture_enabled: !settings.capture_enabled })}
              icon={
                settings?.capture_enabled ? (
                  <Pause className="size-3.5" />
                ) : (
                  <Play className="size-3.5" />
                )
              }
            >
              <span>{settings?.capture_enabled ? "Capturing" : "Paused"}</span>
            </Button>
          </Tooltip>
        </header>

        <div className="nx-list-heading">
          <h1 title={title}>{title}</h1>
          <span className="nx-result-count">
            {loading && !items.length ? "…" : count(store.total ?? items.length)}
            {store.total == null && cursor ? "+" : ""}
          </span>
          <HistoryViewMenu view={view} onChange={(next) => {
            setView(next);
            saveHistoryView(next);
            // Menu dismissal focuses its trigger, which would swallow Enter.
            // Explicitly hand control back to the history keyboard cursor.
            document.getElementById("nexus-history")?.focus({ preventScroll: true });
          }} />
          <Menu
            align="end"
            trigger={({ toggle, open }) => (
              <Tooltip label="Sort">
                <Button size="sm" aria-haspopup="menu" aria-expanded={open} onClick={toggle} icon={<ArrowDownUp className="size-3.5" />}>
                  {SORT_LABELS[query.sort]}
                </Button>
              </Tooltip>
            )}
          >
            <MenuLabel>Sort by</MenuLabel>
            {(Object.keys(SORT_LABELS) as SortBy[])
              .filter((s) => s !== "relevance" || automaticSort(query.text) === "relevance")
              .map((sort) => (
                <MenuItem
                  key={sort}
                  checked={query.sort === sort}
                  onSelect={() => store.setSort(sort)}
                >
                  {SORT_LABELS[sort]}
                </MenuItem>
              ))}
          </Menu>
        </div>

        {/* Active filters ------------------------------------------------ */}
        {filtersActive && (
          <div className="nx-filter-bar scroll-area flex flex-wrap items-center gap-1.5 px-3 py-1.5">
            <SlidersHorizontal className="size-3 text-text-faint" />
            {query.kinds.map((kind) => (
              <FilterChip key={kind} label={kindLabel(kind)} onRemove={() => store.toggleKind(kind)} />
            ))}
            {query.tags.map((id) => {
              const tag = store.tags.find((t) => t.id === id);
              return tag ? (
                <FilterChip
                  key={id}
                  label={tag.name}
                  color={tag.color}
                  onRemove={() => store.toggleTag(id)}
                />
              ) : null;
            })}
            {query.source_app && (
              <FilterChip
                label={query.source_app}
                onRemove={() => store.setQuery({ source_app: null })}
              />
            )}
            <button
              onClick={store.resetFilters}
              className="ml-1 text-[11px] text-text-faint transition-colors hover:text-text"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Bulk actions -------------------------------------------------- */}
        {selection.length > 1 && (
          <div className="nx-bulk flex flex-wrap items-center gap-2 px-3 py-1.5 animate-slide-up">
            <span className="text-[12px] font-medium text-text">
              {selection.length} selected
            </span>
            <div className="flex-1" />
            {!trash && !stale && <OrganizeButton ids={selection} />}
            <Button
              size="xs"
              onClick={() => void moveSelection()}
              disabled={stale}
              icon={trash ? <ArchiveRestore className="size-3" /> : <Trash2 className="size-3" />}
            >
              {trash ? "Restore" : "Move to trash"}
            </Button>
            <Button size="xs" variant="ghost" onClick={store.clearSelection}>
              Cancel
            </Button>
          </div>
        )}

        {(error || loadingMoreError) && (
          <div role="alert" className="nx-error scroll-area flex items-center justify-between gap-2">
            <span>{error || loadingMoreError}</span>
            <Button
              size="xs"
              onClick={() => {
                if (!settings) void store.init();
                else if (loadingMoreError) void store.loadMore(true);
                else void store.refresh();
              }}
            >
              Retry
            </Button>
          </div>
        )}

        <div className="min-h-0 flex-1">
          <ItemList
            view={view}
            columns={columns}
            items={items}
            activeId={activeId}
            selection={selection}
            search={query.text}
            density={settings?.density ?? "comfortable"}
            loading={loading}
            loadingMore={loadingMore}
            hasMore={cursor != null && !loadingMoreError}
            blurSecrets={settings?.blur_secrets ?? true}
            grouped={query.sort === "recent" || query.sort === "created"}
            time={query.sort === "created" ? "created_at" : "updated_at"}
            onSelect={store.select}
            onActivate={(id) => void activate(id)}
            onLoadMore={store.loadMore}
            emptyState={error ? undefined : <HistoryEmptyState
              searching={Boolean(query.text.trim()) || filtersActive}
              filtered={query.filter !== "all" || query.collection != null}
              enabled={settings?.capture_enabled ?? false}
            />}
          />
        </div>

        <footer className="nx-list-footer">
          <span className="tabular-nums">
            {stats ? `${count(stats.total)} total` : `${items.length} loaded`}
          </span>
          <div className="flex-1" />
          <span className="flex items-center gap-1">
            <Kbd>↵</Kbd> copy
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd> commands
          </span>
        </footer>
      </main>

      {/* Preview ---------------------------------------------------------- */}
      <aside className="nx-inspector" aria-label="Entry preview">
        <Preview itemId={activeId} onChanged={store.refresh} />
      </aside>

      <CommandPalette
        open={store.paletteOpen}
        onClose={() => store.setPaletteOpen(false)}
        onOpenSettings={() => {
          store.setPaletteOpen(false);
          setShowSettings(true);
        }}
      />
    </div>
  );
}

function FilterChip({
  label,
  color,
  onRemove,
}: {
  label: string;
  color?: string;
  onRemove: () => void;
}) {
  return (
    <span
      className={clsx(
        "nx-filter-chip inline-flex items-center gap-1 rounded-full border border-border",
        "bg-surface-2 py-0.5 pl-2 pr-1 text-[11px]",
      )}
      style={color ? { color: `color-mix(in srgb, ${color} 38%, var(--text))`, borderColor: `color-mix(in oklch, ${color} 35%, transparent)` } : undefined}
    >
      <span className="truncate">{label}</span>
      <button
        onClick={onRemove}
        aria-label={`Remove ${label} filter`}
        className="rounded-full p-0.5 opacity-60 transition-opacity hover:opacity-100"
      >
        <X className="size-2.5" />
      </button>
    </span>
  );
}

function HistoryEmptyState({
  searching,
  filtered,
  enabled,
}: {
  searching: boolean;
  filtered: boolean;
  enabled: boolean;
}) {
  if (searching) return (
    <EmptyState
      icon={<Search />}
      title="No matches"
      description="Try fewer words, or clear the filters in the sidebar."
    />
  );
  return (
    <EmptyState
      icon={<EmptyStack />}
      title={filtered ? "No entries here yet" : "Your history is empty"}
      description={filtered
        ? "Switch to All to see the rest of your history."
        : enabled
          ? "Copy text, links or images to see them here."
          : "Resume capture to start saving new entries."}
    />
  );
}
