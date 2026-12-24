import { describe, expect, it, vi } from "vitest";
import type { FigureState } from "../../src/renderer/model/figure-state";

/** The model as a new launch of the app has it, with its first, empty tab. */
async function launch() {
  vi.resetModules();
  const state = await import("../../src/renderer/model/figure-state");
  const actions = await import("../../src/renderer/model/figure-actions");
  return { ...state, ...actions, firstTab: state.initialFigureState() };
}
type App = Awaited<ReturnType<typeof launch>>;
type Edit = (app: App, s: FigureState, row: number) => FigureState;

const mergeRow: Edit = (app, s, row) =>
  app.figureReducer(
    s,
    app.mergeCells([
      { row, col: 0 },
      { row, col: 1 },
    ]),
  );
const EDITS: [string, Edit][] = [
  ["merge", mergeRow],
  [
    "unmerge",
    (app, s, row) => {
      const merged = mergeRow(app, s, row);
      const host = merged.panels.find((p) => p.row === row)!;
      return app.figureReducer(merged, app.unmergePanelAction(host.id));
    },
  ],
  [
    "new row",
    (app, s) => app.figureReducer(s, app.resizeGrid(s.rows + 1, s.cols)),
  ],
  [
    "restored panel",
    (app, s, row) => {
      const { id } = s.panels.find((p) => p.row === row)!;
      const deleted = app.figureReducer(s, app.deletePanel(id));
      return app.figureReducer(deleted, app.restorePanelAt(row, 0));
    },
  ],
];

describe("a figure opened after the app was started again", () => {
  it.each(EDITS)("gets no panel id twice from a %s", async (_name, edit) => {
    const first = await launch();
    const saved = edit(first, first.firstTab, 0);
    const second = await launch();
    const ids = edit(second, saved, 1).panels.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
