/** The start of what the user reads about a file that was replaced. */
export function changedOnDisk(filename: string): string {
  return `${filename} changed on disk since you added it`;
}

export const CHECK_NEW_SIZE =
  "Its size in pixels is different, so check the crop and scale bar.";
