/** History presentation is a preference of this window, not a data filter.
 * Never send it to search, capture or the quick picker. */
export type HistoryView = "list" | "gallery" | "grid";

const key = "nexus.historyView";

export function readHistoryView(): HistoryView {
  try {
    const stored = localStorage.getItem(key);
    if (stored === "gallery" || stored === "grid") return stored;
  } catch {
    // A restricted webview can still change view for the current session.
  }
  return "list";
}

export function saveHistoryView(view: HistoryView) {
  try { localStorage.setItem(key, view); } catch { /* The current view is still usable. */ }
}

/** Breakpoints use the middle pane, not the whole screen. At the native
 * minimum size the compact grid still has three columns; higher zoom can
 * reduce this to keep titles readable and tap targets usable. */
export function historyColumns(view: HistoryView, width: number) {
  if (view === "list") return 1;
  if (view === "grid") return width >= 350 ? 3 : width >= 234 ? 2 : 1;
  if (width >= 950) return 4;
  if (width >= 715) return 3;
  return width >= 424 ? 2 : 1;
}

/** Do not wrap Up/Down within the first or last row. Clamp to the last
 * available cell only when moving onto a short final row. */
export function historyStep(index: number, count: number, columns: number, direction: 1 | -1) {
  if (index < 0 || columns === 1) return direction;
  const row = Math.floor(index / columns) + direction;
  if (row < 0 || row * columns >= count) return 0;
  return Math.min(index + direction * columns, count - 1) - index;
}
