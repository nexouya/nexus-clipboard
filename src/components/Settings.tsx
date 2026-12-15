/**
 * Settings.
 *
 * A single scrolling surface split into sections. Every control writes straight
 * through to the backend — there is no Save button, because a settings screen
 * that can be "lost" by closing it is a bug generator.
 */

import clsx from "clsx";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  Ban,
  Check,
  Monitor,
  Moon,
  Sun,
  Database,
  Download,
  Eye,
  KeyRound,
  Keyboard,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  IconButton,
  Input,
  Segmented,
  Switch,
} from "@/components/ui";
import * as api from "@/lib/api";
import { paletteId, PALETTES } from "@/lib/palette";
import { bytes, prettyAccelerator } from "@/lib/format";
import type { Diagnostics, Settings as SettingsType } from "@/lib/types";
import { errorMessage } from "@/lib/types";
import { useApp } from "@/store/app";

const PAGES = [
  { label: "Appearance", icon: Palette },
  { label: "Capture", icon: Zap },
  { label: "Privacy & security", icon: Shield },
  { label: "Shortcuts", icon: Keyboard },
  { label: "History & storage", icon: Database },
  { label: "Intelligence", icon: Sparkles },
  { label: "System", icon: Monitor },
] as const;

type PageLabel = (typeof PAGES)[number]["label"];

