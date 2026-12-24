/**
 * Why an image can't be used. `reason` is a phrase without the file's name or
 * a final period: main builds the sentence around it (design D6).
 *
 * Kept apart from the reader so that main can recognise a refusal without
 * loading sharp.
 */
export class ImageRefusedError extends Error {
  constructor(
    readonly code: "missing" | "refused",
    readonly reason: string,
  ) {
    super(reason);
    this.name = "ImageRefusedError";
  }
}
