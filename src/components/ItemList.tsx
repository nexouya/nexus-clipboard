/**
 * The history list.
 *
 * Virtualised with `@tanstack/react-virtual`, so a million rows cost the same
 * as fifty: only what fits on screen is mounted. Pagination is triggered from
 * the virtualiser's own range rather than a scroll listener, which keeps
 * loading in step with what the user can actually see.
 */

import clsx from "clsx";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Pin, Star } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef } from "react";

import { HistoryTile } from "@/components/HistoryTile";
import { ItemIcon } from "@/components/ItemIcon";
import { Badge, EmptyState, Skeleton } from "@/components/ui";
import { dayBucket, highlightParts, itemSubtitle, relativeTime } from "@/lib/format";
import type { HistoryView } from "@/lib/historyView";
import { galleryThumbnails } from "@/lib/thumbnails";
import type { Density, Item } from "@/lib/types";

const ROW_HEIGHT: Record<HistoryView, Record<Density, number>> = {
  list: { compact: 46, comfortable: 66, spacious: 82 },
  gallery: { compact: 176, comfortable: 209, spacious: 244 },
  grid: { compact: 118, comfortable: 145, spacious: 174 },
};
const HEADER_HEIGHT = 34;

type Row =
  | { type: "header"; key: string; label: string }
  | { type: "item"; key: string; start: number };

/** The list keeps its date separators. Cards pack continuously in result
 * order, so every full grid row contains three clips even across midnight.
 * Store only indices: thumbnails remain in the original paged records. */
function buildRows(items: Item[], grouped: boolean, time: "created_at" | "updated_at", columns: number) {
  const rows: Row[] = [];
  let bucket: number | undefined;
  for (let start = 0; start < items.length; start += columns) {
    const item = items[start]!;
    if (grouped) {
      const date = new Date(item[time]);
      const day = date.setHours(0, 0, 0, 0);
      // Localized date formatting can be relatively expensive; do it only
      // once per bucket, not once per previously loaded clip on every page.
      if (day !== bucket) {
        bucket = day;
        rows.push({ type: "header", key: `h${item.id}`, label: dayBucket(item[time]) });
      }
    }
    rows.push({ type: "item", key: `i${item.id}`, start });
  }
  return rows;
}

