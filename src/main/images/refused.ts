/**
 * Why an image can't be used. `reason` is a phrase without the file's name or
 * a final period: main builds the sentence around it (design D6).
 *
 * Kept apart from the reader so that main can recognise a refusal without
 * loading sharp.
 */
export class ImageRefusedError extends Error {
  constructor(
    /** `unread`: nothing is known about the file, and it may be fine. */
    readonly code: "missing" | "refused" | "unread",
    readonly reason: string,
  ) {
    super(reason);
    this.name = "ImageRefusedError";
  }
}