export function SettingsPanel({ onClose, clearRequest = 0 }: {
  onClose: () => void;
  clearRequest?: number;
}) {
  const settings = useApp((s) => s.settings);
  const applySettings = useApp((s) => s.applySettings);
  const vault = useApp((s) => s.vault);
  const setVault = useApp((s) => s.setVault);
  const toast = useApp((s) => s.toast);
  const refresh = useApp((s) => s.refresh);
  const version = useApp((s) => s.version);

  const scroller = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const requestedPage = useRef<number | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [newApp, setNewApp] = useState("");
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [vaultAction, setVaultAction] = useState<"unlock" | "change" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restorePath, setRestorePath] = useState<string | null>(null);
  const [restoreQueued, setRestoreQueued] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  useEffect(() => {
    api.listIgnoredApps().then(setIgnored).catch(() => {});
    api.diagnostics().then(setDiag).catch(() => {});
  }, []);

  useEffect(() => {
    if (clearRequest) setConfirmClear(true);
  }, [clearRequest]);

  if (!settings) return <Button onClick={onClose}>Back to history</Button>;

  const patch = (changes: Partial<SettingsType>) => applySettings(changes);

  const withBusy = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="nx-settings">
      <aside className="nx-settings-rail">
        <header>
          <IconButton
            aria-label="Close settings"
            onClick={onClose}
            icon={<ArrowLeft />}
          />
          <h1>Settings</h1>
        </header>
        <nav aria-label="Settings sections" className="scroll-area">
          {PAGES.map(({ label, icon: Glyph }, index) => (
            <button
              key={label}
              type="button"
              aria-current={index === page ? "location" : undefined}
              onClick={() => {
                const container = scroller.current;
                const target = container?.querySelectorAll("section")[index];
                if (!container || !target) return;
                const top = target.getBoundingClientRect().top - container.getBoundingClientRect().top;
                requestedPage.current = index;
                setPage(index);
                container.scrollTo({ top: container.scrollTop + top - 16 });
              }}
            >
              <Glyph aria-hidden /> {label}
            </button>
          ))}
        </nav>
        <p>Nexus Clipboard <span>{version}</span></p>
      </aside>
      <div
        ref={scroller}
        className="nx-settings-scroll scroll-area"
        onScroll={(event) => {
          const container = event.currentTarget;
          const sections = Array.from(container.querySelectorAll("section"));
          const bottom = container.scrollTop + container.clientHeight >= container.scrollHeight - 2;
          const top = container.getBoundingClientRect().top + 32;
          const seen = sections.filter((section) => section.getBoundingClientRect().top <= top);
          // Two short sections can share the bottom scroll position. Keep
          // the clicked destination highlighted when it is fully in view.
          const requested = requestedPage.current;
          const target = requested != null ? sections[requested] : undefined;
          if (bottom && requested != null && target && target.getBoundingClientRect().top >= top - 20) {
            setPage(requested);
          } else {
            setPage(bottom ? sections.length - 1 : Math.max(0, seen.length - 1));
          }
          if (bottom) requestedPage.current = null;
        }}
      >
        <div className="nx-settings-content">
        {/* --- Appearance ------------------------------------------------ */}
        <Section icon={<Palette />} title="Appearance">
          <Row label="Theme">
            <Segmented
              label="Theme"
              value={settings.theme}
              onChange={(theme) => patch({ theme })}
              options={[
                { value: "system", label: <><Monitor />System</> },
                { value: "light", label: <><Sun />Light</> },
                { value: "dark", label: <><Moon />Dark</> },
              ]}
            />
          </Row>

          <div className="nx-palettes" role="group" aria-label="Material palettes">
            {PALETTES.map(({ id, name, seed }) => {
              const active = paletteId(settings.accent) === id;
              return (
                <button
                  type="button"
                  key={id}
                  aria-label={name}
                  aria-pressed={active}
                  onClick={() => patch({ accent: seed })}
                  className="palette-sample"
                  data-palette={id}
                >
                  <span className="nx-swatches" aria-hidden>
                    <span /><span /><span />
                  </span>
                  <span className="nx-palette-label">
                    {name}
                    {active && <Check className="size-4" strokeWidth={2.5} />}
                  </span>
                </button>
              );
            })}
          </div>

          <Row label="List density">
            <Segmented
              label="List density"
              value={settings.density}
              onChange={(density) => patch({ density })}
              options={[
                { value: "compact", label: "Compact" },
                { value: "comfortable", label: "Cosy" },
                { value: "spacious", label: "Roomy" },
              ]}
            />
          </Row>
        </Section>

        {/* --- Capture --------------------------------------------------- */}
        <Section icon={<Zap />} title="Capture">
          <Toggle
            label="Monitor the clipboard"
            hint="Turn this off to stop recording new entries."
            checked={settings.capture_enabled}
            onChange={(capture_enabled) => patch({ capture_enabled })}
          />
          <Toggle
            label="Capture images"
            hint="Screenshots and copied pictures."
            checked={settings.capture_images}
            onChange={(capture_images) => patch({ capture_images })}
          />
          <Toggle
            label="Capture files"
            hint="Paths copied from Explorer."
            checked={settings.capture_files}
            onChange={(capture_files) => patch({ capture_files })}
          />
          <Row
            label="Maximum entry size"
            hint="Anything larger is skipped so a huge copy never stalls capture."
          >
            <Segmented
              label="Maximum entry size"
              value={String(settings.max_capture_bytes)}
              onChange={(value) => patch({ max_capture_bytes: Number(value) })}
              options={[
                { value: String(4 * 1024 * 1024), label: "4 MB" },
                { value: String(32 * 1024 * 1024), label: "32 MB" },
                { value: String(128 * 1024 * 1024), label: "128 MB" },
              ]}
            />
          </Row>
        </Section>

        {/* --- Privacy --------------------------------------------------- */}
        <Section icon={<Shield />} title="Privacy & security">
          <Toggle
            label="Encrypt detected credentials"
            hint="Protect new credentials with the vault. If the vault is locked, only a masked record can be saved."
            checked={settings.encrypt_secrets}
            onChange={(encrypt_secrets) => patch({ encrypt_secrets })}
          />
          <Toggle
            label="Blur sensitive previews"
            hint="Hide sensitive text in history. Use Reveal in the preview to read a protected entry when available."
            checked={settings.blur_secrets}
            onChange={(blur_secrets) => patch({ blur_secrets })}
          />

          <Row
            label="Vault"
            hint={
              vault?.requires_passphrase
                ? vault.unlocked
                  ? "Unlocked for this session."
                  : "Locked — encrypted entries cannot be read."
                : "Protected by a machine-local key. Add a passphrase for stronger protection."
            }
          >
            <div className="flex items-center gap-1.5">
              {vault?.configured && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === "vault"}
                  onClick={() => {
                    if (!vault.unlocked && vault.requires_passphrase) {
                      setVaultAction("unlock");
                      return;
                    }
                    void withBusy("vault", async () => {
                      if (vault.unlocked) await api.vaultLock();
                      else await api.vaultUnlock();
                      setVault(await api.vaultStatus());
                    });
                  }}
                >
                  {vault.unlocked ? "Lock" : "Unlock"}
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                icon={<KeyRound className="size-3.5" />}
                onClick={() => setVaultAction("change")}
              >
                {vault?.requires_passphrase ? "Change passphrase" : "Set passphrase"}
              </Button>
            </div>
          </Row>

          <Row
            label="Ignored applications"
            hint="Nexus never records anything copied from these. Password managers are added by default."
          >
            <div />
          </Row>

          <div className="-mt-1 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {ignored.map((app) => (
                <span
                  key={app}
                  className={clsx(
                    "group inline-flex items-center gap-1 rounded-full border border-border",
                    "bg-surface-2 py-0.5 pl-2 pr-1 text-[11.5px] text-text-muted",
                  )}
                >
                  {app}
                  <button
                    aria-label={`Stop ignoring ${app}`}
                    onClick={() =>
                      api.removeIgnoredApp(app).then(setIgnored).catch(() => {})
                    }
                    className="rounded-full p-0.5 text-text-faint transition-colors hover:bg-surface-3 hover:text-text"
                  >
                    <X className="size-2.5" />
                  </button>
                </span>
              ))}
              {ignored.length === 0 && (
                <span className="text-[12px] text-text-faint">None yet.</span>
              )}
            </div>

            <div className="flex gap-1.5">
              <Input
                icon={<Ban className="size-3.5" />}
                placeholder="Application.exe"
                value={newApp}
                onChange={(e) => setNewApp(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newApp.trim()) {
                    api
                      .addIgnoredApp(newApp.trim())
                      .then((list) => {
                        setIgnored(list);
                        setNewApp("");
                      })
                      .catch((err) => toast(errorMessage(err), "error"));
                  }
                }}
                className="flex-1"
              />
              <Button
                icon={<Plus className="size-3.5" />}
                disabled={!newApp.trim()}
                onClick={() =>
                  api
                    .addIgnoredApp(newApp.trim())
                    .then((list) => {
                      setIgnored(list);
                      setNewApp("");
                    })
                    .catch((err) => toast(errorMessage(err), "error"))
                }
              >
                Add
              </Button>
            </div>
          </div>
        </Section>

        {/* --- Shortcuts ------------------------------------------------- */}
        <Section icon={<Keyboard />} title="Shortcuts">
          <HotkeyRow
            label="Open the quick picker"
            value={settings.hotkey_launcher}
            onChange={(hotkey_launcher) => patch({ hotkey_launcher })}
          />
          <HotkeyRow
            label="Open the command palette"
            value={settings.hotkey_palette}
            onChange={(hotkey_palette) => patch({ hotkey_palette })}
          />
          <HotkeyRow
            label="Paste the previous entry"
            value={settings.hotkey_quick_paste}
            onChange={(hotkey_quick_paste) => patch({ hotkey_quick_paste })}
          />
          <Toggle
            label="Paste immediately when picking an entry"
            hint="Otherwise the entry is only copied and you paste yourself."
            checked={settings.paste_on_select}
            onChange={(paste_on_select) => patch({ paste_on_select })}
          />
          <Toggle
            label="Show the picker at the cursor"
            hint="Off centres it on the active monitor."
            checked={settings.launcher_follows_cursor}
            onChange={(launcher_follows_cursor) => patch({ launcher_follows_cursor })}
          />
        </Section>

        {/* --- History --------------------------------------------------- */}
        <Section icon={<Database />} title="History & storage">
          <Row label="Keep entries for">
            <Segmented
              label="Keep entries for"
              value={settings.retention === "forever" ? "forever" : String(settings.retention.days)}
              onChange={(value) =>
                patch({ retention: value === "forever" ? "forever" : { days: Number(value) } })
              }
              options={[
                { value: "7", label: "7 days" },
                { value: "30", label: "30 days" },
                { value: "365", label: "1 year" },
                { value: "forever", label: "Forever" },
              ]}
            />
          </Row>
          <Row label="Keep trash for" hint="Deleted entries are recoverable until then.">
            <Segmented
              label="Keep trash for"
              value={String(settings.trash_days)}
              onChange={(value) => patch({ trash_days: Number(value) })}
              options={[
                { value: "7", label: "7 days" },
                { value: "30", label: "30 days" },
                { value: "90", label: "90 days" },
              ]}
            />
          </Row>

          {diag && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              <Stat label="Database" value={bytes(diag.db_bytes)} />
              <Stat label="Attachments" value={bytes(diag.blob_bytes)} />
              <Stat label="Schema" value={`v${diag.schema_version}`} />
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 pt-1">
            <Button
              size="sm"
              icon={<RefreshCw className="size-3.5" />}
              loading={busy === "compact"}
              onClick={() =>
                withBusy("compact", async () => {
                  const size = await api.compactDatabase();
                  setDiag(await api.diagnostics());
                  toast(`Compacted to ${bytes(size)}`, "success");
                })
              }
            >
              Compact
            </Button>

            <Button
              size="sm"
              icon={<Upload className="size-3.5" />}
              loading={busy === "export"}
              onClick={() =>
                withBusy("export", async () => {
                  const path = await saveDialog({
                    defaultPath: "nexus-history.json",
                    filters: [{ name: "JSON", extensions: ["json"] }],
                  });
                  if (!path) return;
                  const n = await api.exportHistory(path, {
                    include_secrets: false,
                    include_blobs: false,
                    only_starred: false,
                  });
                  toast(`Exported ${n} entries`, "success");
                })
              }
            >
              Export
            </Button>

            <Button
              size="sm"
              icon={<Download className="size-3.5" />}
              loading={busy === "import"}
              onClick={() =>
                withBusy("import", async () => {
                  const path = await openDialog({
                    multiple: false,
                    filters: [{ name: "JSON", extensions: ["json"] }],
                  });
                  if (typeof path !== "string") return;
                  const report = await api.importHistory(path);
                  await refresh();
                  toast(
                    `Imported ${report.imported}, skipped ${report.duplicates} duplicates`,
                    "success",
                  );
                })
              }
            >
              Import
            </Button>

            <Button
              size="sm"
              icon={<Database className="size-3.5" />}
              loading={busy === "backup"}
              onClick={() =>
                withBusy("backup", async () => {
                  const path = await saveDialog({
                    defaultPath: "nexus-backup.nxbak",
                    filters: [{ name: "Nexus backup", extensions: ["nxbak"] }],
                  });
                  if (!path) return;
                  const size = await api.createBackup(path);
                  toast(`Backup written (${bytes(size)})`, "success");
                })
              }
            >
              Backup
            </Button>

            <Button
              size="sm"
              icon={<Download className="size-3.5" />}
              disabled={busy !== null || restoreQueued}
              loading={busy === "restore"}
              onClick={() =>
                withBusy("pick-backup", async () => {
                  const path = await openDialog({
                    multiple: false,
                    filters: [{ name: "Nexus backup", extensions: ["nxbak"] }],
                  });
                  if (typeof path === "string") setRestorePath(path);
                })
              }
            >
              Restore backup
            </Button>

            <div className="flex-1" />

            <Button
              size="sm"
              variant="danger"
              icon={<Trash2 className="size-3.5" />}
              onClick={() => setConfirmClear(true)}
            >
              Clear history
            </Button>
          </div>
        </Section>

        {restoreQueued && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border bg-surface-2 p-3 text-sm text-text">
            <span>Restore is ready. Quit and reopen Nexus to apply it.</span>
            <Button size="sm" onClick={() => void withBusy("quit", api.quitApp)}>
              Quit Nexus
            </Button>
          </div>
        )}

        {/* --- Intelligence ---------------------------------------------- */}
        <Section icon={<Sparkles />} title="Intelligence">
          <Row
            label="Provider"
            hint="Optional. A provider can process a clip when you confirm an AI action."
          >
            <Segmented
              label="Provider"
              value={settings.ai.provider}
              onChange={(provider) => {
                setApiKey("");
                const defaultModel =
                  provider === "anthropic"
                    ? "claude-sonnet-5"
                    : provider === "openai"
                      ? "gpt-4o-mini"
                      : settings.ai.model || "gpt-4o-mini";
                const defaultBaseUrl =
                  provider === "openai"
                    ? "https://api.openai.com/v1"
                    : provider === "anthropic"
                      ? "https://api.anthropic.com/v1"
                      : settings.ai.base_url ?? "";
                patch({
                  ai: {
                    ...settings.ai,
                    provider,
                    model: defaultModel,
                    base_url: defaultBaseUrl,
                  },
                });
              }}
              options={[
                { value: "disabled", label: "Off" },
                { value: "anthropic", label: "Claude" },
                { value: "openai", label: "OpenAI" },
                { value: "custom", label: "Custom / Local" },
              ]}
            />
          </Row>

          {settings.ai.provider !== "disabled" && (
            <>
              {(settings.ai.provider === "custom" || settings.ai.provider === "openai") && (
                <Row
                  label="Base URL"
                  hint={
                    settings.ai.provider === "custom"
                      ? "e.g. http://localhost:11434/v1 (Ollama), https://api.deepseek.com/v1, or OpenRouter"
                      : "OpenAI-compatible endpoint"
                  }
                >
                  <Input
                    placeholder="https://api.openai.com/v1"
                    value={settings.ai.base_url ?? ""}
                    onChange={(e) => {
                      setApiKey("");
                      patch({ ai: { ...settings.ai, base_url: e.target.value } });
                    }}
                    className="w-[280px]"
                  />
                </Row>
              )}

              <Row
                label="Model name / ID"
                hint={
                  settings.ai.provider === "anthropic"
                    ? "e.g. claude-sonnet-5, claude-3-5-haiku-20241022"
                    : settings.ai.provider === "openai"
                      ? "e.g. gpt-4o, gpt-4o-mini"
                      : "e.g. deepseek-chat, llama3:8b, mistral"
                }
              >
                <Input
                  value={settings.ai.model}
                  onChange={(e) => patch({ ai: { ...settings.ai, model: e.target.value } })}
                  className="w-[280px]"
                />
              </Row>

              <Row
                label="API key"
                hint={settings.ai.api_key_set
                  ? "A key is stored. It is never shown here."
                  : "No key stored. Local providers may work without one."}
              >
                <form className="flex flex-wrap items-center justify-end gap-2" onSubmit={(event) => {
                  event.preventDefault();
                  const value = apiKey.trim();
                  if (!value || savingKey) return;
                  setApiKey("");
                  setSavingKey(true);
                  void applySettings({ ai: { ...settings.ai, api_key: value } })
                    .finally(() => setSavingKey(false));
                }}>
                  <Input
                    aria-label="Provider API key"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={settings.ai.api_key_set ? "Replace stored key" : "Enter API key"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="w-[195px]"
                  />
                  <Button type="submit" size="sm" disabled={!apiKey.trim() || savingKey}>
                    Save key
                  </Button>
                  {settings.ai.api_key_set && (
                    <Button size="sm" variant="ghost" disabled={savingKey} onClick={() => {
                      setApiKey("");
                      setSavingKey(true);
                      void applySettings({ ai: { ...settings.ai, api_key: "" } })
                        .finally(() => setSavingKey(false));
                    }}>
                      Remove key
                    </Button>
                  )}
                </form>
              </Row>

              <p
                className={clsx(
                  "rounded-[var(--radius-md)] border border-border bg-surface-2/50 px-3 py-2",
                  "text-[11.5px] leading-relaxed text-text-muted",
                )}
              >
                <Eye className="mr-1 inline size-3 align-[-2px]" />
                Only the entry you explicitly act on is sent, and only when you trigger a
                summary, explanation or translation. Your history is never uploaded.
              </p>
            </>
          )}
        </Section>

        {/* --- System ---------------------------------------------------- */}
        <Section icon={<Monitor />} title="System">
          <Toggle
            label="Start with Windows"
            checked={settings.start_with_system}
            onChange={(start_with_system) => patch({ start_with_system })}
          />
          <Toggle
            label="Start hidden in the tray"
            hint="Applies when Windows launches Nexus at login."
            checked={settings.start_minimized}
            onChange={(start_minimized) => patch({ start_minimized })}
          />
          <Toggle
            label="Show the tray icon"
            hint="With this off, closing the window quits the app and stops capture."
            checked={settings.show_tray_icon}
            onChange={(show_tray_icon) => patch({ show_tray_icon })}
          />
          <Row label="Data folder">
            <Button size="sm" onClick={() => api.openDataDir()}>
              Open
            </Button>
          </Row>
        </Section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => void withBusy("clear", async () => {
          const n = await api.clearHistory(true);
          await refresh();
          toast(`Moved ${n} entries to the trash`, "success");
        })}
        destructive
        confirmLabel="Clear history"
        title="Clear the history?"
        description="Everything except pinned and favourited entries moves to the trash, where it stays recoverable until the retention period expires."
      />

      <ConfirmDialog
        open={restorePath !== null}
        onClose={() => setRestorePath(null)}
        onConfirm={() => {
          const path = restorePath;
          if (!path) return;
          void withBusy("restore", async () => {
            await api.restoreBackup(path);
            setRestoreQueued(true);
            toast("Restore is ready for the next launch", "success");
          });
        }}
        destructive
        confirmLabel="Prepare restore"
        title="Restore this backup?"
        description="On the next launch, this backup will replace the current history and settings. A separate backup of the current history will be kept locally."
      />

      {vaultAction && (
        <PassphraseDialog
          mode={vaultAction}
          onClose={() => setVaultAction(null)}
          hasPassphrase={vault?.requires_passphrase ?? false}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Section({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: PageLabel;
  children: ReactNode;
}) {
  return (
    <section className="nx-settings-section" aria-label={title}>
      <div className="nx-section-heading">
        <span>{icon}</span>
        <h2>{title}</h2>
      </div>
      <div className="nx-section-content">{children}</div>
    </section>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="nx-settings-row">
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[12.5px] font-medium text-text">{label}</p>
        {hint && <p className="mt-0.5 text-[11.5px] leading-relaxed text-text-muted">{hint}</p>}
      </div>
      <div className="nx-row-control">{children}</div>
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void | Promise<void>;
}) {
  return (
    <Row label={label} hint={hint}>
      <Switch checked={checked} onChange={(v) => void onChange(v)} label={label} />
    </Row>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="nx-stat">
      <p className="text-[10.5px] uppercase tracking-wide text-text-faint">{label}</p>
      <p className="mt-0.5 text-[13px] font-medium tabular-nums text-text">{value}</p>
    </div>
  );
}

/**
 * Records a key combination by listening for the next chord the user presses.
 * Accelerators are stored in Tauri's own format so the backend can register
 * them verbatim.
 */
function HotkeyRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;

    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setRecording(false);
        return;
      }
      // Ignore bare modifiers; wait for a real key.
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;

      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push("CommandOrControl");
      if (e.shiftKey) parts.push("Shift");
      if (e.altKey) parts.push("Alt");

      // A shortcut with no modifier would swallow ordinary typing globally.
      if (parts.length === 0) return;

      parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
      onChange(parts.join("+"));
      setRecording(false);
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, onChange]);

  return (
    <Row label={label}>
      <button
        aria-label={`Change ${label} shortcut`}
        aria-pressed={recording}
        onClick={() => setRecording((v) => !v)}
        className={clsx(
          "flex h-7.5 min-w-[130px] items-center justify-center gap-1 rounded-[var(--radius-md)]",
          "border px-2 text-[12px] transition-colors",
          recording
            ? "border-[var(--accent)] bg-[color-mix(in_oklch,var(--accent)_12%,transparent)] text-text animate-pulse-ring"
            : "border-border bg-surface-2 text-text-muted hover:border-border-strong",
        )}
      >
        {recording ? (
          "Press a combination…"
        ) : (
          <span className="flex items-center gap-1">
            {prettyAccelerator(value).map((key, i) => (
              <Badge key={`${key}-${i}`}>{key}</Badge>
            ))}
          </span>
        )}
      </button>
    </Row>
  );
}

