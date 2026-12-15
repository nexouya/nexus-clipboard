/** The same manager handles library metadata and single/bulk assignment. */
import { FolderPlus, Pencil, Plus, Tags, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button, Dialog, IconButton, Input, Segmented, Tooltip } from "@/components/ui";
import * as api from "@/lib/api";
import { PALETTES } from "@/lib/palette";
import { errorMessage, type Collection, type Tag } from "@/lib/types";
import { useApp } from "@/store/app";

type Group = Tag | Collection;
type Kind = "tag" | "collection";
type Editor = { mode: "new" } | { mode: "edit" | "delete"; group: Group };

export function OrganizeButton({ ids }: { ids?: number[] }) {
  const [target, setTarget] = useState<number[] | null>(null);
  const label = ids?.length
    ? ids.length === 1 ? "Organize entry" : "Organize selected entries"
    : "Manage tags and collections";
  return (
    <>
      <Tooltip label={label}>
        <IconButton
          aria-label={label}
          variant="ghost"
          size={ids ? "sm" : "xs"}
          icon={ids ? <FolderPlus className="size-3.5" /> : <Tags className="size-3" />}
          onClick={() => setTarget(ids?.slice() ?? [])}
        />
      </Tooltip>
      {target && <OrganizerDialog ids={target} onClose={() => setTarget(null)} />}
    </>
  );
}

