import { readFileSync, writeFileSync } from "node:fs";

/** For a path that the app may read, null; otherwise the server it is on. */
export type RefusedServer = (filePath: string) => string | null;

export interface Servers {
  refused: RefusedServer;
  /** For what the user chose in a dialog or dropped on the window. */
  trust(filePath: string): void;
}

interface Options {
  /** Where the trusted ones are kept. */
  file: string;
  platform?: NodeJS.Platform;
}

/**
 * Which servers the app may contact. Windows offers the user's sign-in to any
 * server whose path it is asked for, and a project file from someone else can
 * name one. So only those are asked that the user has chosen something on. Any
 * path that the page or a project file gives goes through `refused` first.
 */
export function createServers({
  file,
  platform = process.platform,
}: Options): Servers {
  const trusted = new Set(readList(file));
  const serverOf = platform === "win32" ? windowsServerOf : () => null;
  return {
    refused: (filePath) => {
      const server = serverOf(filePath);
      return server === null || trusted.has(server) ? null : server;
    },
    trust: (filePath) => {
      const server = serverOf(filePath);
      if (server === null || trusted.has(server)) return;
      trusted.add(server);
      try {
        writeFileSync(file, JSON.stringify([...trusted]));
      } catch (err) {
        // It still holds until the app quits.
        console.warn("The list of servers could not be saved:", err);
      }
    },
  };
}

function readList(file: string): string[] {
  try {
    const list: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(list)) return [];
    return list.filter((item) => typeof item === "string");
  } catch {
    return [];
  }
}

/**
 * Of `\\server\share\…`, in every spelling that Windows takes. A device path
 * other than a drive's can lead to a server too, so it counts as one.
 */
function windowsServerOf(filePath: string): string | null {
  const spelled = filePath.replaceAll("/", "\\");
  const device = /^\\(?:\\[?.]|\?\?)\\(.*)$/s.exec(spelled)?.[1];
  if (device === undefined) {
    return /^\\\\([^\\]+)/.exec(spelled)?.[1]?.toLowerCase() ?? null;
  }
  if (/^[a-z]:/i.test(device)) return null;
  const [first = "", second = ""] = device.toLowerCase().split("\\");
  return first === "unc" ? second : first;
}
