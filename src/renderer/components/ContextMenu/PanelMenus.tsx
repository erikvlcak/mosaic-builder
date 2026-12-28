import {
  deletePanel,
  flipPanelH,
  flipPanelV,
  resetPanelCrop,
  resetPanelTransform,
  restorePanelAt,
  rotatePanel90,
  setPanelFit,
  setPanelHidden,
  unplacePanel,
} from "../../model/figure-actions";
import { canMergeSelection } from "../../model/merge";
import {
  DEFAULT_TRANSFORM,
  shownFlips,
  type Panel,
  type PanelTransform,
} from "../../model/panels";
import { GLYPHS } from "../../platform/shortcuts";
import type { MenuEnv } from "./DocumentMenu";
import { MenuButton, MenuDivider, MenuItem, MenuRow } from "./menu-items";

const STRETCH_TITLE =
  "Stretch — ignore aspect ratio. A scale bar then holds only for horizontal distances.";

const FITS = [
  ["Fit", "contain"],
  ["Fill", "cover"],
  ["Stretch", "stretch"],
] as const;

interface PanelMenuProps {
  panelId: string;
  /** Where Add puts things, in figure px. */
  fx: number;
  fy: number;
  env: MenuEnv;
}

/** Right-click menu, design D11. */
export function ImageMenu({
  panelId,
  fx,
  fy,
  env,
}: PanelMenuProps): JSX.Element | null {
  const { state, dispatch } = env;
  const panel = state.panels.find((p) => p.id === panelId);
  const image = state.pool.find((item) => item.id === panel?.imageId);
  if (panel?.transform === undefined || image === undefined) return null;
  const t = panel.transform;
  const hasPicture = env.hasPicture(image.id);

  return (
    <>
      <MenuRow>
        <MenuButton
          label="Rotate 90°"
          shortcut="R"
          onPress={() => dispatch(rotatePanel90(panelId))}
        />
        <MenuButton
          label="Flip H"
          shortcut="H"
          pressed={shownFlips(t).h}
          onPress={() => dispatch(flipPanelH(panelId))}
        />
        <MenuButton
          label="Flip V"
          shortcut="V"
          pressed={shownFlips(t).v}
          onPress={() => dispatch(flipPanelV(panelId))}
        />
        <MenuButton
          label="Reset"
          shortcut="0"
          title="Reset framing, rotation, flips, fit and crop"
          disabled={!hasTransform(t)}
          onPress={() => dispatch(resetPanelTransform(panelId))}
        />
      </MenuRow>
      <MenuRow>
        {FITS.map(([label, fit]) => (
          <MenuButton
            key={fit}
            label={label}
            pressed={t.fit === fit}
            isChoice
            {...(fit === "stretch" ? { title: STRETCH_TITLE } : {})}
            onPress={() => dispatch(setPanelFit(panelId, fit))}
          />
        ))}
      </MenuRow>
      <MenuDivider />
      {env.framedPanelId === panelId ? (
        <MenuItem
          label="Done framing"
          shortcut="Esc"
          onSelect={env.onDoneFraming}
        />
      ) : (
        <MenuItem
          label="Adjust framing"
          shortcut="Enter"
          disabled={!env.canFrame(panelId)}
          onSelect={() => env.onFrame(panelId)}
        />
      )}
      <MenuItem
        label="Crop…"
        disabled={!hasPicture}
        onSelect={() => env.onCrop(panelId)}
      />
      {t.crop !== undefined && (
        <MenuItem
          label="Reset crop"
          onSelect={() => dispatch(resetPanelCrop(panelId))}
        />
      )}
      <MenuDivider />
      <MenuRow label="Add">
        <AddTextAndSymbol fx={fx} fy={fy} env={env} />
        <MenuButton
          label="Scale bar"
          closes
          disabled={image.calibration === undefined && !hasPicture}
          onPress={() => env.onAddScaleBar(panelId)}
        />
      </MenuRow>
      <MenuItem
        label="Calibrate scale…"
        disabled={!hasPicture}
        onSelect={() => env.onCalibrate(image.id)}
      />
      <MenuDivider />
      <MergeItems panel={panel} env={env} />
      <MenuItem
        label="Remove from panel"
        shortcut={GLYPHS.del}
        danger
        onSelect={() => dispatch(unplacePanel(panelId))}
      />
    </>
  );
}

