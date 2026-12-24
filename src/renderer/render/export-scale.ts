import type { ImagePoolItem } from "../model/pool";
import type { FigureCanvas, FigureGrid } from "../model/types";
import { computeGridLayout } from "./coords";

/**
 * The scale at which the largest image, per axis, maps 1:1 onto a single cell
 * at fit:contain. So no image loses source pixels in an evenly divided grid,
 * and a merged panel only has room to spare. A track the user has dragged
 * narrower than the others does reduce its images.
 *
 * It is measured against the cells `computeGridLayout` gives, because the
 * gutters are scaled along with them: a sum of image and gutter px would leave
 * the cells too small.
 *
 * Returns 1 when every image already fits: a figure with only small images
 * exports at editor size.
 *
 * `images` must be the PLACED subset of the pool (see placedPoolImages) —
 * an unplaced tray image contributes no pixels to the export and must not
 * inflate its resolution.
 */
export function computeExportScale(
  images: readonly ImagePoolItem[],
  {
    rows,
    cols,
    gutterPx,
    outerGutter = true,
  }: Pick<FigureGrid, "rows" | "cols" | "gutterPx" | "outerGutter">,
  { widthPx, heightPx }: Pick<FigureCanvas, "widthPx" | "heightPx">,
): number {
  const { cellW, cellH } = computeGridLayout(
    widthPx,
    heightPx,
    rows,
    cols,
    gutterPx,
    outerGutter,
  );
  // Gutters wider than the figure would make the cells 0 or negative.
  const w = Math.max(1, cellW);
  const h = Math.max(1, cellH);
  return images.reduce(
    (scale, { width, height }) => Math.max(scale, width / w, height / h),
    1,
  );
}
