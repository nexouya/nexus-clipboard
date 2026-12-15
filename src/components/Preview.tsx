/**
 * The detail pane.
 *
 * Renders an item the way it actually is — code with syntax highlighting, a
 * colour as a swatch, an image at full size, files as a browsable list — and
 * exposes the actions that make sense for that kind.
 */

import clsx from "clsx";
import {
  ArchiveRestore,
  Check,
  Clipboard,
  Clock3,
  HardDrive,
  AppWindow,
  Repeat2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Pencil,
  Pin,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { OrganizeButton } from "@/components/Organizer";
import { TransformMenu } from "@/components/TransformMenu";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Spinner,
  Tooltip,
} from "@/components/ui";
import * as api from "@/lib/api";
import { appName, bytes, fullTime, kindColor, kindLabel } from "@/lib/format";
import { highlight } from "@/lib/highlight";
import type { Item } from "@/lib/types";
import { errorMessage } from "@/lib/types";
import { useApp } from "@/store/app";

interface PreviewProps {
  itemId: number | null;
  onClose?: () => void;
  onChanged?: () => void;
}

export function Preview(props: PreviewProps) {
  const vault = useApp((s) => s.vault?.unlocked ?? false);
  const row = useApp((s) => s.items.find((entry) => entry.id === props.itemId));
  // Reset before paint, rather than after an effect. This also prevents a
  // late reveal, edit or AI response from landing on another selected item.
  const key = [props.itemId, vault, row?.sensitive, row?.encrypted].join(":");
  return <EntryPreview key={key} {...props} row={row} />;
}

