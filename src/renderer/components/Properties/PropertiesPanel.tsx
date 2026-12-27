import { useMemo, type Dispatch, type ReactNode, type Ref } from "react";
import type { FigureState } from "../../model/figure-state";
import type { Framing } from "../../model/panel-interaction";
import type { FigureAction } from "../../model/figure-actions";
import { setPanelHidden, deletePanel } from "../../model/figure-actions";
import type { Annotation } from "../../model/annotations";
import type { Panel, PanelTransform } from "../../model/panels";
import type { ImagePoolItem } from "../../model/pool";
import { labelsOutOfView } from "../../model/relocate-anno";
import type { FieldCommit } from "../../hooks/useFieldCommit";
import type { DefaultSymbolStyle } from "../../model/default-symbol-style";
import type { DefaultTextStyle } from "../../model/default-text-style";
import type { DefaultScalebarStyle } from "../../model/default-scalebar-style";
import { labelForPattern } from "../../render/letters";
import type { Tool } from "../Toolbar/AnnotationToolbar";
import { AnnotationOverview } from "./AnnotationOverview";
import { AnnotationPropertiesForm } from "./AnnotationPropertiesForm";
import type { LabelTextField } from "./inputs/TextField";
import { LetterAnnoForm } from "./LetterAnnoForm";
import { MultiAnnoForm } from "./MultiAnnoForm";
import { PanelPropertiesForm } from "./PanelPropertiesForm";
import { EmptyPanelForm } from "./EmptyPanelForm";
import { SymbolPickerPanel } from "./SymbolPickerPanel";
import { TextStylePickerPanel } from "./TextStylePickerPanel";
import { ScalebarPickerPanel } from "./ScalebarPickerPanel";

interface Props {
  state: FigureState;
  focusedPanel: Panel | undefined;
  /**
   * Panel id of a single-selected derived letter, when one is selected.
   * Letters live in `figure.annotations` only (derived) so they can't be
   * looked up in `state.annotations`; the parent passes their bound panel
   * id directly so this component can resolve the override for editing.
   */
  selectedLetterPanelId?: string;
  selectedAnno: Annotation | undefined;
  /** Annotations represented by the multi-select set (size > 1 case).
   *  Empty / single-element arrays mean PropertiesPanel uses the single-select
   *  routing — `selectedAnno` covers that path. */
  selectedAnnos?: Annotation[];
  /** How many panel letters are among several selected labels. */
  selectedLetters?: number;
  /** Called by MultiAnnoForm after a bulk-remove so the parent can clear its
   *  selection set (state lives outside this component). */
  onMultiBulkRemove?: () => void;
  /** Selection set + setter — wired through to the empty-state
   *  AnnotationOverview so its "Select all" buttons can populate the set. */
  selectedAnnotationIds?: ReadonlySet<string>;
  onSelectionChange?: (next: ReadonlySet<string>) => void;
  /**
   * The active annotation tool. When `"symbol"`, `"text"`, or `"scalebar"`
   * is active, the panel routes to a picker form so the user can configure style BEFORE clicking the canvas.
   */
  activeTool?: Tool;
  /** Picker state (session-only — not in FigureState, not undoable). */
  defaultSymbolStyle?: DefaultSymbolStyle;
  onDefaultSymbolStyleChange?: (next: DefaultSymbolStyle) => void;
  defaultTextStyle?: DefaultTextStyle;
  onDefaultTextStyleChange?: (next: DefaultTextStyle) => void;
  defaultScalebarStyle?: DefaultScalebarStyle;
  onDefaultScalebarStyleChange?: (next: DefaultScalebarStyle) => void;
  /** Of the focused panel. */
  framing?: Framing;
  dispatch: Dispatch<FigureAction>;
  commit: FieldCommit;
  onCalibrate: () => void;
  onCrop: () => void;
  /** Asks for a folder, from the first-run getting-started card. */
  onOpenFolder?: () => void;
  /** Opens the image-import dialog from the same card. */
  onAddImages?: () => void;
  /** Opens STYLE ▸ Letters from the Letter form's link. */
  onEditGlobalLetterStyle?: () => void;
  /** The text field of the selected label, for a double-click on it. */
  labelTextRef?: Ref<LabelTextField>;
}

