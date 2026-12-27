/**
 * Non-destructive crop dialog (spec 09).
 *
 * Shows the full picture, turned and flipped as in its panel, with a crop
 * rectangle over it that can be dragged and resized. All of it is in shares of
 * the picture as shown (`model/crop.ts`); the size on the screen is up to the
 * CSS. On Apply the crop is dispatched as `SET_PANEL_CROP`.
 *
 * The pool item carries a calibration in pixels-per-unit on the original
 * image, so cropping does not affect it (covered by the spec § "Interaction
 * with calibration"). Image-bound annotations stay anchored in full-image
 * normalized coords; their re-projection (relocate-anno) is crop-aware.
 */

import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, Dispatch } from "react";
import {
  cropAsShown,
  cropInSource,
  cropToRatio,
  FULL_CROP,
  resizeCrop,
  type CropHandle,
} from "../../model/crop";
import type { FigureAction } from "../../model/figure-actions";
import { setPanelCrop } from "../../model/figure-actions";
import {
  DEFAULT_TRANSFORM,
  isValidCrop,
  type PanelCrop,
  type PanelTransform,
} from "../../model/panels";
import { rotatedImageDims } from "../../render/coords";
import { drawPanelImage } from "../../render/draw-figure";
import { Dialog } from "./Dialog";

interface Size {
  w: number;
  h: number;
}

interface Props {
  panelId: string;
  /** A working copy: its sides are rounded, so sizes come from `image`. */
  bitmap: ImageBitmap;
  /** The original. */
  image: { width: number; height: number };
  /** How the panel shows the picture now. */
  transform: PanelTransform;
  /** The panel's size in figure px. */
  panel: Size;
  /** What is seen in the panel beside the picture. */
  gutterColor: string;
  /** How the panel would show the picture with this crop. */
  transformWith: (crop: PanelCrop) => PanelTransform;
  onClose: () => void;
  dispatch: Dispatch<FigureAction>;
}

/** The largest sides on the screen, in CSS px. */
const PICTURE_PX = 480;
const PREVIEW_PX = 160;
const HANDLE_PX = 10;

/** What a ratio is worked out from, or null for any shape. */
const ASPECTS = {
  free: () => null,
  "1:1": () => 1,
  "4:3": () => 4 / 3,
  "16:9": () => 16 / 9,
  match: (panel: Size) => panel.w / panel.h,
} satisfies Record<string, (panel: Size) => number | null>;

type AspectMode = keyof typeof ASPECTS;

interface Drag {
  handle: CropHandle | "move";
  startCrop: PanelCrop;
  startX: number;
  startY: number;
}

const HANDLES: CropHandle[] = ["nw", "n", "ne", "w", "e", "sw", "s", "se"];

/** As large as fits, and never enlarged. */
function fitInto({ w, h }: Size, side: number): Size {
  const scale = Math.min(side / w, side / h, 1);
  return {
    w: Math.max(1, Math.round(w * scale)),
    h: Math.max(1, Math.round(h * scale)),
  };
}

