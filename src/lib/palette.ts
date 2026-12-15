/** Palette seeds are persisted in the existing Settings.accent field. Palette
 * IDs are internal: never insert an unchecked setting into a style or selector. */
export const PALETTES = [
  { id: "mint", name: "Mint", seed: "#10b981" },
  { id: "iris", name: "Iris", seed: "#6366f1" },
  { id: "steel", name: "Steel", seed: "#3b82f6" },
  { id: "rose", name: "Rose", seed: "#f43f5e" },
  { id: "copper", name: "Copper", seed: "#f59e0b" },
  { id: "graphite", name: "Graphite", seed: "#94a3b8" },
] as const;

type PaletteId = (typeof PALETTES)[number]["id"];

const bySeed = new Map<string, PaletteId>(PALETTES.map(({ seed, id }) => [seed, id]));
// Older releases offered violet, cyan and pink in addition to the main colours.
// Resolve those accents without rewriting a user's persisted settings on load.
bySeed.set("#8b5cf6", "iris");
bySeed.set("#06b6d4", "steel");
bySeed.set("#ec4899", "rose");

export function paletteId(seed?: string | null): PaletteId {
  return bySeed.get(seed?.trim().toLowerCase() ?? "") ?? "mint";
}

export function applyPalette(seed?: string | null) {
  document.documentElement.dataset.palette = paletteId(seed);
}