const ANNO_TITLES: Record<Annotation["kind"], string> = {
  text: "Text annotation",
  symbol: "Symbol annotation",
  scalebar: "Scale bar",
};

function imageOfPanel(
  { panels, pool }: FigureState,
  panelId: string | undefined,
): ImagePoolItem | undefined {
  const imageId = panels.find((p) => p.id === panelId)?.imageId;
  return pool.find((item) => item.id === imageId);
}

export function PropertiesPanel({
  state,
  focusedPanel,
  selectedLetterPanelId,
  selectedAnno,
  selectedAnnos,
  selectedLetters = 0,
  onMultiBulkRemove,
  selectedAnnotationIds,
  onSelectionChange,
  activeTool,
  defaultSymbolStyle,
  onDefaultSymbolStyleChange,
  defaultTextStyle,
  onDefaultTextStyleChange,
  defaultScalebarStyle,
  onDefaultScalebarStyleChange,
  framing = "impossible",
  dispatch,
  commit,
  onCalibrate,
  onCrop,
  onOpenFolder,
  onAddImages,
  onEditGlobalLetterStyle,
  labelTextRef,
}: Props): JSX.Element {
  const outOfView = useMemo(() => labelsOutOfView(state), [state]);
  let title: string;
  let subtitle: string | null = null;
  let body: JSX.Element;

  /** Null without the selection-set props, which tests can leave out. */
  function overview(): JSX.Element | null {
    if (selectedAnnotationIds === undefined || onSelectionChange === undefined)
      return null;
    return (
      <AnnotationOverview
        annotations={state.annotations.filter((a) => !outOfView.has(a.id))}
        selectedAnnotationIds={selectedAnnotationIds}
        onSelectionChange={onSelectionChange}
      />
    );
  }

  /** Below the form of what is selected, as long as there is more to add. */
  function overviewOfMore(): JSX.Element | null {
    const hasMore = state.annotations.some(
      (a) => selectedAnnotationIds?.has(a.id) === false && !outOfView.has(a.id),
    );
    return hasMore ? overview() : null;
  }

  // Nothing (usable) selected. Figure-wide style lives in the ribbon's STYLE
  // group, so this state only points there (design D9).
  function noSelection(): { title: string; body: JSX.Element } {
    if (state.pool.length === 0 && state.annotations.length === 0) {
      // First run: the pool is empty and nothing has been placed. Show a
      // short getting-started card with an obvious next action.
      return {
        title: "Get started",
        body: (
          <GettingStarted
            onOpenFolder={onOpenFolder}
            onAddImages={onAddImages}
          />
        ),
      };
    }
    return {
      title: "Overview",
      body: (
        <>
          {overview()}
          <OutOfViewNote count={outOfView.size} />
          <p
            data-testid="style-pointer"
            style={{
              margin: 0,
              fontSize: 12,
              color: "var(--c-text-muted)",
              lineHeight: 1.4,
            }}
          >
            Letter and scale-bar style: STYLE ▸ Letters / Scale bar
          </p>
        </>
      ),
    };
  }

  // A tool's settings come first, whatever is selected: they are for the next
  // object, and an edit of the selected one would be a surprise.
  if (
    activeTool === "text" &&
    defaultTextStyle !== undefined &&
    onDefaultTextStyleChange !== undefined
  ) {
    // Show the style picker so the user configures font/size/colour BEFORE
    // clicking the canvas to place.
    title = "Text";
    subtitle = "Set style — click the figure to place";
    body = (
      <TextStylePickerPanel
        value={defaultTextStyle}
        onChange={onDefaultTextStyleChange}
      />
    );
  } else if (
    activeTool === "symbol" &&
    defaultSymbolStyle !== undefined &&
    onDefaultSymbolStyleChange !== undefined
  ) {
    title = "Symbol";
    subtitle = "Pick a symbol — click the figure to place";
    body = (
      <SymbolPickerPanel
        value={defaultSymbolStyle}
        onChange={onDefaultSymbolStyleChange}
      />
    );
  } else if (
    activeTool === "scalebar" &&
    defaultScalebarStyle !== undefined &&
    onDefaultScalebarStyleChange !== undefined
  ) {
    // Length, unit and corner, BEFORE clicking the canvas. The bar's
    // visual style (color, height, label font) lives on globalStyle.scalebar
    // and is edited in STYLE ▸ Scale bar, so it is not duplicated here.
    title = "Scale bar";
    subtitle = "Click an image to place the bar";
    // Calibration status: how many placed images can take a scale bar today.
    const calById = new Map(state.pool.map((p) => [p.id, p.calibration]));
    const placedImageIds = state.panels
      .map((p) => p.imageId)
      .filter((id): id is string => id !== undefined);
    const placedCount = placedImageIds.length;
    const calibratedCount = placedImageIds.filter(
      (id) => calById.get(id) !== undefined,
    ).length;
    body = (
      <ScalebarPickerPanel
        value={defaultScalebarStyle}
        onChange={onDefaultScalebarStyleChange}
        figureCorner={state.globalStyle.scalebar.corner}
        calibratedCount={calibratedCount}
        placedCount={placedCount}
      />
    );
  } else if (
    selectedAnnos !== undefined &&
    selectedAnnos.length + selectedLetters > 1
  ) {
    // The parent is also responsible for keeping `selectedAnno` undefined in
    // this case.
    title = "Multiple annotations";
    subtitle = `${selectedAnnos.length + selectedLetters} selected`;
    const hasOthers = selectedAnnos.length > 0;
    body = (
      <>
        {selectedLetters > 0 && (
          <Note testId="letters-selected">
            {selectedLetters === 1
              ? "A panel letter is selected"
              : `${selectedLetters} panel letters are selected`}
            {hasOthers
              ? " too, and stays as it is here."
              : ". Click one of them to change it."}{" "}
            All letters: STYLE ▸ Letters
          </Note>
        )}
        {hasOthers && (
          <MultiAnnoForm
            selectedAnnos={selectedAnnos}
            dispatch={dispatch}
            commit={commit}
            onBulkRemove={onMultiBulkRemove ?? (() => {})}
          />
        )}
        {overviewOfMore()}
      </>
    );
  } else if (selectedLetterPanelId !== undefined) {
    // Single-letter selection. Letters are derived: we look up the bound
    // panel + override and resolve the derived label via the active pattern
    // so the form can show it as a placeholder.
    const panel = state.panels.find((p) => p.id === selectedLetterPanelId);
    if (panel === undefined) {
      // Stale selection (e.g. panel was deleted). Show the nothing-selected
      // body so the panel doesn't render in a broken state. The parent
      // should be clearing the selection on its side too.
      ({ title, body } = noSelection());
    } else {
      const derivedText = labelForPattern(
        panel.row,
        panel.col,
        state.cols,
        state.letterPattern,
      );
      const override = state.letterOverrides[selectedLetterPanelId];
      title = "Letter";
      subtitle = `Panel ${override?.text ?? derivedText}`;
      body = (
        <LetterAnnoForm
          panelId={selectedLetterPanelId}
          override={override}
          derivedText={derivedText}
          globalLetters={state.globalStyle.letters}
          textRef={labelTextRef}
          dispatch={dispatch}
          commit={commit}
          {...(onEditGlobalLetterStyle !== undefined
            ? { onEditGlobalLetterStyle }
            : {})}
        />
      );
    }
  } else if (selectedAnno !== undefined) {
    title = ANNO_TITLES[selectedAnno.kind];
    body = (
      <>
        <AnnotationPropertiesForm
          anno={selectedAnno}
          dispatch={dispatch}
          commit={commit}
          image={imageOfPanel(state, selectedAnno.panelId)}
          textRef={labelTextRef}
        />
        {overviewOfMore()}
      </>
    );
  } else if (
    focusedPanel !== undefined &&
    focusedPanel.imageId !== undefined &&
    focusedPanel.transform !== undefined
  ) {
    const panelWithTransform: Panel & { transform: PanelTransform } = {
      ...focusedPanel,
      transform: focusedPanel.transform,
    };
    title = "Selected panel";
    const letterOverride = state.letterOverrides[focusedPanel.id];
    const letterOverrideText = letterOverride?.text;
    const where =
      letterOverrideText !== undefined
        ? `Panel ${letterOverrideText}`
        : `Row ${focusedPanel.row + 1}, col ${focusedPanel.col + 1}`;
    // Double-click-to-frame is otherwise undiscoverable; teach it while a panel
    // is merely selected.
    subtitle =
      framing === "possible"
        ? `${where} — double-click panel to pan & zoom`
        : where;
    const hiddenHere = state.annotations.filter(
      (a) => a.imageId === focusedPanel.imageId && outOfView.has(a.id),
    ).length;
    body = (
      <>
        <OutOfViewNote count={hiddenHere} />
        <PanelPropertiesForm
          panel={panelWithTransform}
          letterOverrideText={letterOverrideText}
          letterOverride={letterOverride}
          dispatch={dispatch}
          commit={commit}
          onCalibrate={onCalibrate}
          onCrop={onCrop}
        />
      </>
    );
  } else if (focusedPanel !== undefined) {
    // Empty panel — no image, no transform. Hide / Delete live here.
    const isHidden = focusedPanel.hidden === true;
    title = "Selected panel";
    subtitle = `Row ${focusedPanel.row + 1}, col ${focusedPanel.col + 1} — empty${
      isHidden ? " (hidden)" : ""
    }`;
    body = (
      <EmptyPanelForm
        hidden={isHidden}
        onToggleHidden={() => {
          dispatch(setPanelHidden(focusedPanel.id, !isHidden));
          commit.flush();
        }}
        onDelete={() => {
          dispatch(deletePanel(focusedPanel.id));
          commit.flush();
        }}
      />
    );
  } else {
    ({ title, body } = noSelection());
  }

  return (
    <aside
      data-testid="properties-panel"
      className="surface-sidebar-end"
      style={{
        width: 304,
        padding: 16,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div className="props-title-block">
        <h2 className="props-title">{title}</h2>
        {subtitle !== null && <div className="props-subtitle">{subtitle}</div>}
      </div>
      {body}
    </aside>
  );
}

function OutOfViewNote({ count }: { count: number }): JSX.Element | null {
  if (count === 0) return null;
  const text =
    count === 1
      ? "1 label is hidden, because its spot of the picture is cropped away or out of view."
      : `${count} labels are hidden, because their spots of the picture are cropped away or out of view.`;
  return <Note testId="labels-out-of-view">{text}</Note>;
}

function Note({
  testId,
  children,
}: {
  testId: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <p
      data-testid={testId}
      style={{
        margin: 0,
        fontSize: 12,
        color: "var(--c-text-muted)",
        lineHeight: 1.4,
      }}
    >
      {children}
    </p>
  );
}

/**
 * First-run card shown in the properties panel while the figure is empty.
 * Three one-line steps plus the left panel's two buttons, so a first-time user
 * has an obvious next action without hunting the sidebar.
 */
function GettingStarted({
  onOpenFolder,
  onAddImages,
}: {
  onOpenFolder: (() => void) | undefined;
  onAddImages: (() => void) | undefined;
}): JSX.Element {
  const steps = [
    "Open the folder with your images.",
    "Drag or click them into panels.",
    "Export your figure.",
  ];
  return (
    <div
      data-testid="getting-started"
      style={{ display: "flex", flexDirection: "column", gap: 14 }}
    >
      <ol
        style={{
          margin: 0,
          paddingLeft: 20,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          fontSize: 13,
          color: "var(--c-text-muted)",
          lineHeight: 1.4,
        }}
      >
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {onOpenFolder !== undefined && (
        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenFolder}
          style={{ width: "100%", padding: "7px 10px" }}
        >
          Open folder…
        </button>
      )}
      {onAddImages !== undefined && (
        <button
          type="button"
          className="btn"
          onClick={onAddImages}
          style={{ width: "100%", padding: "7px 10px" }}
        >
          Add images…
        </button>
      )}
    </div>
  );
}
