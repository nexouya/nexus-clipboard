/**
 * The navigation rail: smart filters, collections, tags and source apps.
 *
 * Everything here writes into the same `Query` the list reads from, so the
 * sidebar is pure navigation with no state of its own beyond disclosure.
 */

import clsx from "clsx";
import {
  Braces,
  ChevronRight,
  Clock,
  Code2,
  Files,
  FileText,
  Folder,
  Hash,
  Mail,
  Phone,
  FolderPlus,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  Link2,
  Pin,
  Plus,
  Repeat,
  Settings2,
  Star,
  Tag as TagIcon,
  Trash2,
  Type,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useState } from "react";

import { Brand } from "@/components/Brand";
import { OrganizeButton, OrganizerDialog } from "@/components/Organizer";
import {
  Badge,
  IconButton,
  SectionLabel,
  Tooltip,
} from "@/components/ui";
import { appName, count, kindLabel } from "@/lib/format";
import type { Kind, SmartFilter } from "@/lib/types";
import { useApp } from "@/store/app";

const FILTERS: Array<{
  value: SmartFilter;
  label: string;
  icon: ComponentType<{ className?: string }>;
  countKey?: keyof import("@/lib/types").Stats;
}> = [
  { value: "all", label: "All", icon: Inbox, countKey: "total" },
  { value: "today", label: "Today", icon: Clock, countKey: "today" },
  { value: "pinned", label: "Pinned", icon: Pin, countKey: "pinned" },
  { value: "favorites", label: "Favourites", icon: Star, countKey: "favorites" },
  { value: "frequent", label: "Frequent", icon: Repeat },
  { value: "vault", label: "Vault", icon: KeyRound, countKey: "vault" },
  { value: "trash", label: "Trash", icon: Trash2, countKey: "trash" },
];

const KIND_ICONS: Partial<Record<Kind, ComponentType<{ className?: string }>>> = {
  text: Type,
  link: Link2,
  code: Code2,
  json: Braces,
  image: ImageIcon,
  files: Files,
  rich: FileText,
  color: Hash,
  email: Mail,
  phone: Phone,
  secret: KeyRound,
};

