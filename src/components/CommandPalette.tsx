/**
 * The command palette.
 *
 * One keystroke away from every action in the app. Commands are scored with a
 * subsequence matcher (so "cph" finds "Copy as plain text") rather than a plain
 * substring test, which is what makes typing three letters enough.
 */

import clsx from "clsx";
import {
  ArchiveRestore,
  ArrowDownUp,
  Clock,
  Copy,
  Database,
  Download,
  Eraser,
  FileUp,
  KeyRound,
  Layers,
  Moon,
  Pause,
  Pin,
  Play,
  Search,
  Settings2,
  Star,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import type { ComponentType } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ConfirmDialog, Dialog, Kbd } from "@/components/ui";
import * as api from "@/lib/api";
import { errorMessage, type SmartFilter, type SortBy } from "@/lib/types";
import { useApp } from "@/store/app";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: ComponentType<{ className?: string }>;
  shortcut?: string[];
  confirm?: string;
  run: () => void | Promise<void>;
}

/**
 * Subsequence match with a simple relevance score.
 *
 * Returns `null` when the query does not match at all. Higher scores are
 * better: consecutive characters and word-start matches are rewarded, which
 * puts "Clear history" above "Collections" for the query "cl".
 */
function score(text: string, query: string): number | null {
  if (!query) return 0;

  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();

  let hi = 0;
  let total = 0;
  let streak = 0;

  for (const char of needle) {
    const found = haystack.indexOf(char, hi);
    if (found === -1) return null;

    if (found === hi && hi > 0) {
      streak += 1;
      total += 8 + streak * 2;
    } else {
      streak = 0;
      total += 1;
    }
    // Matching the first letter of a word is a strong signal.
    if (found === 0 || haystack[found - 1] === " ") total += 6;

    hi = found + 1;
  }

  // Prefer shorter labels when scores are otherwise close.
  return total - haystack.length * 0.05;
}