function EntryPreview({ itemId, onClose, onChanged, row }: PreviewProps & { row?: Item }) {
  const [payload, setItem] = useState<Item | null>(null);
  const item = payload && row
    ? { ...payload, pinned: row.pinned, favorite: row.favorite, tags: row.tags, use_count: row.use_count }
    : payload;
  const [image, setImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(itemId != null);
  const [loadError, setLoadError] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [maskedOnly, setMaskedOnly] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [confirmSummary, setConfirmSummary] = useState(false);
  const revealRevision = useRef(0);
  const copyTimer = useRef(0);

  const toast = useApp((s) => s.toast);
  const vaultUnlocked = useApp((s) => s.vault?.unlocked ?? false);
  const inTrash = useApp((s) => s.query.filter === "trash");
  const provider = useApp((s) => s.settings?.ai.provider ?? "disabled");

  useEffect(() => {
    if (itemId == null) return;
    let cancelled = false;
    void api.getItem(itemId, false)
      .then(async (loaded) => {
        if (cancelled) return;
        if (loaded.sensitive || loaded.encrypted) {
          setItem({ ...loaded, body: undefined });
          return;
        }
        setItem(loaded);
        setDraft(loaded.body ?? "");
        if (loaded.kind === "image") {
          const uri = await api.getImage(loaded.id);
          if (!cancelled) setImage(uri);
        }
      })
      .catch((e) => {
        if (!cancelled) setLoadError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(copyTimer.current);
    };
  }, [itemId]);

  const hideSecret = useCallback(() => {
    ++revealRevision.current;
    setRevealed(false);
    setItem((old) => old && (old.sensitive || old.encrypted) ? { ...old, body: undefined } : old);
  }, []);

  useEffect(() => {
    if (!item?.sensitive && !item?.encrypted) return;
    const visibility = () => { if (document.hidden) hideSecret(); };
    window.addEventListener("blur", hideSecret);
    document.addEventListener("visibilitychange", visibility);
    const timer = revealed ? window.setTimeout(hideSecret, 30_000) : 0;
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("blur", hideSecret);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [item?.sensitive, item?.encrypted, revealed, hideSecret]);

  const reveal = async () => {
    if (!item || (item.encrypted && !vaultUnlocked)) return;
    const revision = ++revealRevision.current;
    try {
      const full = await api.getItem(item.id, true);
      if (revision !== revealRevision.current) return;
      if (full.body == null) {
        setMaskedOnly(true);
        return;
      }
      setItem(full);
      setRevealed(true);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const copy = async () => {
    if (!item) return;
    try {
      if (editing) await api.copyText(draft);
      else await api.useItem(item.id, "copy_only");
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const mutate = async (action: () => Promise<unknown>, message?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      onChanged?.();
      if (message) toast(message, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const togglePin = () => item && mutate(() => api.setPinned(item.id, !item.pinned));
  const toggleFavorite = () => item && mutate(() => api.setFavorite(item.id, !item.favorite));
  const remove = () => item && mutate(async () => {
    await api.deleteItems([item.id]);
    onClose?.();
  }, "Moved to trash");
  const restore = () => item && mutate(() => api.restoreItems([item.id]), "Entry restored");
  const purge = () => item && mutate(() => api.purgeItems([item.id]), "Permanently deleted");

  const saveEdit = () => item && mutate(async () => {
    const updated = await api.updateItem(item.id, draft);
    const protectedEntry = updated.sensitive || updated.encrypted;
    setItem(protectedEntry ? { ...updated, body: undefined } : updated);
    setDraft(protectedEntry ? "" : updated.body ?? "");
    setEditing(false);
    setRevealed(false);
  }, "Saved");

  const summarize = async () => {
    if (!item || item.sensitive || item.encrypted || provider === "disabled" || busy) return;
    setBusy(true);
    try {
      const summary = await api.summarizeItem(item.id);
      setItem({ ...item, meta: { ...item.meta, summary } });
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  if (itemId == null) {
    return (
      <EmptyState
        icon={<Clipboard />}
        title="Nothing selected"
        description="Pick an entry from the list to see it here."
      />
    );
  }

  if (loading && !item) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-5 text-text-faint" />
      </div>
    );
  }

  if (loadError) return <EmptyState icon={<Clipboard />} title="Preview unavailable" description={loadError} />;
  if (!item) return null;

  const protectedEntry = item.sensitive || item.encrypted;
  const hidden = protectedEntry && !revealed;
  const canEdit = !inTrash && !protectedEntry && item.kind !== "image" && item.kind !== "files";

  return (
    <div className="nx-preview">
      {/* Header ---------------------------------------------------------- */}
      <div className="nx-preview-heading">
        <h2>{editing ? "Edit entry" : "Preview"}</h2>
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip label={item.pinned ? "Unpin" : "Pin"}>
            <IconButton
              aria-label="Pin"
              aria-pressed={item.pinned}
              variant="ghost"
              onClick={togglePin}
              icon={
                <Pin
                  className={clsx("size-3.5", item.pinned && "text-[var(--accent)]")}
                  fill={item.pinned ? "currentColor" : "none"}
                />
              }
            />
          </Tooltip>
          <Tooltip label={item.favorite ? "Remove from favourites" : "Add to favourites"}>
            <IconButton
              aria-label="Favourite"
              aria-pressed={item.favorite}
              variant="ghost"
              onClick={toggleFavorite}
              icon={
                <Star
                  className={clsx("size-3.5", item.favorite && "text-[var(--warning)]")}
                  fill={item.favorite ? "currentColor" : "none"}
                />
              }
            />
          </Tooltip>
          {onClose && (
            <IconButton
              aria-label="Close preview"
              variant="ghost"
              onClick={onClose}
              icon={<X className="size-3.5" />}
            />
          )}
        </div>
      </div>

      <div className="nx-preview-kinds scroll-area">
        <Badge color={kindColor(item.kind)}>
          {item.kind === "code" && item.meta.language ? item.meta.language : kindLabel(item.kind)}
        </Badge>
        {protectedEntry && <Badge color="var(--danger)">{item.encrypted ? "Encrypted" : "Sensitive"}</Badge>}
        {item.tags.map((tag) => (
          <Badge key={tag.id} color={tag.color}>{tag.name}</Badge>
        ))}
      </div>

      {/* AI summary ------------------------------------------------------ */}
      {!protectedEntry && item.meta.summary && (
        <div className="nx-summary scroll-area">
          <Sparkles className="mt-px size-3.5 shrink-0 text-[var(--accent)]" />
          <p className="text-[12px] leading-relaxed text-text-muted selectable">
            {item.meta.summary}
          </p>
        </div>
      )}

      {/* Body ------------------------------------------------------------ */}
      <div className={clsx("nx-preview-body scroll-area", editing && "editing")}>
        {hidden ? (
          <LockedBody
            unlocked={!item.encrypted || vaultUnlocked}
            encrypted={item.encrypted}
            maskedOnly={maskedOnly}
            onReveal={reveal}
          />
        ) : editing ? (
          <textarea
            aria-label="Entry contents"
            dir="auto"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            autoFocus
            className={clsx(
              "h-full w-full resize-none bg-transparent p-4 outline-none selectable",
              "font-mono text-[12.5px] leading-relaxed text-text",
            )}
          />
        ) : (
          <ItemBody item={item} image={image} />
        )}
      </div>

      {!editing && (
        <dl className="nx-properties">
          <div>
            <dt><Clock3 /> Captured</dt>
            <dd title={fullTime(item.created_at)}>{fullTime(item.created_at)}</dd>
          </div>
          {item.updated_at !== item.created_at && (
            <div>
              <dt><Clock3 /> Updated</dt>
              <dd title={fullTime(item.updated_at)}>{fullTime(item.updated_at)}</dd>
            </div>
          )}
          {item.source_app && (
            <div>
              <dt><AppWindow /> Source</dt>
              <dd title={item.source_title || item.source_app}>{appName(item.source_app)}</dd>
            </div>
          )}
          <div><dt><HardDrive /> Size</dt><dd>{bytes(item.bytes)}</dd></div>
          <div><dt><Repeat2 /> Used</dt><dd>{item.use_count} {item.use_count === 1 ? "time" : "times"}</dd></div>
        </dl>
      )}

      {/* Footer ---------------------------------------------------------- */}
      <div className="nx-actions">
        {inTrash ? (
          <>
            <Button variant="primary" size="sm" onClick={restore} loading={busy} icon={<ArchiveRestore className="size-3.5" />}>
              Restore
            </Button>
            <Button variant="danger" size="sm" onClick={() => setConfirmPurge(true)} disabled={busy}>
              Delete forever
            </Button>
          </>
        ) : editing ? (
          <>
            <Button variant="primary" size="sm" onClick={saveEdit} loading={busy} disabled={!draft.trim()}>
              Save
            </Button>
            <Button size="sm" onClick={copy} disabled={!draft}>{copied ? "Copied" : "Copy draft"}</Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(item.body ?? "");
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              size="sm"
              onClick={copy}
              disabled={maskedOnly || (item.encrypted && !vaultUnlocked)}
              icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            >
              {copied ? "Copied" : "Copy"}
            </Button>

            {revealed && (
              <Button variant="secondary" size="sm" onClick={hideSecret} icon={<EyeOff className="size-3.5" />}>
                Hide
              </Button>
            )}
            {!protectedEntry && item.kind === "link" && (
              <Button
                variant="secondary"
                size="sm"
                icon={<ExternalLink className="size-3.5" />}
                onClick={() =>
                  api.openUrl(item.body ?? item.preview).catch((e) => toast(errorMessage(e), "error"))
                }
              >
                Open
              </Button>
            )}

            {!protectedEntry && item.kind === "files" && item.meta.files?.[0] && (
              <Button
                variant="secondary"
                size="sm"
                icon={<FolderOpen className="size-3.5" />}
                onClick={() =>
                  api
                    .revealPath(item.meta.files![0]!)
                    .catch(() => toast("That file no longer exists", "error"))
                }
              >
                Reveal
              </Button>
            )}

            {canEdit && !hidden && (
              <Tooltip label="Edit contents">
                <IconButton
                  aria-label="Edit"
                  variant="ghost"
                  onClick={() => setEditing(true)}
                  icon={<Pencil className="size-3.5" />}
                />
              </Tooltip>
            )}

            {canEdit && item.body != null && (
              <TransformMenu
                text={item.body}
                onResult={(result) => {
                  setDraft(result);
                  setEditing(true);
                }}
                trigger={({ toggle, open }) => (
                  <Tooltip label="Transform">
                    <IconButton
                      aria-label="Transform"
                      aria-haspopup="menu"
                      aria-expanded={open}
                      variant="ghost"
                      onClick={toggle}
                      icon={<Wand2 className="size-3.5" />}
                    />
                  </Tooltip>
                )}
              />
            )}

            {canEdit && provider !== "disabled" && !item.meta.summary && !!item.body && (
              <Tooltip label="Summarise with AI">
                <IconButton
                  aria-label="Summarise"
                  variant="ghost"
                  onClick={() => setConfirmSummary(true)}
                  loading={busy}
                  icon={<Sparkles className="size-3.5" />}
                />
              </Tooltip>
            )}

            <div className="flex-1" />

            <OrganizeButton ids={[item.id]} />
            <Tooltip label="Move to trash">
              <IconButton
                aria-label="Delete"
                variant="ghost"
                onClick={remove}
                icon={<Trash2 className="size-3.5" />}
                className="hover:!text-[var(--danger)]"
              />
            </Tooltip>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirmPurge}
        onClose={() => setConfirmPurge(false)}
        onConfirm={purge}
        title="Delete this entry forever?"
        description="This permanently removes the selected entry from the trash."
        confirmLabel="Delete forever"
        destructive
      />
      <ConfirmDialog
        open={confirmSummary}
        onClose={() => setConfirmSummary(false)}
        onConfirm={summarize}
        title="Summarise this entry?"
        description={`Send the text of this entry to your configured ${provider} provider. No other entries will be sent.`}
        confirmLabel="Summarise"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function LockedBody({ unlocked, encrypted, maskedOnly, onReveal }: {
  unlocked: boolean;
  encrypted: boolean;
  maskedOnly: boolean;
  onReveal: () => void;
}) {
  return (
    <EmptyState
      icon={<EyeOff />}
      title={maskedOnly ? "Masked preview only" : encrypted ? "Encrypted entry" : "Sensitive entry"}
      description={maskedOnly
        ? "The original text was not saved. Copy it again after unlocking the vault."
        : unlocked
          ? "Only reveal this entry in private. It will hide when you switch windows or after 30 seconds."
          : "Unlock the vault in Settings to reveal encrypted entries."}
      action={unlocked && !maskedOnly ? (
        <Button variant="secondary" icon={<Eye className="size-3.5" />} onClick={onReveal}>
          Reveal
        </Button>
      ) : undefined}
    />
  );
}

function ItemBody({ item, image }: { item: Item; image: string | null }) {
  const toast = useApp((s) => s.toast);

  const highlighted = useMemo(() => {
    if (item.kind !== "code" && item.kind !== "json") return null;
    if (!item.body) return null;
    return highlight(item.body, item.kind === "json" ? "json" : item.meta.language);
  }, [item.body, item.kind, item.meta.language]);

  if (item.kind === "image") {
    return (
      <div className="flex h-full items-center justify-center p-4">
        {image ? (
          <img
            src={image}
            alt="Clipboard image"
            className="max-h-full max-w-full rounded-[var(--radius-md)] border border-border object-contain"
            style={{
              // A chequerboard reveals transparency instead of hiding it.
              backgroundImage:
                "repeating-conic-gradient(var(--surface-2) 0% 25%, var(--surface-3) 0% 50%)",
              backgroundSize: "16px 16px",
            }}
            draggable={false}
          />
        ) : (
          <Spinner className="size-5 text-text-faint" />
        )}
      </div>
    );
  }

  if (item.kind === "files") {
    const files = item.meta.files ?? [];
    return (
      <ul className="divide-y divide-border">
        {files.map((path) => (
          <li key={path} className="group flex items-center gap-2 px-4 py-2">
            <FolderOpen className="size-3.5 shrink-0 text-text-faint" />
            <span className="min-w-0 flex-1 truncate text-[12.5px] selectable" title={path}>
              {path}
            </span>
            <IconButton
              aria-label="Reveal in Explorer"
              size="xs"
              variant="ghost"
              className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() => api.revealPath(path).catch((e) => toast(errorMessage(e), "error"))}
              icon={<ExternalLink className="size-3" />}
            />
          </li>
        ))}
      </ul>
    );
  }

  if (item.kind === "color" && item.meta.color) {
    return (
      <div className="space-y-3 p-4">
        <div
          className="h-32 w-full rounded-[var(--radius-lg)] border border-border"
          style={{ backgroundColor: item.meta.color }}
        />
        <p className="text-center font-mono text-[15px] tracking-wide selectable">
          {item.body ?? item.meta.color}
        </p>
      </div>
    );
  }

  const body = item.body ?? item.preview;
  const isMono = item.kind === "code" || item.kind === "json";

  return (
    <div className="relative">
      <pre
        dir={isMono ? "ltr" : "auto"}
        className={clsx(
          "nx-preview-text whitespace-pre-wrap break-words p-4 selectable",
          isMono ? "font-mono text-[12.5px] leading-[1.65]" : "font-sans text-[14px] leading-relaxed",
        )}
      >
        {highlighted ? (
          // Safe: highlight.js escapes the source before adding markup.
          <code className="hljs" dangerouslySetInnerHTML={{ __html: highlighted }} />
        ) : isMono ? <code className="hljs">{body}</code> : body}
      </pre>
    </div>
  );
}
