import type { Panel } from "../model/panels";
import type { ImagePoolItem } from "../model/pool";
import type { FigureCanvas, FigureGrid } from "../model/types";
import { computeGridLayout, rotatedImageDims } from "./coords";

/**
 * The scale at which the largest image, per axis, maps 1:1 onto a single cell
 * at fit:contain, turned the way its panel turns it. So no image loses source
 * pixels in an evenly divided grid, and a merged panel only has room to spare.
 * A panel the user has made smaller than an even cell does reduce its image.
 *
 * It is measured against the cells `computeGridLayout` gives, because the
 * gutters are scaled along with them: a sum of image and gutter px would leave
 * the cells too small.
 *
 * Returns 1 when every image already fits: a figure with only small images
 * exports at editor size.
 *
 * It goes by the panels, not the pool: an unplaced tray image contributes no
 * pixels to the export and must not inflate its resolution.
 */
export function computeExportScale(
  panels: readonly Pick<Panel, "imageId" | "transform">[],
  pool: ReadonlyMap<string, ImagePoolItem>,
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
  return panels.reduce((scale, { imageId, transform }) => {
    const item = imageId === undefined ? undefined : pool.get(imageId);
    if (item === undefined || transform === undefined) return scale;
    const image = rotatedImageDims(item.width, item.height, transform.rotation);
    return Math.max(scale, image.w / w, image.h / h);
  }, 1);
}
