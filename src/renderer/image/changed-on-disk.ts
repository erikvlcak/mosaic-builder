import { whatChanged } from "../model/original-file";
import type { ImagePoolItem } from "../model/pool";

/** The start of what the user reads about a file that was replaced. */
export function changedOnDisk(filename: string): string {
  return `${filename} changed on disk since you added it`;
}

/** What to tell about an image that another state of its file was read for. */
export function changeNote(
  before: ImagePoolItem,
  after: ImagePoolItem,
): string | null {
  if (after === before) return null;
  const changes = whatChanged(before, after);
  // Nothing is known of the file it was before, so it may be the same one.
  if (before.stamp === undefined && changes.length === 0) return null;
  return [`${changedOnDisk(after.filename)}.`, ...changes].join(" ");
}

/** One note for each file, however many images show it. */
export function changeNotes(
  before: readonly ImagePoolItem[],
  after: readonly ImagePoolItem[],
  noteOf = changeNote,
): string[] {
  const now = new Map(after.map((item) => [item.id, item]));
  const notes = before.map((item) => noteOf(item, now.get(item.id) ?? item));
  return [...new Set(notes)].filter((note) => note !== null);
}

/** For images that the user has located: the change is no surprise. */
export function relinkNotes(
  before: readonly ImagePoolItem[],
  after: readonly ImagePoolItem[],
): string[] {
  return changeNotes(before, after, (old, item) => {
    const changes = whatChanged(old, item);
    if (changes.length === 0) return null;
    return [`${item.filename} isn't the same as before.`, ...changes].join(" ");
  });
}
