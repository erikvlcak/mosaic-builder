/**
 * The window "Calibrate scale": two points on a feature of known length, and
 * that length.
 *
 * It shows the whole image as it is in its file, not as its panel shows it. The
 * points are kept as shares of the image, so they stay on their spots at any
 * zoom, and count in px of the ORIGINAL: `bitmap` may be a smaller copy
 * (design D7).
 */

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { FigureAction } from "../../model/figure-actions";
import { setImageCalibration } from "../../model/figure-actions";
import type { Calibration, ImagePoolItem } from "../../model/pool";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";

interface Props {
  bitmap: ImageBitmap;
  image: ImagePoolItem;
  onClose: () => void;
  dispatch: Dispatch<FigureAction>;
  /**
   * Fires on a successful calibration (not on cancel). Used by the guided
   * scale-bar flow to place the bar the user originally requested once the
   * image becomes calibrated.
   */
  onCalibrated?: (imageId: string) => void;
}

const MICROMETERS_PER_INCH = 25_400;

/** The largest side of the view, in CSS px. */
const VIEW_PX = 480;
/** So that a flat image leaves room to look around in when it is enlarged. */
const MIN_VIEW_PX = 240;
/** How large a pixel of the copy can get, in CSS px. */
const MAX_PIXEL_PX = 8;
const ZOOM_STEP = 1.5;

/** A scale that only the user can say is right, with what to know about it. */
function scaleOffer({
  calibration,
  printScale,
}: ImagePoolItem): { text: string; label: string; scale: Calibration } | null {
  if (calibration?.needsCheck === true) {
    return {
      text: "The file has another size in pixels since its scale was typed. The scale is still right if the image was only cropped.",
      label: "Scale is right",
      scale: calibration,
    };
  }
  if (printScale === undefined) return null;
  const { pixelsPerUnit } = printScale;
  const perInch = Math.round(pixelsPerUnit * MICROMETERS_PER_INCH);
  const size = (1 / pixelsPerUnit).toFixed(1);
  return {
    text: `The file says ${perInch} pixels per inch (${size} µm per pixel). That is often only the size to print it at.`,
    label: "Use the file's scale",
    scale: printScale,
  };
}

/** A point as shares of the image's width and height. */
interface Point {
  u: number;
  v: number;
}

const inImage = ({ u, v }: Point): Point => ({
  u: Math.min(Math.max(u, 0), 1),
  v: Math.min(Math.max(v, 0), 1),
});

const NUDGES: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** To four digits, without an exponent. */
const short = (n: number): string => String(Number(n.toPrecision(4)));

