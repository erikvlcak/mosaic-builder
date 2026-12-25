/**
 * Last path segment, for both posix and Windows separators. Electron hands
 * back native paths, so a renderer that only split on "/" would show the
 * full path as a filename on Windows. In a posix path a backslash is an
 * ordinary character of a name.
 */
export function basename(p: string): string {
  const slash = p.lastIndexOf("/");
  const ix = p.startsWith("/") ? slash : Math.max(slash, p.lastIndexOf("\\"));
  return ix >= 0 ? p.slice(ix + 1) : p;
}
