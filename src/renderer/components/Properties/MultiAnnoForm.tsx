import { useMemo, useState } from "react";
import type { Dispatch } from "react";
import {
  SYMBOL_SIZE_LIMITS,
  TEXT_SIZE_LIMITS,
  type Annotation,
  type TextAnnotation,
} from "../../model/annotations";
import { clamp } from "../../model/framing";
import type { FigureAction } from "../../model/figure-actions";
import {
  bulkRemoveAnnos,
  bulkUpdateAnnos,
  updateAnnotation,
} from "../../model/figure-actions";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import { ColorField } from "./inputs/ColorField";
import { BoldItalicButtons } from "./inputs/BoldItalicButtons";
import { FONT_SELECT_OPTIONS } from "./inputs/font-options";
import { NumberField } from "./inputs/NumberField";
import { SelectField } from "./inputs/SelectField";

interface Props {
  /** The selected annotations, one at least. */
  selectedAnnos: Annotation[];
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
  /** Called after a destructive bulk action (e.g. Delete all) so the parent can
   *  clear its selection set — the reducer alone can't reach the UI state. */
  onBulkRemove: () => void;
}

/**
 * Pretty per-kind label used in the header summary.
 *  e.g. ["text", "symbol"] → "Text, Symbols"
 */
const KIND_LABELS: Record<
  Annotation["kind"],
  { singular: string; plural: string }
> = {
  text: { singular: "Text", plural: "Text" },
  symbol: { singular: "Symbol", plural: "Symbols" },
  scalebar: { singular: "Scale bar", plural: "Scale bars" },
};

type Sizes = ReadonlyMap<string, number>;

/** Each label's own size. A scale bar has none: its length is a measurement. */
function sizesOf(annos: readonly Annotation[]): Sizes {
  return new Map(
    annos.flatMap((a): [string, number][] => {
      if (a.kind === "text") return [[a.id, a.sizePt]];
      return a.kind === "symbol" ? [[a.id, a.sizePx]] : [];
    }),
  );
}

/** The patch for `percent` of the size `start`, within the limits of its form. */
function scaledPatch(
  a: Annotation,
  start: number,
  percent: number,
): Partial<Annotation> {
  const { min, max } =
    a.kind === "text" ? TEXT_SIZE_LIMITS : SYMBOL_SIZE_LIMITS;
  const size =
    percent === 100
      ? start
      : clamp(Math.round((start * percent) / 100), min, max);
  return a.kind === "text" ? { sizePt: size } : { sizePx: size };
}

/** Whether the labels still have the sizes that the percentage gave them. */
function areScaled(
  annos: readonly Annotation[],
  { percent, from }: { percent: number; from: Sizes },
): boolean {
  const now = sizesOf(annos);
  return (
    now.size === from.size &&
    annos.every((a) => {
      const start = from.get(a.id);
      if (start === undefined) return !now.has(a.id);
      const [size] = Object.values(scaledPatch(a, start, percent));
      return size === now.get(a.id);
    })
  );
}

