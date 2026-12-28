import type { FillMode, StrokeStyle } from "../../model/annotations";
import { groundFor } from "../../model/color";
import { SYMBOL_LIBRARY } from "../../symbols/library";

interface Props {
  /** The shape that is pressed. Null for several symbols that differ. */
  value: string | null;
  "aria-describedby"?: string;
  /** Current style — drives the per-cell preview rendering. */
  currentColor: string;
  currentStrokeWidthPx: number;
  currentFillMode: FillMode;
  currentStrokeStyle: StrokeStyle;
  /** Called when the user clicks a cell. */
  onChange: (symbolId: string) => void;
}

const STROKE_DASH_BY_STYLE: Record<StrokeStyle, string | undefined> = {
  solid: undefined,
  dashed: "8 4",
  dotted: "1.5 3",
};

const COLUMNS = 6;

export function SymbolGrid({
  value,
  currentColor,
  currentStrokeWidthPx,
  currentFillMode,
  currentStrokeStyle,
  onChange,
  ...rest
}: Props): JSX.Element {
  const ground = groundFor(currentColor);
  return (
    <div
      role="group"
      aria-label="Symbol"
      {...rest}
      data-testid="symbol-grid"
      data-columns={COLUMNS}
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${COLUMNS}, 1fr)`,
        gap: 6,
      }}
    >
      {SYMBOL_LIBRARY.map((s) => {
        const isActive = s.id === value;
        // A cell preview reflects the *current* style: filled if both the
        // user's fillMode is "filled" AND the geometry supports it.
        const wantFill =
          currentFillMode === "filled" && s.geometry === "closed";
        const dash = STROKE_DASH_BY_STYLE[currentStrokeStyle];
        return (
          <button
            key={s.id}
            type="button"
            title={s.label}
            aria-label={s.label}
            aria-pressed={isActive}
            data-testid={`symbol-grid-cell-${s.id}`}
            data-ground={ground === "either" ? undefined : ground}
            className={"symbol-gallery-cell" + (isActive ? " is-active" : "")}
            onClick={() => onChange(s.id)}
          >
            <svg viewBox="0 0 100 100" width={24} height={24}>
              <path
                d={s.pathD}
                fill={wantFill ? currentColor : "none"}
                stroke={wantFill ? "none" : currentColor}
                {...(wantFill ? {} : { strokeWidth: currentStrokeWidthPx * 3 })}
                strokeLinecap="round"
                strokeLinejoin="round"
                {...(dash !== undefined && !wantFill
                  ? { strokeDasharray: dash }
                  : {})}
              />
            </svg>
          </button>
        );
      })}
    </div>
  );
}