export function CropImageModal({
  panelId,
  bitmap,
  image,
  transform,
  panel,
  gutterColor,
  transformWith,
  onClose,
  dispatch,
}: Props): JSX.Element {
  const { rotation, flipH, flipV } = transform;
  const shown = rotatedImageDims(image.width, image.height, rotation);
  const { w: canvasW, h: canvasH } = fitInto(shown, PICTURE_PX);
  const { w: previewW, h: previewH } = fitInto(panel, PREVIEW_PX);

  const [crop, setCrop] = useState<PanelCrop>(() =>
    cropAsShown(transform.crop ?? FULL_CROP, transform),
  );
  const [aspect, setAspect] = useState<AspectMode>("free");
  const [drag, setDrag] = useState<Drag | null>(null);
  // Each open tab can hold a crop modal; `url(#…)` resolves to the first
  // matching id in the page, so a fixed id would mask the wrong one.
  const holeId = useId();

  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const ctx = imageCanvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvasW, canvasH);
    drawPanelImage(
      ctx,
      bitmap,
      image,
      { x: 0, y: 0, w: canvasW, h: canvasH },
      { ...DEFAULT_TRANSFORM, fit: "stretch", rotation, flipH, flipV },
    );
  }, [bitmap, image, canvasW, canvasH, rotation, flipH, flipV]);

  const inSource = cropInSource(crop, transform);
  const framed = transformWith(inSource);
  // Every render: what it shows is worked out anew by each.
  useEffect(() => {
    const ctx = previewCanvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.scale(previewW / panel.w, previewH / panel.h);
    ctx.fillStyle = gutterColor;
    ctx.fillRect(0, 0, panel.w, panel.h);
    const rect = { x: 0, y: 0, w: panel.w, h: panel.h };
    drawPanelImage(ctx, bitmap, image, rect, framed);
    ctx.restore();
  });

  /** In shares of the picture: a square of 800 × 600 px is 0.75. */
  function ratioOf(mode: AspectMode): number | null {
    const ratio = ASPECTS[mode](panel);
    return ratio === null ? null : (ratio * shown.h) / shown.w;
  }

  function chooseAspect(mode: AspectMode): void {
    setAspect(mode);
    const ratio = ratioOf(mode);
    if (ratio !== null) setCrop(cropToRatio(crop, ratio));
  }

  function onCanvasPointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    handle: Drag["handle"],
  ): void {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ handle, startCrop: crop, startX: e.clientX, startY: e.clientY });
  }

  function onCanvasPointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    if (drag === null) return;
    e.preventDefault();
    const { width, height } = e.currentTarget.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const dx = (e.clientX - drag.startX) / width;
    const dy = (e.clientY - drag.startY) / height;
    const { handle, startCrop: start } = drag;
    if (handle === "move") {
      setCrop({
        ...start,
        x: Math.min(Math.max(start.x + dx, 0), 1 - start.w),
        y: Math.min(Math.max(start.y + dy, 0), 1 - start.h),
      });
      return;
    }
    setCrop(resizeCrop(start, handle, { dx, dy, ratio: ratioOf(aspect) }));
  }

  function onCanvasPointerUp(e: React.PointerEvent<HTMLDivElement>): void {
    if (drag === null) return;
    e.preventDefault();
    setDrag(null);
  }

  function onApply(): void {
    if (!isValidCrop(inSource)) return;
    // If the crop is the full image, treat Apply as "no crop".
    const { x, y, w, h } = inSource;
    const isFull = x === 0 && y === 0 && w === 1 && h === 1;
    dispatch(setPanelCrop(panelId, isFull ? null : inSource));
    onClose();
  }

  function onResetCrop(): void {
    setCrop(FULL_CROP);
    setAspect("free");
  }

  return (
    <Dialog
      title="Crop image"
      name="crop"
      className="crop"
      onClose={onClose}
      onSubmit={onApply}
    >
      <p className="dialog-body">
        Drag the rectangle or its edges to choose a sub-region of the source
        image. The original image is preserved — only this panel&apos;s view
        changes.
      </p>
      <div className="crop-columns">
        <div
          className="crop-picture"
          data-testid="crop-canvas-wrapper"
          style={
            {
              "--crop-width": `${canvasW}px`,
              "--crop-shape": canvasW / canvasH,
            } as CSSProperties
          }
          onPointerMove={onCanvasPointerMove}
          onPointerUp={onCanvasPointerUp}
          onPointerCancel={onCanvasPointerUp}
        >
          <canvas ref={imageCanvasRef} width={canvasW} height={canvasH} />
          {/* Dimmed overlay outside the crop rect. */}
          <svg>
            <defs>
              <mask id={holeId}>
                <rect width="100%" height="100%" fill="white" />
                <rect {...place(crop)} fill="black" />
              </mask>
            </defs>
            <rect
              width="100%"
              height="100%"
              fill="rgba(15,23,42,0.45)"
              mask={`url(#${holeId})`}
            />
            <rect
              {...place(crop)}
              fill="none"
              stroke="var(--c-accent)"
              strokeWidth={2}
            />
          </svg>
          {/* Move surface — the crop rect interior. */}
          <div
            data-testid="crop-rect"
            role="presentation"
            onPointerDown={(e) => onCanvasPointerDown(e, "move")}
            style={{
              position: "absolute",
              left: percent(crop.x),
              top: percent(crop.y),
              width: percent(crop.w),
              height: percent(crop.h),
              cursor: "move",
            }}
          />
          {HANDLES.map((h) => {
            const pos = handlePos(h, crop);
            return (
              <div
                key={h}
                data-testid={`crop-handle-${h}`}
                role="presentation"
                onPointerDown={(e) => onCanvasPointerDown(e, h)}
                style={{
                  position: "absolute",
                  left: percent(pos.x),
                  top: percent(pos.y),
                  // Not by a transform, which would blur its border.
                  marginLeft: -HANDLE_PX / 2,
                  marginTop: -HANDLE_PX / 2,
                  width: HANDLE_PX,
                  height: HANDLE_PX,
                  background: "var(--c-surface)",
                  border: "1px solid var(--c-accent)",
                  borderRadius: 2,
                  cursor: handleCursor(h),
                }}
              />
            );
          })}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <div
              style={{
                fontSize: 11,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                color: "var(--c-text-muted)",
                marginBottom: 4,
              }}
            >
              Preview
            </div>
            <canvas
              ref={previewCanvasRef}
              width={previewW}
              height={previewH}
              data-testid="crop-preview"
              style={{
                display: "block",
                border: "1px solid var(--c-border-strong)",
                borderRadius: "var(--r-sm)",
              }}
            />
          </div>
          <label
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              fontSize: 12,
            }}
          >
            <span style={{ color: "var(--c-text-muted)" }}>Aspect</span>
            <select
              className="input"
              data-testid="crop-aspect"
              value={aspect}
              onChange={(e) => chooseAspect(e.target.value as AspectMode)}
            >
              <option value="free">Free</option>
              <option value="1:1">1 : 1</option>
              <option value="4:3">4 : 3</option>
              <option value="16:9">16 : 9</option>
              <option value="match">Match panel</option>
            </select>
          </label>
          <div
            style={{
              fontSize: 11,
              color: "var(--c-text-muted)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <div>x: {(crop.x * 100).toFixed(1)}%</div>
            <div>y: {(crop.y * 100).toFixed(1)}%</div>
            <div>w: {(crop.w * 100).toFixed(1)}%</div>
            <div>h: {(crop.h * 100).toFixed(1)}%</div>
          </div>
        </div>
      </div>
      <div
        style={{
          marginTop: 16,
          display: "flex",
          justifyContent: "flex-end",
          gap: 8,
        }}
      >
        <button
          type="button"
          className="btn"
          data-testid="crop-reset"
          onClick={onResetCrop}
        >
          Reset
        </button>
        <button
          type="button"
          className="btn"
          data-testid="crop-cancel"
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-testid="crop-apply"
          onClick={onApply}
        >
          Apply
        </button>
      </div>
    </Dialog>
  );
}