/** Right-click menu, design D12. */
export function EmptyPanelMenu({
  panelId,
  fx,
  fy,
  env,
}: PanelMenuProps): JSX.Element | null {
  const { state, dispatch } = env;
  const panel = state.panels.find((p) => p.id === panelId);
  if (panel === undefined) return null;
  return (
    <>
      <MenuItem
        label="Browse for image…"
        onSelect={() => env.onBrowse(panelId)}
      />
      <MenuRow label="Add">
        <AddTextAndSymbol fx={fx} fy={fy} env={env} />
      </MenuRow>
      <MenuDivider />
      <MergeItems panel={panel} env={env} />
      <MenuItem
        label="Hide panel"
        title="In exports an empty panel is a gray box, and a hidden one leaves its place blank."
        onSelect={() => dispatch(setPanelHidden(panelId, true))}
      />
      <DeletePanel panelId={panelId} dispatch={dispatch} />
    </>
  );
}

export function HiddenPanelMenu({
  panelId,
  dispatch,
}: Pick<PanelMenuProps, "panelId"> & Pick<MenuEnv, "dispatch">): JSX.Element {
  return (
    <>
      <MenuItem
        label="Show panel"
        onSelect={() => dispatch(setPanelHidden(panelId, false))}
      />
      <DeletePanel panelId={panelId} dispatch={dispatch} />
    </>
  );
}

export function GapMenu({
  row,
  col,
  dispatch,
}: { row: number; col: number } & Pick<MenuEnv, "dispatch">): JSX.Element {
  return (
    <MenuItem
      label="Restore panel"
      onSelect={() => dispatch(restorePanelAt(row, col))}
    />
  );
}

/** Without a key: Delete doesn't delete an empty panel. */
function DeletePanel({
  panelId,
  dispatch,
}: Pick<PanelMenuProps, "panelId"> & Pick<MenuEnv, "dispatch">): JSX.Element {
  return (
    <MenuItem
      label="Delete panel"
      danger
      onSelect={() => dispatch(deletePanel(panelId))}
    />
  );
}

function AddTextAndSymbol({
  fx,
  fy,
  env,
}: Omit<PanelMenuProps, "panelId">): JSX.Element {
  return (
    <>
      <MenuButton label="Text" closes onPress={() => env.onAddText(fx, fy)} />
      <MenuButton
        label="Symbol"
        closes
        onPress={() => env.onAddSymbol(fx, fy)}
      />
    </>
  );
}

function MergeItems({
  panel,
  env,
}: {
  panel: Panel;
  env: MenuEnv;
}): JSX.Element {
  const cells = env.mergeSelection;
  // The marks can be on other panels than this one, and Merge is about them.
  const isMarked = cells.some(
    ({ row, col }) => row === panel.row && col === panel.col,
  );
  return (
    <>
      {isMarked && cells.length > 1 && (
        <MenuItem
          label={`Merge ${cells.length} panels`}
          shortcut="M"
          disabled={!canMergeSelection(env.state.panels, cells).ok}
          onSelect={env.onMerge}
        />
      )}
      {(panel.rowSpan > 1 || panel.colSpan > 1) && (
        <MenuItem
          label="Unmerge"
          shortcut="U"
          onSelect={() => env.onUnmerge(panel.id)}
        />
      )}
    </>
  );
}

/** Whether Reset would change anything: it goes back to the default. */
function hasTransform(t: PanelTransform): boolean {
  const { crop, ...rest } = t;
  const keys = Object.keys(rest) as (keyof typeof rest)[];
  return (
    crop !== undefined ||
    keys.some((key) => rest[key] !== DEFAULT_TRANSFORM[key])
  );
}
