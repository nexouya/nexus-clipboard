/**
 * Backend → UI events. Names mirror `src-tauri/src/ipc/events.rs`.
 */

import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export const EVENTS = {
  historyChanged: "history:changed",
  itemCaptured: "history:captured",
  captureState: "capture:state",
  vaultState: "vault:state",
  settingsChanged: "settings:changed",
  hotkey: "hotkey:fired",
  maintenanceDone: "maintenance:done",
  navigate: "navigate",
} as const;

/**
 * Subscribe to an event.
 *
 * `listen` resolves asynchronously, so an effect that unmounts before it
 * settles would otherwise leak a listener. The returned function handles both
 * orders correctly.
 */
export function on<T>(event: string, handler: (payload: T) => void): () => void {
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  const detach = (fn: UnlistenFn) => {
    // Tauri types this callback as void, but the implementation also awaits
    // IPC. A window being destroyed can no longer acknowledge unsubscribe.
    void Promise.resolve(fn()).catch(() => {});
  };

  listen<T>(event, (e) => {
    if (!cancelled) handler(e.payload);
  }).then((fn) => {
    if (cancelled) {
      detach(fn);
      return;
    }
    unlisten = fn;
  }).catch(() => {
    if (!cancelled) console.warn(`Could not subscribe to ${event}`);
  });

  return () => {
    if (cancelled) return;
    cancelled = true;
    if (unlisten) detach(unlisten);
  };
}
