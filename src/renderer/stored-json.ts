/*
 * What the window remembers for the next start of the app. Best effort, as for
 * the theme: `localStorage` can throw, and what it holds can be broken. What
 * isn't stored then lasts until the app is closed.
 */

/** Null when there is nothing that can be read. The caller checks the rest. */
export function readStored(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** False when it isn't stored, for a caller whose user asked for it. */
export function writeStored(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
