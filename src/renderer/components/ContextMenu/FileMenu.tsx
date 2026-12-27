import { firstEmptyPanel } from "../../model/panels";
import { panelsShowing, type ListedFile } from "../../model/used-files";
import { IS_MAC } from "../../platform/shortcuts";
import type { MenuEnv } from "./DocumentMenu";
import { MenuItem } from "./menu-items";

const DISK_APP = IS_MAC ? "Finder" : "File Explorer";

/**
 * A file in the left panel (file tree, design D18), with the others that are
 * selected when it is one of them. Each item then says how many it is about.
 */
export function FileMenu({
  path,
  isOther,
  env,
}: {
  path: string;
  /** Listed under "Other images". */
  isOther: boolean;
  env: MenuEnv;
}): JSX.Element {
  const { state } = env;
  const files = env.filesOfMenu(path);
  const isSeveral = files.length > 1;
  const shown = files.filter((file) => panelsShowing(state, file).length > 0);
  return (
    <>
      <MenuItem
        label={
          isSeveral
            ? `Place ${files.length} files in empty panels`
            : "Place in first empty panel"
        }
        disabled={
          firstEmptyPanel(state.panels) === undefined || !env.canPlaceFile(path)
        }
        onSelect={() => env.onPlaceFile(path)}
      />
      <MenuItem
        label={
          shown.length > 1
            ? `Show next of ${shown.length} files in figure`
            : "Show in figure"
        }
        disabled={shown.length === 0}
        onSelect={() => env.onShowInFigure(shown)}
      />
      <MenuItem
        label={counted("Remove", shown.length, "from figure", isSeveral)}
        disabled={shown.length === 0}
        danger
        onSelect={() => env.onRemoveFiles(shown, "figure")}
      />
      <MenuItem
        label={counted("Show", files.length, `in ${DISK_APP}`, isSeveral)}
        onSelect={() => env.onShowOnDisk(files.map((file) => file.path))}
      />
      {isOther && <RemoveFromProject files={files} env={env} />}
    </>
  );
}

/** Not for the selected files that lie in an open folder. */
function RemoveFromProject({
  files,
  env,
}: {
  files: readonly ListedFile[];
  env: MenuEnv;
}): JSX.Element {
  const others = files.filter((file) => env.isOtherFile(file.path));
  return (
    <MenuItem
      label={counted("Remove", others.length, "from project", files.length > 1)}
      danger
      onSelect={() => env.onRemoveFiles(others, "project")}
    />
  );
}

/**
 * "Remove from figure", or "Remove 2 files from figure" when several are
 * selected, of which it is about `count`.
 */
function counted(
  verb: string,
  count: number,
  where: string,
  isSeveral: boolean,
): string {
  if (!isSeveral || count === 0) return `${verb} ${where}`;
  return `${verb} ${count} ${count === 1 ? "file" : "files"} ${where}`;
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
      <MenuItem
        label={`Show in ${DISK_APP}`}
        onSelect={() => env.onShowOnDisk([path])}
      />
      {isOpenFolder && (
        <MenuItem
          label="Close folder"
          onSelect={() => env.onCloseFolder(path)}
        />
      )}
    </>
  );
}
