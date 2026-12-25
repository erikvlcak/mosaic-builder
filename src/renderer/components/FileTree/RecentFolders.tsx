import { useState } from "react";
import type { RecentFolder } from "../../../preload/api";
import { ContextMenu } from "../ContextMenu/ContextMenu";
import { MenuDivider, MenuItem } from "../ContextMenu/menu-items";

interface Props {
  recent: readonly RecentFolder[];
  onOpen: (folder: string) => void;
  onClear: () => void;
}

/** The arrow beside "Open folder…" and its list (file tree, design D10). */
export function RecentFolders({ recent, onOpen, onClear }: Props): JSX.Element {
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn btn-primary btn-icon"
        aria-label="Recent folders"
        title="Recent folders"
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        disabled={recent.length === 0}
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect();
          setMenuAt({ x: left, y: bottom + 4 });
        }}
      >
        ▾
      </button>
      {menuAt !== null && (
        <ContextMenu
          {...menuAt}
          label="Recent folders"
          onClose={() => setMenuAt(null)}
        >
          {recent.map(({ path, label }) => (
            <MenuItem
              key={path}
              label={label}
              title={path}
              onSelect={() => onOpen(path)}
            />
          ))}
          <MenuDivider />
          <MenuItem label="Clear list" onSelect={onClear} />
        </ContextMenu>
      )}
    </>
  );
}
