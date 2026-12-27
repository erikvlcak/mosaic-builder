/** The drive gave no answer in time. The call to it may still be waiting. */
export class DriveSilentError extends Error {
  // What the system reports for some network drives, by itself.
  readonly code = "ETIMEDOUT";

  constructor() {
    super("the drive doesn't answer");
    this.name = "DriveSilentError";
  }
}

export function isSilent(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === "ETIMEDOUT";
}

/**
 * Settles with `work`, or resolves after `ms`: for a clean-up that goes on, but
 * that nobody should have to wait for.
 */
export async function atMost(
  ms: number,
  work: Promise<unknown>,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}