export function CommandPalette({
  open,
  onClose,
  onOpenSettings,
}: {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<Command | null>(null);

  const commands = useCommands(onClose, onOpenSettings);

  const results = useMemo(() => {
    if (!query.trim()) return commands;
    return commands
      .map((command) => ({
        command,
        score: Math.max(
          score(command.label, query) ?? -Infinity,
          (score(`${command.group} ${command.label}`, query) ?? -Infinity) - 4,
        ),
      }))
      .filter((entry) => entry.score > -Infinity)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.command);
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
    }
  }, [open]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  // Keep the highlighted command scrolled into view.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [index]);

  // Group headings, preserving the ranked order within each group.
  const grouped = useMemo(() => {
    const map = new Map<string, Command[]>();
    for (const command of results) {
      const list = map.get(command.group) ?? [];
      list.push(command);
      map.set(command.group, list);
    }
    return [...map.entries()];
  }, [results]);

  // Ranking interleaves categories. Navigation must follow rendered groups,
  // not the ungrouped ranking (which could run the wrong command).
  const ordered = grouped.flatMap(([, entries]) => entries);
  const run = async (command: Command) => {
    try {
      await command.run();
    } catch (e) {
      useApp.getState().toast(errorMessage(e), "error");
    }
  };
  const choose = (command: Command) => {
    onClose();
    if (command.confirm) setPending(command);
    else void run(command);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if (!(e.target instanceof HTMLInputElement)) return;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setIndex((i) => Math.max(0, Math.min(results.length - 1, i + 1)));
        break;
      case "ArrowUp":
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
        break;
      case "Enter": {
        e.preventDefault();
        const command = ordered[index];
        if (command && !e.repeat) choose(command);
        break;
      }
      case "Escape":
        e.preventDefault();
        onClose();
        break;
    }
  };

  let flatIndex = -1;

  if (pending) {
    return (
      <ConfirmDialog
        open
        title={pending.label}
        description={pending.confirm}
        destructive
        confirmLabel={pending.id === "empty-trash" ? "Empty trash" : "Run cleanup"}
        onClose={() => setPending(null)}
        onConfirm={() => void run(pending)}
      />
    );
  }

  return (
    <Dialog open={open} onClose={onClose} title="" ariaLabel="Command palette" width={560}>
      <div className="nx-command" onKeyDown={onKeyDown}>
        <div className="nx-command-search">
          <Search className="size-4 shrink-0 text-text-faint" />
          <input
            autoFocus
            aria-label="Find a command"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command…"
            className="flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-text-faint selectable"
          />
          <Kbd>Esc</Kbd>
        </div>

        <div ref={listRef} className="nx-command-list scroll-area">
          {results.length === 0 ? (
            <p className="px-3 py-8 text-center text-[12.5px] text-text-faint">
              No commands match “{query}”.
            </p>
          ) : (
            grouped.map(([group, items]) => (
              <div key={group}>
                <div className="px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider text-text-faint">
                  {group}
                </div>
                {items.map((command) => {
                  flatIndex += 1;
                  const active = flatIndex === index;
                  const current = flatIndex;
                  return (
                    <button
                      key={command.id}
                      data-index={current}
                      data-active={active}
                      onFocus={() => setIndex(current)}
                      onMouseMove={() => setIndex(current)}
                      onClick={() => choose(command)}
                      className={clsx(
                        "flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2 py-1.5",
                        "text-left text-[12.5px] transition-colors",
                        active ? "bg-surface-2 text-text" : "text-text-muted",
                      )}
                    >
                      <command.icon
                        className={clsx(
                          "size-3.5 shrink-0",
                          active ? "text-[var(--accent)]" : "text-text-faint",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{command.label}</span>
                      {command.hint && (
                        <span className="shrink-0 text-[11px] text-text-faint">
                          {command.hint}
                        </span>
                      )}
                      {command.shortcut?.map((key) => <Kbd key={key}>{key}</Kbd>)}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="nx-command-footer">
          <span className="flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> navigate
          </span>
          <span className="flex items-center gap-1">
            <Kbd>↵</Kbd> run
          </span>
          <div className="flex-1" />
          <span>{results.length} commands</span>
        </div>
      </div>
    </Dialog>
  );
}

/** Builds the command list from current state. */
function useCommands(onClose: () => void, onOpenSettings: () => void): Command[] {
  const store = useApp();

  return useMemo(() => {
    const { settings, selection, items, activeId, stats } = store;
    const targetIds = selection.length ? selection : activeId != null ? [activeId] : [];
    const target = items.find((i) => i.id === (activeId ?? targetIds[0]));

    const guard = async (label: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
        await store.refresh();
      } catch (e) {
        store.toast(`${label}: ${errorMessage(e)}`, "error");
      }
    };

    const commands: Command[] = [];

    // --- selection actions ---
    if (target && !store.loading && store.query.filter === "trash") {
      commands.push({
        id: "restore",
        label: targetIds.length > 1 ? `Restore ${targetIds.length} entries` : "Restore entry",
        group: "Entry",
        icon: ArchiveRestore,
        run: () => guard("Restore", () => api.restoreItems(targetIds)),
      });
    } else if (target && !store.loading) {
      commands.push(
        {
          id: "copy",
          label: "Copy to clipboard",
          group: "Entry",
          icon: Copy,
          shortcut: ["↵"],
          run: () => guard("Copy", () => api.useItem(target.id, "copy_only")),
        },
        {
          id: "pin",
          label: target.pinned ? "Unpin entry" : "Pin entry",
          group: "Entry",
          icon: Pin,
          run: () => guard("Pin", () => api.setPinned(target.id, !target.pinned)),
        },
        {
          id: "favorite",
          label: target.favorite ? "Remove from favourites" : "Add to favourites",
          group: "Entry",
          icon: Star,
          run: () => guard("Favourite", () => api.setFavorite(target.id, !target.favorite)),
        },
        {
          id: "delete",
          label:
            targetIds.length > 1 ? `Delete ${targetIds.length} entries` : "Delete entry",
          group: "Entry",
          icon: Trash2,
          run: () => guard("Delete", () => api.deleteItems(targetIds)),
        },
      );
    }

    // --- navigation ---
    const filters: Array<[SmartFilter, string, ComponentType<{ className?: string }>]> = [
      ["all", "Show all entries", Layers],
      ["today", "Show today", Clock],
      ["pinned", "Show pinned", Pin],
      ["favorites", "Show favourites", Star],
      ["vault", "Show vault", KeyRound],
      ["trash", "Show trash", Trash2],
    ];
    for (const [value, label, icon] of filters) {
      commands.push({
        id: `filter-${value}`,
        label,
        group: "Go to",
        icon,
        run: () => store.setFilter(value),
      });
    }

    // --- sorting ---
    const sorts: Array<[SortBy, string]> = [
      ["recent", "Sort by most recent"],
      ["created", "Sort by capture time"],
      ["frequency", "Sort by most used"],
      ["size", "Sort by size"],
    ];
    for (const [value, label] of sorts) {
      commands.push({
        id: `sort-${value}`,
        label,
        group: "View",
        icon: ArrowDownUp,
        run: () => store.setSort(value),
      });
    }

    // --- appearance ---
    if (settings) {
      commands.push(
        {
          id: "theme-dark",
          label: "Switch to dark theme",
          group: "View",
          icon: Moon,
          run: () => store.applySettings({ theme: "dark" }),
        },
        {
          id: "theme-light",
          label: "Switch to light theme",
          group: "View",
          icon: Sun,
          run: () => store.applySettings({ theme: "light" }),
        },
        {
          id: "capture-toggle",
          label: settings.capture_enabled ? "Pause clipboard capture" : "Resume clipboard capture",
          group: "Capture",
          icon: settings.capture_enabled ? Pause : Play,
          run: () => store.applySettings({ capture_enabled: !settings.capture_enabled }),
        },
        {
          id: "capture-now",
          label: "Capture clipboard now",
          group: "Capture",
          icon: Download,
          run: () => guard("Capture", () => api.captureNow()),
        },
      );
    }

    // --- maintenance ---
    commands.push(
      {
        id: "settings",
        label: "Open settings",
        group: "App",
        icon: Settings2,
        shortcut: ["Ctrl", ","],
        run: onOpenSettings,
      },
      {
        id: "maintenance",
        label: "Run cleanup now",
        confirm: "Cleanup applies your retention rules and can permanently remove expired entries.",
        group: "App",
        icon: Eraser,
        run: () =>
          guard("Cleanup", async () => {
            const report = await api.runMaintenance();
            store.toast(
              `Cleaned up ${report.expired + report.overflowed} entries and ${report.blobs_removed} files`,
              "success",
            );
          }),
      },
      {
        id: "compact",
        label: "Compact database",
        group: "App",
        icon: Database,
        run: () =>
          guard("Compact", async () => {
            const size = await api.compactDatabase();
            store.toast(`Database is now ${(size / 1_048_576).toFixed(1)} MB`, "success");
          }),
      },
      {
        id: "data-dir",
        label: "Open data folder",
        group: "App",
        icon: FileUp,
        run: () => api.openDataDir(),
      },
    );

    if (stats?.trash) {
      commands.push({
        id: "empty-trash",
        label: `Empty trash (${stats.trash})`,
        confirm: "All entries in the trash will be permanently deleted. This cannot be undone.",
        group: "App",
        icon: Trash2,
        run: () => guard("Empty trash", () => api.emptyTrash()),
      });
    }

    commands.push({
      id: "export",
      label: "Export history…",
      group: "App",
      icon: Upload,
      run: onOpenSettings,
    });

    return commands;
    // The store object identity changes on every update, which is exactly when
    // the command list needs rebuilding.
  }, [store, onClose, onOpenSettings]);
}
