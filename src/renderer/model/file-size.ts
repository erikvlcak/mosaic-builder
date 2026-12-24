/**
 * "4 GB" as Finder counts it, not 4 GiB: the largest image the app opens
 * (large images, design D3) and the largest TIFF it writes (D12), whose
 * offsets end at 4 GiB.
 */
export const MAX_FILE_BYTES = 4_000_000_000;

/** Rounded up, so that a size just over the limit doesn't read "4.0". */
export function gigabytesRoundedUp(bytes: number): string {
  return (Math.ceil(bytes / 1e8) / 10).toFixed(1);
}