export function CalibrationModal({
  bitmap,
  image,
  onClose,
  dispatch,
  onCalibrated,
}: Props): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const [points, setPoints] = useState<readonly Point[]>([]);
  /** 1 shows the whole image. */
  const [zoom, setZoom] = useState(1);
  const [length, setLength] = useState<string>("100");
  const [unit, setUnit] = useState<"um" | "mm">("um");
  const [error, setError] = useState<string | null>(null);
  const documentActive = useDocumentActive();
  const lengthId = useId();

  // The file was replaced while the window is open. Nobody knows where the
  // feature is now: the picture can have been cut as well as scaled.
  const [shown, setShown] = useState(bitmap);
  if (shown !== bitmap) {
    setShown(bitmap);
    setZoom(1);
    if (points.length > 0) {
      setPoints([]);
      setError("The picture has changed. Click the two points again.");
    }
  }

  const fit = Math.min(VIEW_PX / bitmap.width, VIEW_PX / bitmap.height, 1);
  const maxZoom = MAX_PIXEL_PX / fit;
  // Not rounded: the points are shares of exactly this size.
  const shownW = bitmap.width * fit * zoom;
  const shownH = bitmap.height * fit * zoom;

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0);
  }, [bitmap]);

  // The spot of the image that a zoom keeps in place, and where in the window.
  const anchorRef = useRef<(Point & { x: number; y: number }) | null>(null);

  /** Zooms about a point of the window, or about the middle of the view. */
  function zoomBy(factor: number, at?: { x: number; y: number }): void {
    const view = viewRef.current?.getBoundingClientRect();
    const shown = canvasRef.current?.getBoundingClientRect();
    if (view === undefined || shown === undefined) return;
    const x = at?.x ?? view.left + view.width / 2;
    const y = at?.y ?? view.top + view.height / 2;
    anchorRef.current = {
      u: (x - shown.left) / shown.width,
      v: (y - shown.top) / shown.height,
      x,
      y,
    };
    setZoom((now) => Math.min(Math.max(now * factor, 1), maxZoom));
  }
  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;

  useLayoutEffect(() => {
    const view = viewRef.current;
    const shown = canvasRef.current?.getBoundingClientRect();
    const anchor = anchorRef.current;
    if (view === null || shown === undefined || anchor === null) return;
    anchorRef.current = null;
    view.scrollLeft += shown.left + anchor.u * shown.width - anchor.x;
    view.scrollTop += shown.top + anchor.v * shown.height - anchor.y;
  }, [shownW, shownH]);

  // As on the figure: scrolling pans, with Ctrl or ⌘ it zooms. React's own
  // wheel listener can't keep the page from zooming.
  useEffect(() => {
    const view = viewRef.current;
    if (view === null) return;
    function onWheel(e: WheelEvent): void {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0015);
      zoomByRef.current(factor, { x: e.clientX, y: e.clientY });
    }
    view.addEventListener("wheel", onWheel, { passive: false });
    return () => view.removeEventListener("wheel", onWheel);
  }, []);

  function onCanvasClick(e: ReactMouseEvent<HTMLCanvasElement>): void {
    const { left, top } = e.currentTarget.getBoundingClientRect();
    const point = inImage({
      u: (e.clientX - left) / shownW,
      v: (e.clientY - top) / shownH,
    });
    setError(null);
    // A 3rd click starts over.
    setPoints((prev) => (prev.length >= 2 ? [point] : [...prev, point]));
  }

  function movePoint(index: number, to: Point): void {
    setPoints((prev) => prev.map((p, i) => (i === index ? inImage(to) : p)));
  }

  const [from, to] = points;
  /** In px of the original, or null until there are two points. */
  const distancePx =
    from === undefined || to === undefined
      ? null
      : Math.hypot(
          (to.u - from.u) * image.width,
          (to.v - from.v) * image.height,
        );
  const lengthValue = parseFloat(length);
  const lengthUm =
    Number.isFinite(lengthValue) && lengthValue > 0
      ? lengthValue * (unit === "mm" ? 1000 : 1)
      : null;

  function onSave(): void {
    setError(null);
    if (distancePx === null) {
      setError("Click two points on the image first.");
    } else if (lengthUm === null) {
      setError("Length must be a positive number.");
    } else if (distancePx <= 0.5) {
      setError("Pick two points farther apart.");
    } else {
      save({ unit: "um", pixelsPerUnit: distancePx / lengthUm });
    }
  }
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  function save({ unit, pixelsPerUnit }: Omit<Calibration, "source">): void {
    dispatch(
      setImageCalibration(image.id, { unit, pixelsPerUnit, source: "manual" }),
    );
    onCalibrated?.(image.id);
    onClose();
  }

  // Keyboard: Escape closes; Enter in a field saves.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!documentActive) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === "Enter") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        // A button that has the focus is pressed by the browser.
        if (tag === "INPUT" || tag === "SELECT") {
          e.preventDefault();
          onSaveRef.current();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [documentActive]);

  const offer = scaleOffer(image);

  return (
    <div
      data-testid="calibration-backdrop"
      className="dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="calibration-modal"
        className="dialog"
        style={{ padding: 20, width: VIEW_PX + 42 }}
      >
        <h2 className="dialog-title">Calibrate scale</h2>
        <p className="dialog-body">
          Click two points on a feature of known length (e.g. an existing scale
          bar in the image), then enter that length below. Zoom in to set them
          exactly. A point can be dragged, or moved with the arrow keys.
        </p>
        {offer !== null && (
          <div className="calibration-offer" data-testid="calibration-offer">
            <span>{offer.text}</span>
            <button
              type="button"
              className="btn"
              onClick={() => save(offer.scale)}
            >
              {offer.label}
            </button>
          </div>
        )}
        <div
          ref={viewRef}
          className="calibration-view"
          // The same at any zoom: the window is centered, so it would move.
          style={{ height: Math.max(bitmap.height * fit, MIN_VIEW_PX) + 2 }}
        >
          <div
            className="calibration-image"
            style={{ width: shownW, height: shownH }}
          >
            <canvas
              ref={canvasRef}
              width={bitmap.width}
              height={bitmap.height}
              onClick={onCanvasClick}
              data-testid="calibration-canvas"
              style={{
                width: shownW,
                height: shownH,
                imageRendering: fit * zoom >= 2 ? "pixelated" : "auto",
              }}
            />
            {from !== undefined && to !== undefined && (
              <svg width={shownW} height={shownH}>
                <line
                  x1={from.u * shownW}
                  y1={from.v * shownH}
                  x2={to.u * shownW}
                  y2={to.v * shownH}
                />
              </svg>
            )}
            {points.map((point, i) => (
              <PointHandle
                key={i}
                label={`Point ${i + 1}`}
                point={point}
                shown={{ width: shownW, height: shownH }}
                image={image}
                onMove={(to) => movePoint(i, to)}
              />
            ))}
          </div>
        </div>
        <div className="calibration-zoom">
          <button
            type="button"
            className="btn"
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            −
          </button>
          <button
            type="button"
            className="btn"
            aria-label="Zoom in"
            disabled={zoom >= maxZoom}
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            +
          </button>
          <button
            type="button"
            className="btn"
            disabled={zoom === 1}
            onClick={() => {
              // A zoom that was at its limit already has left its spot there.
              anchorRef.current = null;
              setZoom(1);
            }}
          >
            Fit
          </button>
          <span className="calibration-result" data-testid="calibration-result">
            {distancePx === null
              ? `Points: ${points.length}/2`
              : `${short(distancePx)} px${lengthUm === null ? "" : `, ${short(distancePx / lengthUm)} px per µm`}`}
          </span>
        </div>
        <div
          style={{
            marginTop: 14,
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <label
            htmlFor={lengthId}
            className="field-row"
            style={{ marginRight: 4 }}
          >
            Length
          </label>
          <input
            id={lengthId}
            type="number"
            className="input input-num"
            min={0}
            step="any"
            value={length}
            onChange={(e) => setLength(e.target.value)}
            data-testid="calibration-length"
            style={{ width: 96 }}
          />
          <select
            value={unit}
            className="input"
            onChange={(e) => setUnit(e.target.value as "um" | "mm")}
            data-testid="calibration-unit"
            aria-label="Unit"
          >
            <option value="um">µm</option>
            <option value="mm">mm</option>
          </select>
        </div>
        {error !== null && (
          <p
            role="alert"
            style={{
              margin: "10px 0 0",
              color: "var(--c-danger)",
              fontSize: 12,
            }}
          >
            {error}
          </p>
        )}
        <div
          style={{
            marginTop: 16,
            display: "flex",
            justifyContent: "flex-end",
            gap: 6,
          }}
        >
          <button
            type="button"
            className="btn"
            onClick={onClose}
            data-testid="calibration-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onSave}
            disabled={points.length < 2}
            data-testid="calibration-save"
          >
            Save calibration
          </button>
        </div>
      </div>
    </div>
  );
}

interface PointHandleProps {
  label: string;
  point: Point;
  /** The size of the image on the screen. */
  shown: { width: number; height: number };
  /** The size of the original. */
  image: { width: number; height: number };
  onMove: (to: Point) => void;
}

/** A point that can be dragged, or moved by one px of the original. */
function PointHandle({
  label,
  point,
  shown,
  image,
  onMove,
}: PointHandleProps): JSX.Element {
  const dragRef = useRef<{ x: number; y: number; start: Point } | null>(null);

  function onPointerDown(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, start: point };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLButtonElement>): void {
    const drag = dragRef.current;
    if (drag === null) return;
    onMove({
      u: drag.start.u + (e.clientX - drag.x) / shown.width,
      v: drag.start.v + (e.clientY - drag.y) / shown.height,
    });
  }

  function endDrag(): void {
    dragRef.current = null;
  }

  function onKeyDown(e: ReactKeyboardEvent): void {
    const nudge = NUDGES[e.key];
    if (nudge === undefined) return;
    // Neither the view nor the figure behind the window moves.
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? 10 : 1;
    onMove({
      u: point.u + (nudge[0] * step) / image.width,
      v: point.v + (nudge[1] * step) / image.height,
    });
  }

  return (
    <button
      type="button"
      className="calibration-point"
      aria-label={label}
      style={{ left: point.u * shown.width, top: point.v * shown.height }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
    />
  );
}
