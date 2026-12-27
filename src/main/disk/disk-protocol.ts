import type { Disk } from "./disk";

export interface DiskRequest {
  /** Comes back in the answer: they don't come in order. */
  id: number;
  call: keyof Disk;
  args: unknown[];
}

/** Plain data, because an error loses its fields in `postMessage`. */
export type DiskAnswer =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; message: string; code: string | undefined };