function PassphraseDialog({
  mode,
  onClose,
  hasPassphrase,
}: {
  mode: "unlock" | "change";
  onClose: () => void;
  hasPassphrase: boolean;
}) {
  // This component unmounts on cancel as well as success: no previous
  // passphrase is retained when the user reopens the dialog.
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState("");
  const toast = useApp((s) => s.toast);
  const setVault = useApp((s) => s.setVault);
  const unlock = mode === "unlock";
  const needsNew = !unlock && !remove;
  const mismatch = needsNew && next !== confirm;
  const invalid = (hasPassphrase && !current) || (needsNew && (!next || mismatch));
  const close = () => {
    if (!busy) onClose();
  };

  const submit = async () => {
    if (invalid || busy) return;
    setBusy(true);
    setError("");
    try {
      if (unlock) await api.vaultUnlock(current);
      else await api.vaultSetPassphrase(remove ? null : next, hasPassphrase ? current : null);
      setVault(await api.vaultStatus());
      toast(unlock ? "Vault unlocked" : remove ? "Passphrase removed" : "Passphrase updated", "success");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      title={unlock ? "Unlock vault" : hasPassphrase ? "Change vault passphrase" : "Set a vault passphrase"}
      description={unlock
        ? "Enter your current passphrase to unlock encrypted entries for this session."
        : "Encrypted entries will be re-encrypted under the new key."}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button variant={remove ? "danger" : "primary"} onClick={submit} loading={busy} disabled={!!invalid}>
            {unlock ? "Unlock" : remove ? "Remove passphrase" : "Save"}
          </Button>
        </>
      }
    >
      <form
        className="space-y-2 py-3"
        onSubmit={(event) => { event.preventDefault(); void submit(); }}
      >
        {hasPassphrase && (
          <Input
            autoFocus
            type="password"
            autoComplete="current-password"
            aria-label="Current passphrase"
            placeholder="Current passphrase"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        )}
        {needsNew && (
          <>
            <Input
              autoFocus={!hasPassphrase}
              type="password"
              autoComplete="new-password"
              aria-label="New passphrase"
              placeholder="New passphrase"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <Input
              type="password"
              autoComplete="new-password"
              aria-label="Confirm new passphrase"
              placeholder="Confirm new passphrase"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </>
        )}
        {mismatch && confirm && (
          <p className="text-[11.5px] text-[var(--danger)]">The passphrases do not match.</p>
        )}
        {!unlock && hasPassphrase && (
          <label className="flex gap-2 text-[12px] text-text-muted">
            <input
              type="checkbox"
              checked={remove}
              onChange={(e) => setRemove(e.target.checked)}
            />
            Remove the passphrase and use only this machine’s key
          </label>
        )}
        {error && <p role="alert" className="text-[12px] text-[var(--danger)]">{error}</p>}
        <button type="submit" hidden disabled={!!invalid || busy} />
      </form>
    </Dialog>
  );
}
