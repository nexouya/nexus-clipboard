import { applyPalette } from "@/lib/palette";

document.documentElement.dataset.window =
  new URLSearchParams(window.location.search).get("view") === "launcher" ? "launcher" : "main";

// This entry runs before React. Use the last successful settings snapshot even
// in a new webview; the Rust settings remain the source of truth after boot.
try {
  const theme = localStorage.getItem("nexus.theme");
  const dark = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  applyPalette(localStorage.getItem("nexus.accent"));
} catch {
  // Some private webviews disable local storage. Keep the static defaults.
}