export function OrganizerDialog({
  ids = [],
  newCollection = false,
  onClose,
}: {
  ids?: number[];
  newCollection?: boolean;
  onClose: () => void;
}) {
  const tags = useApp((s) => s.tags);
  const collections = useApp((s) => s.collections);
  const items = useApp((s) => s.items);
  const collection = useApp((s) => s.query.collection);
  const [kind, setKind] = useState<Kind>(newCollection || collection != null ? "collection" : "tag");
  const [editor, setEditor] = useState<Editor | null>(newCollection ? { mode: "new" } : null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(PALETTES[0].seed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const isTag = kind === "tag";
  const groups: Group[] = isTag ? tags : collections;
  const matches = groups.filter((g) => g.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const selected = new Set(ids);
  const rows = items.filter((item) => selected.has(item.id));
  const action = ids.length ? ids.length === 1 ? "Organize entry" : `Organize ${ids.length} entries` : "Manage tags and collections";

  const openEditor = (next: Editor) => {
    setError("");
    setName(next.mode === "new" ? "" : next.group.name);
    setColor(next.mode === "new" ? PALETTES[0].seed : next.group.color);
    setEditor(next);
  };

  const close = () => {
    if (busy) return;
    if (editor && !newCollection) {
      setEditor(null);
      setError("");
    } else onClose();
  };

  const update = async (task: () => Promise<void>, message: string, finish = false) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const app = useApp.getState();
    try {
      await task();
      await Promise.all([app.reloadReference(), app.refresh(false)]);
      app.toast(message, "success");
      if (finish) onClose();
      else {
        setSearch("");
        setEditor(null);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const assign = (id: number, remove: boolean) => {
    if (isTag) return remove ? api.untagItems(ids, id) : api.tagItems(ids, id);
    return remove ? api.removeFromCollection(ids, id) : api.addToCollection(ids, id);
  };

  const submit = () => {
    if (!editor) return;
    if (editor.mode === "delete") {
      const { id } = editor.group;
      void update(async () => {
        if (isTag) await api.deleteTag(id);
        else await api.deleteCollection(id);
        // Do not leave an invisible, now-deleted filter on the history list.
        const app = useApp.getState();
        if (isTag && app.query.tags.includes(id)) app.toggleTag(id);
        if (!isTag && app.query.collection === id) app.setCollection(null);
      }, isTag ? "Tag deleted" : "Collection deleted");
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) return;
    if (groups.some((g) => (editor.mode === "new" || g.id !== editor.group.id)
      && g.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      setError(`A ${kind} with this name already exists.`);
      return;
    }
    if (editor.mode === "edit") {
      const group = editor.group;
      void update(() => "icon" in group
        ? api.updateCollection(group.id, trimmed, group.icon, color)
        : api.updateTag(group.id, trimmed, color), isTag ? "Tag updated" : "Collection updated");
      return;
    }
    void update(async () => {
      const group = isTag ? await api.createTag(trimmed, color) : await api.createCollection(trimmed, "folder", color);
      if (ids.length) await assign(group.id, false);
    }, isTag ? "Tag created" : "Collection created", newCollection || ids.length > 0);
  };

  const deleting = editor?.mode === "delete";
  const title = !editor ? action : `${deleting ? "Delete" : editor.mode === "new" ? "New" : "Edit"} ${kind}`;
  const confirm = deleting ? "Delete" : editor?.mode === "edit" ? "Save" : ids.length ? "Create and add" : "Create";

  return (
    <Dialog
      open
      onClose={close}
      title={title}
      description={deleting
        ? `Remove “${name}” from your library? Your clipboard entries will not be deleted.`
        : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>{editor ? "Cancel" : "Done"}</Button>
          {editor && (
            <Button
              variant={deleting ? "danger" : "primary"}
              onClick={submit}
              loading={busy}
              disabled={!deleting && !name.trim()}
            >
              {confirm}
            </Button>
          )}
        </>
      }
    >
      {error && <p role="alert" className="pb-2 text-[12px] text-[var(--danger)]">{error}</p>}
      {editor && !deleting ? (
        <form className="space-y-3 pb-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <Input
            autoFocus
            placeholder={isTag ? "Tag name" : "Collection name"}
            maxLength={isTag ? 48 : 100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3 px-1 py-1">
            {PALETTES.map((p) => (
              <button
                type="button"
                key={p.seed}
                onClick={() => setColor(p.seed)}
                aria-label={`Colour ${p.name}`}
                aria-pressed={color === p.seed}
                className="size-6 rounded-full transition-transform hover:scale-105"
                style={{
                  backgroundColor: p.seed,
                  boxShadow: color === p.seed ? `0 0 0 2px var(--surface), 0 0 0 4px ${p.seed}` : undefined,
                }}
              />
            ))}
          </div>
        </form>
      ) : !editor && (
        <div className="space-y-2 pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented<Kind>
              label="Organize by"
              value={kind}
              onChange={(value) => { setKind(value); setSearch(""); setError(""); }}
              options={[{ value: "tag", label: "Tags" }, { value: "collection", label: "Collections" }]}
            />
            <Button size="xs" icon={<Plus className="size-3" />} onClick={() => openEditor({ mode: "new" })}>
              New {kind}
            </Button>
          </div>
          {groups.length > 6 && (
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Find a ${kind}`} />
          )}
          <div className="scroll-area max-h-[40vh] overflow-y-auto">
            {!matches.length && (
              <p className="py-6 text-center text-[12px] text-text-muted">
                {search ? "No matches" : `Create a ${kind} to get started.`}
              </p>
            )}
            {matches.map((group) => {
              const remove = isTag
                ? !!ids.length && rows.length === ids.length && rows.every((row) => row.tags.some((tag) => tag.id === group.id))
                : collection === group.id;
              const label = isTag ? (remove ? "Untag" : "Tag") : (remove ? "Remove" : "Add");
              return (
                <div key={group.id} className="flex items-center gap-2 rounded-[var(--radius-md)] px-2 py-1.5 hover:bg-surface-2">
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: group.color }} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-text">{group.name}</span>
                  <span className="text-[11px] text-text-muted">{group.count}</span>
                  {ids.length > 0 && (
                    <Button
                      size="xs"
                      disabled={busy}
                      aria-label={`${label} · ${group.name}`}
                      onClick={() => void update(() => assign(group.id, remove),
                        remove ? `Removed from ${group.name}` : `Added to ${group.name}`, true)}
                    >
                      {label}
                    </Button>
                  )}
                  <IconButton
                    size="xs" variant="ghost" disabled={busy} aria-label={`Edit ${group.name}`}
                    icon={<Pencil className="size-3" />} onClick={() => openEditor({ mode: "edit", group })}
                  />
                  <IconButton
                    size="xs" variant="ghost" disabled={busy} aria-label={`Delete ${group.name}`}
                    icon={<Trash2 className="size-3" />} onClick={() => openEditor({ mode: "delete", group })}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Dialog>
  );
}