export function Sidebar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const query = useApp((s) => s.query);
  const stats = useApp((s) => s.stats);
  const tags = useApp((s) => s.tags);
  const collections = useApp((s) => s.collections);
  const setFilter = useApp((s) => s.setFilter);
  const toggleKind = useApp((s) => s.toggleKind);
  const toggleTag = useApp((s) => s.toggleTag);
  const setCollection = useApp((s) => s.setCollection);
  const setQuery = useApp((s) => s.setQuery);

  const [showKinds, setShowKinds] = useState(true);
  const [showApps, setShowApps] = useState(false);
  const [newCollection, setNewCollection] = useState(false);

  return (
    <nav aria-label="Clipboard library" className="nx-nav">
      <Brand />
      <div className="nx-rail scroll-area">
        {/* Smart filters ------------------------------------------------- */}
        <div className="nx-filters">
          {FILTERS.map((filter) => {
            const active = query.filter === filter.value && query.collection == null;
            const n = filter.countKey ? (stats?.[filter.countKey] as number | undefined) : undefined;
            return (
              <NavItem
                key={filter.value}
                icon={<filter.icon className="size-3.5" />}
                label={filter.label}
                active={active}
                badge={n ? count(n) : undefined}
                onClick={() => setFilter(filter.value)}
              />
            );
          })}
        </div>

        {/* Collections --------------------------------------------------- */}
        <div className="nx-nav-label flex items-center justify-between pr-1">
          <SectionLabel>Collections</SectionLabel>
          <div className="flex items-center">
            <OrganizeButton />
            <Tooltip label="New collection">
            <IconButton
              aria-label="New collection"
              size="xs"
              variant="ghost"
              onClick={() => setNewCollection(true)}
              icon={<Plus className="size-3" />}
            />
            </Tooltip>
          </div>
        </div>

        {collections.length === 0 ? (
          <button
            onClick={() => setNewCollection(true)}
            className={clsx(
              "mx-1 flex w-[calc(100%-8px)] items-center gap-2 rounded-[var(--radius-sm)]",
              "px-2 py-1.5 text-[12px] text-text-faint transition-colors hover:bg-surface-2 hover:text-text-muted",
            )}
          >
            <FolderPlus className="size-3.5" />
            Create a collection
          </button>
        ) : (
          collections.map((collection) => (
            <NavItem
              key={collection.id}
              icon={
                <Folder style={{ color: `color-mix(in srgb, ${collection.color} 65%, var(--text))` }} />
              }
              label={collection.name}
              active={query.collection === collection.id}
              badge={collection.count ? count(collection.count) : undefined}
              onClick={() =>
                setCollection(query.collection === collection.id ? null : collection.id)
              }
            />
          ))
        )}

        {/* Types --------------------------------------------------------- */}
        {(stats?.by_kind.length ?? 0) > 0 && <Disclosure
          label="Types"
          open={showKinds}
          onToggle={() => setShowKinds((v) => !v)}
        >
          {(stats?.by_kind ?? []).map(({ kind, count: n }) => {
            const Icon = KIND_ICONS[kind] ?? Type;
            return (
              <NavItem
                key={kind}
                icon={<Icon className="size-3.5" />}
                label={kindLabel(kind)}
                active={query.kinds.includes(kind)}
                badge={count(n)}
                onClick={() => toggleKind(kind)}
              />
            );
          })}
        </Disclosure>}

        {/* Tags ---------------------------------------------------------- */}
        {tags.length > 0 && (
          <>
            <SectionLabel>Tags</SectionLabel>
            <div className="flex flex-wrap gap-1 px-2 pb-1">
              {tags.map((tag) => {
                const active = query.tags.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    onClick={() => toggleTag(tag.id)}
                    aria-pressed={active}
                    className={clsx(
                      "nx-nav-tag rounded-full font-medium transition-all",
                      active ? "ring-1" : "hover:brightness-110",
                    )}
                    style={{
                      color: `color-mix(in srgb, ${tag.color} 38%, var(--text))`,
                      background: `color-mix(in oklch, ${tag.color} ${active ? 22 : 12}%, transparent)`,
                      boxShadow: active
                        ? `inset 0 0 0 1px color-mix(in oklch, ${tag.color} 45%, transparent)`
                        : undefined,
                    }}
                  >
                    {tag.name}
                    {tag.count > 0 && (
                      <span className="ml-1 opacity-60">{count(tag.count)}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Sources ------------------------------------------------------- */}
        {(stats?.by_app.length ?? 0) > 0 && (
          <Disclosure label="Sources" open={showApps} onToggle={() => setShowApps((v) => !v)}>
            {stats!.by_app.map(({ app, count: n }) => (
              <NavItem
                key={app}
                icon={<span className="size-1.5 rounded-full bg-current opacity-40" />}
                label={appName(app)}
                active={query.source_app === app}
                badge={count(n)}
                onClick={() =>
                  setQuery({ source_app: query.source_app === app ? null : app })
                }
              />
            ))}
          </Disclosure>
        )}
      </div>

      {/* Footer ----------------------------------------------------------- */}
      <div className="nx-nav-footer">
        <NavItem
          icon={<Settings2 className="size-3.5" />}
          label="Settings"
          onClick={onOpenSettings}
        />
      </div>

      {newCollection && <OrganizerDialog newCollection onClose={() => setNewCollection(false)} />}
    </nav>
  );
}

// ---------------------------------------------------------------------------

function NavItem({
  icon,
  label,
  active,
  badge,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className="nx-nav-item"
    >
      <span className="nx-nav-glyph">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge && (
        <span className="nx-nav-count">{badge}</span>
      )}
    </button>
  );
}

function Disclosure({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <button
        onClick={onToggle}
        aria-expanded={open}
        className={clsx(
          "nx-nav-label flex w-full items-center gap-1 px-2 pb-1 pt-3",
          "text-[10.5px] font-semibold uppercase tracking-wider text-text-faint",
          "transition-colors hover:text-text-muted",
        )}
      >
        <ChevronRight
          className={clsx("size-3 transition-transform duration-150", open && "rotate-90")}
        />
        {label}
      </button>
      {open && children}
    </>
  );
}

/** Compact tag chip reused by the bulk-action bar. */
export function TagChip({ name, color }: { name: string; color: string }) {
  return (
    <Badge color={color}>
      <TagIcon className="size-2.5" />
      {name}
    </Badge>
  );
}
