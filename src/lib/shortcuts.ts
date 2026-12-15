/** Only the history search box lends its arrow and Enter keys to the list. */
export function historyShortcut(
  event: KeyboardEvent,
  overlayOpen: boolean,
  cardView = false,
) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || overlayOpen) return;
  if (event.altKey || event.shiftKey) return;

  const target = event.target instanceof Element ? event.target : null;
  const search = target?.id === "nexus-search";
  if (!search && target?.closest("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]")) {
    return;
  }
  if (event.ctrlKey || event.metaKey) {
    switch (event.key.toLowerCase()) {
      case "k": return "commands";
      case ",": return "settings";
      case "f": return "search";
      default: return;
    }
  }

  // Never steal a focused control's native action or a menu's arrow keys.
  if (target?.closest("button,a[href],summary,[role=button],[role=switch],[role=radio]")) return;
  // Leave the search field's cursor keys intact, including bidi text.
  if (cardView && !search) {
    if (event.key === "ArrowLeft") return "previous";
    if (event.key === "ArrowRight") return "next";
  }
  switch (event.key) {
    case "ArrowDown": return "next";
    case "ArrowUp": return "previous";
    case "Enter": return event.repeat ? undefined : "activate";
    case "Escape": return "escape";
  }
  if (search || event.repeat) return;
  switch (event.key.toLowerCase()) {
    case "j": return "next";
    case "k": return "previous";
    case "/": return "search";
    case "p": return "pin";
    case "delete":
    case "backspace": return "delete";
    default: return;
  }
}