const percent = (share: number): string => `${share * 100}%`;

/** For a `rect` of the overlay. */
function place({ x, y, w, h }: PanelCrop): {
  x: string;
  y: string;
  width: string;
  height: string;
} {
  return {
    x: percent(x),
    y: percent(y),
    width: percent(w),
    height: percent(h),
  };
}

function handlePos(
  h: CropHandle,
  r: { x: number; y: number; w: number; h: number },
): { x: number; y: number } {
  const xs = { w: r.x, e: r.x + r.w, c: r.x + r.w / 2 };
  const ys = { n: r.y, s: r.y + r.h, c: r.y + r.h / 2 };
  switch (h) {
    case "nw":
      return { x: xs.w, y: ys.n };
    case "n":
      return { x: xs.c, y: ys.n };
    case "ne":
      return { x: xs.e, y: ys.n };
    case "w":
      return { x: xs.w, y: ys.c };
    case "e":
      return { x: xs.e, y: ys.c };
    case "sw":
      return { x: xs.w, y: ys.s };
    case "s":
      return { x: xs.c, y: ys.s };
    case "se":
      return { x: xs.e, y: ys.s };
  }
}

function handleCursor(h: CropHandle): string {
  switch (h) {
    case "nw":
    case "se":
      return "nwse-resize";
    case "ne":
    case "sw":
      return "nesw-resize";
    case "n":
    case "s":
      return "ns-resize";
    case "w":
    case "e":
      return "ew-resize";
  }
}