export function MultiAnnoForm({
  selectedAnnos,
  dispatch,
  commit,
  onBulkRemove,
}: Props): JSX.Element {
  // Distinct kinds, in declaration order, used for the header summary AND
  // for deciding which kind-specific controls to render.
  const kinds = useMemo(() => {
    const seen = new Set<Annotation["kind"]>();
    const out: Annotation["kind"][] = [];
    for (const a of selectedAnnos) {
      if (!seen.has(a.kind)) {
        seen.add(a.kind);
        out.push(a.kind);
      }
    }
    return out;
  }, [selectedAnnos]);
  const homogeneousKind = kinds.length === 1 ? kinds[0] : null;

  const ids = useMemo(() => selectedAnnos.map((a) => a.id), [selectedAnnos]);

  // The percentage is of the sizes that the labels had at 100, so that it can
  // be dragged back. It starts anew with other labels, and when something else
  // changed their sizes, such as Undo.
  const [scaling, setScaling] = useState(() => ({
    percent: 100,
    from: sizesOf(selectedAnnos),
  }));
  if (!areScaled(selectedAnnos, scaling)) {
    setScaling({ percent: 100, from: sizesOf(selectedAnnos) });
  }

  function onColorChange(hex: string): void {
    // text and symbol both use `color`; scalebar uses globalStyle, so the
    // reducer drops the patch for scalebar annos.
    dispatch(
      bulkUpdateAnnos(ids, {
        color: hex,
      } as Partial<Annotation>),
    );
    commit.markDirty();
  }

  function onScaleChange(percent: number): void {
    setScaling({ ...scaling, percent });
    // Per-anno UPDATE_ANNOTATION: each anno scales against ITS OWN size.
    // BULK_UPDATE_ANNOS doesn't fit (it'd send the same size to every anno).
    for (const a of selectedAnnos) {
      const start = scaling.from.get(a.id);
      if (start === undefined) continue;
      dispatch(updateAnnotation(a.id, scaledPatch(a, start, percent)));
    }
    commit.markDirty();
  }

  function onDeleteAll(): void {
    dispatch(bulkRemoveAnnos(ids));
    commit.flush();
    onBulkRemove();
  }

  const texts = selectedAnnos.filter((a) => a.kind === "text");
  const kindLabel = (k: Annotation["kind"]): string => KIND_LABELS[k].plural;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div
        data-testid="multi-anno-summary"
        style={{
          fontSize: 12,
          color: "var(--c-text-muted)",
          background: "var(--c-surface-muted)",
          border: "1px solid var(--c-border)",
          borderRadius: "var(--r-md)",
          padding: "6px 8px",
        }}
      >
        {countOf(ids.length)} selected — kinds:{" "}
        {kinds.map(kindLabel).join(", ")}
      </div>

      {homogeneousKind === "scalebar" ? (
        <p style={{ margin: 0, fontSize: 12, color: "var(--c-text-muted)" }}>
          Color and size of all scale bars: STYLE ▸ Scale bar
        </p>
      ) : (
        <>
          <ColorField
            label="Color"
            value={commonColor(selectedAnnos)}
            onChange={onColorChange}
            onBlur={commit.flush}
          />
          <NumberField
            label="Size scale (%)"
            value={scaling.percent}
            min={10}
            max={400}
            step={5}
            onChange={onScaleChange}
            onBlur={commit.flush}
          />
        </>
      )}

      {/* Kind-specific section: only shown when every selected anno shares one kind. */}
      {homogeneousKind === "text" && (
        <TextOnlyControls
          annos={texts}
          ids={ids}
          dispatch={dispatch}
          commit={commit}
        />
      )}
      {homogeneousKind === "symbol" && <SymbolOnlyControls />}

      <button
        type="button"
        className="btn btn-danger"
        data-testid="multi-anno-delete-all"
        onClick={onDeleteAll}
        style={{ marginTop: 4 }}
      >
        Delete {ids.length === 1 ? "annotation" : countOf(ids.length)}
      </button>
    </div>
  );
}

function countOf(annotations: number): string {
  return annotations === 1 ? "1 annotation" : `${annotations} annotations`;
}

/** The value that all of them have, or null. */
function common<T>(values: readonly T[]): T | null {
  const [first] = values;
  if (first === undefined || values.some((v) => v !== first)) return null;
  return first;
}

/** Scale bars have theirs from the figure's style. */
export function commonColor(annos: readonly Annotation[]): string | null {
  return common(
    annos.flatMap((a) =>
      a.kind === "scalebar" ? [] : [a.color.toUpperCase()],
    ),
  );
}

interface TextOnlyProps {
  annos: readonly TextAnnotation[];
  ids: string[];
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
}

function TextOnlyControls({
  annos,
  ids,
  dispatch,
  commit,
}: TextOnlyProps): JSX.Element {
  function patchAll(p: Partial<TextAnnotation>, immediate = false): void {
    dispatch(bulkUpdateAnnos(ids, p as Partial<Annotation>));
    commit.markDirty();
    if (immediate) commit.flush();
  }
  return (
    <>
      <SelectField
        label="Font"
        value={common(annos.map((a) => a.font))}
        options={FONT_SELECT_OPTIONS}
        onChange={(font) => patchAll({ font }, true)}
      />
      <div className="field">
        <span className="field-label">Style</span>
        <BoldItalicButtons
          label="Text style"
          bold={annos.every((a) => a.bold)}
          italic={annos.every((a) => a.italic)}
          onChange={(p) => patchAll(p, true)}
        />
      </div>
    </>
  );
}

// The full symbol gallery lives in SymbolAnnoForm and needs a single-anno
// target. For multi-select we surface a hint pointing the user at the
// single-select path instead of duplicating the gallery here.
function SymbolOnlyControls(): JSX.Element {
  return (
    <div
      style={{
        fontSize: 11,
        color: "var(--c-text-faint)",
        padding: "4px 0",
      }}
    >
      All selected symbols share the same kind. Use the gallery (single-select a
      symbol) to change the icon.
    </div>
  );
}
