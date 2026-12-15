import { ChevronDown, Grid3X3, Images, List } from "lucide-react";

import { Button, Menu, MenuItem, MenuLabel, Tooltip } from "@/components/ui";
import type { HistoryView } from "@/lib/historyView";

const modes = {
  list: { title: "List", hint: "Rows grouped by date", icon: List },
  gallery: { title: "Gallery", hint: "Large previews", icon: Images },
  grid: { title: "Grid", hint: "Three across", icon: Grid3X3 },
} as const;

export function HistoryViewMenu({
  view,
  onChange,
}: {
  view: HistoryView;
  onChange: (view: HistoryView) => void;
}) {
  const Glyph = modes[view].icon;
  return (
    <Menu
      width={228}
      align="end"
      trigger={({ toggle, open }) => (
        <Tooltip label={`History view · ${modes[view].title}`}>
          <Button
            className="nx-view-trigger"
            aria-label="History view"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={toggle}
            icon={<Glyph className="size-4" />}
          >
            <ChevronDown className="size-3" aria-hidden />
          </Button>
        </Tooltip>
      )}
    >
      <MenuLabel>History view</MenuLabel>
      {(Object.keys(modes) as HistoryView[]).map((mode) => {
        const { title, hint, icon: Icon } = modes[mode];
        return (
          <MenuItem key={mode} icon={<Icon />} checked={mode === view} onSelect={() => onChange(mode)}>
            <span className="nx-view-choice">
              {title}
              <small aria-hidden>{hint}</small>
            </span>
          </MenuItem>
        );
      })}
    </Menu>
  );
}
