// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { MosaicApi, SaveProjectResult } from "../../src/preload/api";
import { App } from "../../src/renderer/App";
import { initialFigureState } from "../../src/renderer/model/figure-state";
import { projectOf, settled, stubApi, stubBrowser } from "../helpers/app";

const saveProject = vi.fn<MosaicApi["saveProject"]>();
const confirmDiscard = vi.fn<MosaicApi["confirmDiscard"]>();
const requestClose = vi.fn();
/** Ends the oldest save that is still running. */
let finish: ((result: SaveProjectResult) => void)[];
let send: ReturnType<typeof stubApi>;

const FIRST_SAVED = "2026-05-02T10:00:00Z";

stubBrowser();

beforeEach(async () => {
  finish = [];
  saveProject
    .mockReset()
    .mockImplementation(() => new Promise((done) => finish.push(done)));
  confirmDiscard.mockReset().mockResolvedValue("save");
  requestClose.mockReset();
  send = stubApi({
    saveProject,
    confirmDiscard,
    requestClose,
    loadProject: () => {
      const project = projectOf(initialFigureState(), "/figs/old.mosaic");
      const file = { ...project.file, createdAt: FIRST_SAVED };
      return Promise.resolve({ ...project, file });
    },
  });
  render(<App />);
  await send("menu:open");
});

function setRows(count: number): void {
  const field = screen.getByRole("spinbutton", { name: "Rows" });
  fireEvent.change(field, { target: { value: String(count) } });
  fireEvent.keyDown(field, { key: "Enter" });
}
async function saved(filePath: string, version: string): Promise<void> {
  act(() => finish.shift()!({ ok: true, filePath, version }));
  await settled();
}
const sent = () =>
  saveProject.mock.calls.map(([{ file, filePath, version }]) => ({
    rows: file.state.rows,
    filePath,
    version,
  }));
const tabNames = () => screen.getAllByRole("tab").map((t) => t.textContent);

describe("a save while another one is running", () => {
  it("waits, then goes to the file that Save As has made", async () => {
    setRows(4);
    await send("menu:save-as");
    setRows(5);
    await send("menu:save");
    expect(sent()).toEqual([
      { rows: 4, filePath: undefined, version: undefined },
    ]);
    await saved("/figs/new.mosaic", "v2");
    expect(sent()[1]).toEqual({
      rows: 5,
      filePath: "/figs/new.mosaic",
      version: "v2",
    });
    await saved("/figs/new.mosaic", "v3");
    expect(tabNames()).toEqual(["new.mosaic"]);
  });

  it("goes on after one that failed", async () => {
    await send("menu:save");
    await send("menu:save");
    act(() => finish.shift()!({ ok: false, reason: "write-failed" }));
    await settled();
    expect(sent()[1]).toMatchObject({
      filePath: "/figs/old.mosaic",
      version: "v1",
    });
  });
});

it("asks again about an edit made while the closing tab was saved", async () => {
  setRows(4);
  await send("menu:close-tab");
  setRows(8);
  confirmDiscard.mockResolvedValue("cancel");
  await saved("/figs/old.mosaic", "v2");
  expect(confirmDiscard).toHaveBeenCalledTimes(2);
  expect(tabNames()).toEqual(["old.mosaic•"]);
});

it("keeps the time a project was first saved", async () => {
  const created = (call: number) =>
    saveProject.mock.calls[call]![0].file.createdAt;
  await send("menu:save");
  expect(created(0)).toBe(FIRST_SAVED);
  await saved("/figs/old.mosaic", "v2");
  await send("menu:new");
  await send("menu:save");
  await saved("/figs/new.mosaic", "v1");
  await settled();
  await send("menu:save");
  expect(created(2)).toBe(created(1));
});

it("names the files of the other tabs", async () => {
  await send("menu:new");
  await send("menu:save-as");
  expect(saveProject.mock.calls[0]![0].openElsewhere).toEqual([
    "/figs/old.mosaic",
  ]);
});
