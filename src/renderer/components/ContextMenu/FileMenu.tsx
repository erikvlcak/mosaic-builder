import { removeFromPool, unplacePanels } from "../../model/figure-actions";
import { firstEmptyPanel } from "../../model/panels";
import {
  imagesOf,
  panelsShowing,
  type ListedFile,
} from "../../model/used-files";
import { IS_MAC } from "../../platform/shortcuts";
import type { MenuEnv } from "./DocumentMenu";
import { MenuItem } from "./menu-items";

const SHOW_ON_DISK = IS_MAC ? "Show in Finder" : "Show in File Explorer";

/** A file in the left panel (file tree, design D18). */
export function FileMenu({
  file,
  isOther,
  env,
}: {
  file: ListedFile;
  /** Listed under "Other images". */
  isOther: boolean;
  env: MenuEnv;
}): JSX.Element {
  const { state, dispatch } = env;
  const { path } = file;
  const panelIds = panelsShowing(state, file);
  return (
    <>
      <MenuItem
        label="Place in first empty panel"
        disabled={
          firstEmptyPanel(state.panels) === undefined || !env.canPlaceFile(path)
        }
        onSelect={() => env.onPlaceFile(path)}
      />
      <MenuItem
        label="Show in figure"
        disabled={panelIds.length === 0}
        onSelect={() => env.onShowInFigure(file)}
      />
      <MenuItem
        label="Remove from figure"
        disabled={panelIds.length === 0}
        danger
        onSelect={() => dispatch(unplacePanels(panelIds))}
      />
      <MenuItem label={SHOW_ON_DISK} onSelect={() => env.onShowOnDisk(path)} />
      {isOther && (
        <MenuItem
          label="Remove from project"
          danger
          onSelect={() => dispatch(removeFromPool(imagesOf(state, file)))}
        />
      )}
    </>
  );
}

/** A folder of the file tree. Only the open ones can be closed. */
export function FolderMenu({
  path,
  isOpenFolder,
  env,
}: {
  path: string;
  isOpenFolder: boolean;
  env: MenuEnv;
}): JSX.Element {
  return (
    <>
      <MenuItem label={SHOW_ON_DISK} onSelect={() => env.onShowOnDisk(path)} />
      {isOpenFolder && (
        <MenuItem
          label="Close folder"
          onSelect={() => env.onCloseFolder(path)}
        />
      )}
    </>
  );
}