export function ItemList({
  view,
  columns,
  items,
  activeId,
  selection,
  search,
  density,
  loading,
  loadingMore,
  hasMore,
  blurSecrets,
  grouped = true,
  time = "updated_at",
  onSelect,
  onActivate,
  onContextMenu,
  onLoadMore,
  emptyState,
}: {
  view: HistoryView;
  columns: number;
  items: Item[];
  activeId: number | null;
  selection: number[];
  search: string;
  density: Density;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  blurSecrets: boolean;
  grouped?: boolean;
  time?: "created_at" | "updated_at";
  onSelect: (id: number, mode: "replace" | "toggle" | "range") => void;
  onActivate: (id: number) => void;
  onContextMenu?: (id: number, event: React.MouseEvent) => void;
  onLoadMore: () => void;
  emptyState?: React.ReactNode;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(
    () => buildRows(items, grouped && view === "list", time, columns),
    [items, grouped, time, columns, view],
  );
  const selectedIds = useMemo(() => new Set(selection), [selection]);
  const cursorIndex = useMemo(() => {
    if (activeId == null) return -1;
    if (view !== "list") return Math.floor(items.findIndex((item) => item.id === activeId) / columns);
    return rows.findIndex((r) => r.type === "item" && items[r.start]?.id === activeId);
  }, [activeId, rows, view, columns, items]);
  const rowHeight = ROW_HEIGHT[view][density];
  useEffect(() => {
    if (view === "gallery") return () => galleryThumbnails.clear();
  }, [view]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: useCallback(
      (index: number) => (rows[index]?.type === "header" ? HEADER_HEIGHT : rowHeight),
      [rows, rowHeight],
    ),
    // Enough overscan that fast scrolling never shows blank space, small enough
    // that we are not rendering hundreds of hidden rows.
    overscan: view === "list" ? 12 : view === "grid" ? 4 : 3,
    getItemKey: useCallback(
      (index: number) => `${view}:${density}:${columns}:${rows[index]?.key ?? index}`,
      [rows, view, density, columns],
    ),
  });

  const virtualRows = virtualizer.getVirtualItems();

  // Fetch the next page as the viewport approaches the end of what is loaded.
  useEffect(() => {
    const last = virtualRows[virtualRows.length - 1];
    if (!last) return;
    if (hasMore && !loadingMore && last.index >= rows.length - Math.ceil(10 / columns)) {
      onLoadMore();
    }
  }, [virtualRows, rows.length, hasMore, loadingMore, onLoadMore, columns]);

  // Measured rows include overscan, so checking only that a row is mounted
  // misses the first dozen arrow presses beyond the viewport. The virtualizer
  // handles partial visibility and scrolling here. Appending a page must not
  // jump the user back to the current cursor.
  useEffect(() => {
    if (cursorIndex >= 0) virtualizer.scrollToIndex(cursorIndex, { align: "auto" });
  }, [activeId, cursorIndex, rowHeight, virtualizer, columns, view]);

  if (loading && !items.length) {
    return (
      <div className="space-y-1 p-2">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-2" style={{ height: rowHeight }}>
            <Skeleton className="size-[34px] shrink-0" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3" style={{ width: `${45 + ((i * 13) % 40)}%` }} />
              <Skeleton className="h-2.5 w-24" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!items.length) {
    return <>{emptyState ?? <EmptyState title="Nothing here yet" />}</>;
  }

  return (
    <div
      ref={parentRef}
      id="nexus-history"
      data-view={view}
      data-density={density}
      data-columns={columns}
      role="listbox"
      aria-label="Clipboard entries"
      aria-multiselectable="true"
      aria-activedescendant={virtualRows.some((row) => row.index === cursorIndex) ? `entry-${activeId}` : undefined}
      tabIndex={0}
      className="nx-list scroll-area"
    >
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualRows.map((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return null;

          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              className="absolute left-0 top-0 w-full"
              style={{ height: virtualRow.size, transform: `translateY(${virtualRow.start}px)` }}
            >
              {row.type === "header" ? (
                <DateHeader label={row.label} />
              ) : (
                <div
                  className={view === "list" ? undefined : "nx-tile-row"}
                  style={view === "list" ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                >
                  {items.slice(row.start, row.start + columns).map((item, offset) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      view={view}
                      position={row.start + offset + 1}
                      total={hasMore ? -1 : items.length}
                      height={rowHeight}
                      density={density}
                      active={item.id === activeId}
                      selected={selectedIds.has(item.id)}
                      multi={selection.length > 1}
                      first={rows[virtualRow.index - 1]?.type !== "item"}
                      last={rows[virtualRow.index + 1]?.type !== "item"}
                      timestamp={item[time]}
                      search={search}
                      blurSecrets={blurSecrets}
                      onSelect={onSelect}
                      onActivate={onActivate}
                      onContextMenu={onContextMenu}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {loadingMore && (
        <div className="flex items-center justify-center gap-2 py-3 text-[11.5px] text-text-faint">
          <span className="size-1 animate-pulse rounded-full bg-current" />
          Loading more…
        </div>
      )}
    </div>
  );
}

function DateHeader({ label }: { label: string }) {
  return (
    <div
      className="nx-date"
      style={{ height: HEADER_HEIGHT }}
    >
      {label}
    </div>
  );
}

const ItemRow = memo(function ItemRow({
  item,
  view,
  position,
  total,
  height,
  density,
  active,
  selected,
  multi,
  first,
  last,
  timestamp,
  search,
  blurSecrets,
  onSelect,
  onActivate,
  onContextMenu,
}: {
  item: Item;
  view: HistoryView;
  position: number;
  total: number;
  height: number;
  density: Density;
  active: boolean;
  selected: boolean;
  multi: boolean;
  first: boolean;
  last: boolean;
  timestamp: number;
  search: string;
  blurSecrets: boolean;
  onSelect: (id: number, mode: "replace" | "toggle" | "range") => void;
  onActivate: (id: number) => void;
  onContextMenu?: (id: number, event: React.MouseEvent) => void;
}) {
  const masked = item.encrypted || (item.sensitive && (blurSecrets || view !== "list"));
  const parts = useMemo(
    () => masked ? [{ text: "Protected entry", hit: false }] : highlightParts(item.preview, search),
    [item.preview, search, masked],
  );
  const showSubtitle = density !== "compact";
  const title = parts.map((part, i) =>
    part.hit ? <mark key={i} className="nexus-hit">{part.text}</mark> : <span key={i}>{part.text}</span>,
  );

  return (
    <div
      role="option"
      id={`entry-${item.id}`}
      data-first={first}
      data-last={last}
      data-active={active}
      aria-selected={selected}
      aria-posinset={position}
      aria-setsize={total}
      tabIndex={-1}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        // Modifier-aware selection, matching every file manager.
        const mode = e.ctrlKey || e.metaKey ? "toggle" : e.shiftKey ? "range" : "replace";
        onSelect(item.id, mode);
      }}
      onClick={(e) => { if (e.detail === 0) onSelect(item.id, "replace"); }}
      onDoubleClick={() => onActivate(item.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!selected) onSelect(item.id, "replace");
        onContextMenu?.(item.id, e);
      }}
      className={view === "list" ? "nx-history-row" : "nx-tile"}
      style={view === "list" ? { height: height - 3, marginBottom: 3 } : undefined}
    >
      {view !== "list" ? (
        <HistoryTile
          item={item}
          large={view === "gallery"}
          checked={multi && selected}
          timestamp={timestamp}
          title={title}
        />
      ) : (
        <>
          {multi && selected
            ? <span className="nx-checked"><Check className="size-5" /></span>
            : <ItemIcon item={item} size={density === "compact" ? 30 : density === "spacious" ? 46 : 39} />}

          <div className="min-w-0 flex-1">
            <div
              dir="auto"
              className={clsx(
                "nx-row-title truncate text-text",
                item.kind === "code" || item.kind === "json" ? "font-mono text-[12px]" : "",
                masked && "text-text-muted",
              )}
            >
              {title}
            </div>

            {showSubtitle && (
              <div className="nx-row-meta flex items-center gap-1.5 truncate">
                <span className="truncate">{itemSubtitle(item)}</span>
                {item.tags.slice(0, 2).map((tag) => (
                  <Badge key={tag.id} color={tag.color}>
                    <span className="truncate" title={tag.name}>{tag.name}</span>
                  </Badge>
                ))}
                {item.tags.length > 2 && <span>+{item.tags.length - 2}</span>}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 pr-0.5">
            {item.pinned && <Pin className="size-3 text-[var(--accent)]" fill="currentColor" />}
            {item.favorite && (
              <Star className="size-3 text-[var(--warning)]" fill="currentColor" />
            )}
            {item.use_count > 0 && density === "spacious" && (
              <span className="text-[10.5px] tabular-nums text-text-faint">
                ×{item.use_count}
              </span>
            )}
            <span className="nx-row-time text-text-faint">
              {relativeTime(timestamp)}
            </span>
          </div>
        </>
      )}
    </div>
  );
});
