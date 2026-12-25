import { pathKey } from "./paths";

/** The files selected in the left panel. */
export interface FileSelection {
  readonly paths: readonly string[];
  /** Where a Shift-click's range starts. */
  readonly anchor: string | null;
}

export const NO_FILES_SELECTED: FileSelection = { paths: [], anchor: null };

/**
 * The selected files among `order`, and in that order. One that has gone from
 * it, with its folder or from the disk, doesn't count.
 */
export function selectedIn(
  order: readonly string[],
  selection: FileSelection,
): string[] {
  const keys = new Set(selection.paths.map(pathKey));
  return order.filter((path) => keys.has(pathKey(path)));
}

/**
 * A click on the file `path`. `order` is every file that can be selected, from
 * the top. A click on the only selected file unselects it.
 */
export function selectFile(
  order: readonly string[],
  selection: FileSelection,
  path: string,
  keys: { range: boolean; toggle: boolean },
): FileSelection {
  const indexOf = (file: string): number =>
    order.findIndex((other) => pathKey(other) === pathKey(file));
  const at = indexOf(path);
  if (at === -1) return selection;

  const { anchor } = selection;
  const from = keys.range && anchor !== null ? indexOf(anchor) : -1;
  if (from !== -1) {
    const range = order.slice(Math.min(from, at), Math.max(from, at) + 1);
    return { paths: range, anchor };
  }

  const selected = selectedIn(order, selection);
  const others = selected.filter((file) => pathKey(file) !== pathKey(path));
  const isSelected = others.length < selected.length;
  if (keys.toggle) {
    return { paths: isSelected ? others : [...others, path], anchor: path };
  }
  return isSelected && others.length === 0
    ? NO_FILES_SELECTED
    : { paths: [path], anchor: path };
}
