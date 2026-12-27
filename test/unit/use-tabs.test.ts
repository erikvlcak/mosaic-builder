// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useTabs,
  type DocumentHandle,
  type LoadedProject,
  type UseTabsDeps,
} from "../../src/renderer/tabs/useTabs";
import type { DiscardChoice, LoadProjectResult } from "../../src/preload/api";
import { NO_FOLDERS, type FolderSet } from "../../src/renderer/model/folders";

function loaded(filePath: string): LoadedProject {
  return {
    ok: true,
    filePath,
    version: "v1",
    file: {} as LoadedProject["file"],
    images: [],
    missing: [],
    folders: [],
  };
}

function setup(
  opts: {
    choices?: DiscardChoice[];
    load?: LoadProjectResult;
    reload?: boolean;
    lastOpenFolders?: () => FolderSet;
  } = {},
) {
  const choices = [...(opts.choices ?? [])];
  const api = {
    confirmDiscard: vi.fn((_name: string) =>
      Promise.resolve(choices.shift() ?? "cancel"),
    ),
    confirmReload: vi.fn((_name: string, _dirty: boolean) =>
      Promise.resolve(opts.reload ?? false),
    ),
    loadProject: vi.fn(() =>
      Promise.resolve(
        opts.load ?? ({ ok: false, reason: "canceled" } as const),
      ),
    ),
    syncTabs: vi.fn(),
    requestClose: vi.fn(),
  } satisfies UseTabsDeps["api"];
  let n = 0;
  const deps: UseTabsDeps = {
    api,
    pushToast: vi.fn(),
    lastOpenFolders: opts.lastOpenFolders ?? (() => NO_FOLDERS),
    newId: () => `t${++n}`,
  };
  const hook = renderHook(() => useTabs(deps));
  /** With unsaved changes until `save` succeeds; `edit` makes new ones. */
  const handle = (save = true) => {
    let dirty = true;
    return {
      handleMenuEvent: vi.fn(),
      save: vi.fn(() => {
        dirty = !save;
        return Promise.resolve(save);
      }),
      isDirty: () => dirty,
      fileVersion: () => "v1",
      applyLoaded: vi.fn(),
      openFolder: vi.fn(),
      takesFiles: () => true,
      dropFiles: vi.fn(),
      pictures: () => [],
      edit: () => (dirty = true),
    } satisfies DocumentHandle & { edit: () => void };
  };
  return { api, hook, handle, pushToast: deps.pushToast };
}

describe("useTabs", () => {
  it("starts with one Untitled tab; New adds Untitled 2 and makes it active (B11)", () => {
    const { hook } = setup();
    expect(hook.result.current.activeTitle).toBe("Untitled");
    act(() => hook.result.current.newTab());
    expect(hook.result.current.infos).toHaveLength(2);
    expect(hook.result.current.activeId).toBe("t2");
    expect(hook.result.current.activeTitle).toBe("Untitled 2");
  });

  it("has changed its tabs when a command returns, because the next can come at once", async () => {
    // Without `act`, which would render in between.
    const { hook } = setup({ choices: ["discard"] });
    const active = () => hook.result.current.activeId;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    try {
      hook.result.current.newTab();
      expect(active()).toBe("t2");
      hook.result.current.cycle(1);
      expect(active()).toBe("t1");
      hook.result.current.select("t2");
      expect(active()).toBe("t2");
      await hook.result.current.closeTab("t2");
      expect(active()).toBe("t1");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Open switches to a tab that has the file, loads into an untouched tab, else adds a tab (B12)", async () => {
    const { hook, handle } = setup({ load: loaded("/figs/a.mosaic") });
    const h1 = handle();
    act(() => {
      hook.result.current.register("t1", h1);
      hook.result.current.reportMeta("t1", {
        path: null,
        dirty: false,
        untouched: true,
        canUndo: false,
        canRedo: false,
      });
    });
    await act(() => hook.result.current.open());
    expect(h1.applyLoaded).toHaveBeenCalledTimes(1);
    expect(hook.result.current.infos).toHaveLength(1);

    act(() => {
      hook.result.current.reportMeta("t1", {
        path: "/figs/a.mosaic",
        dirty: false,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
      hook.result.current.newTab();
    });
    expect(hook.result.current.activeId).toBe("t2");
    await act(() => hook.result.current.open());
    expect(hook.result.current.activeId).toBe("t1");
    expect(hook.result.current.infos).toHaveLength(2);
    expect(h1.applyLoaded).toHaveBeenCalledTimes(1);

    act(() =>
      hook.result.current.reportMeta("t1", {
        path: "/figs/b.mosaic",
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      }),
    );
    await act(() => hook.result.current.open());
    expect(hook.result.current.infos).toHaveLength(3);
    expect(hook.result.current.activeTitle).toBe("a.mosaic");
    expect(hook.result.current.entries[2]!.initialLoad?.filePath).toBe(
      "/figs/a.mosaic",
    );
  });

  it("closing an unsaved tab asks first: Cancel keeps it, Don't Save closes it; the last tab leaves a fresh Untitled (B13)", async () => {
    const { api, hook, handle } = setup({ choices: ["cancel", "discard"] });
    act(() => {
      hook.result.current.register("t1", handle());
      hook.result.current.reportMeta("t1", {
        path: null,
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
    });
    expect(await act(() => hook.result.current.closeTab("t1"))).toBe(false);
    expect(api.confirmDiscard).toHaveBeenLastCalledWith("Untitled");
    expect(hook.result.current.infos.map((t) => t.id)).toEqual(["t1"]);
    expect(await act(() => hook.result.current.closeTab("t1"))).toBe(true);
    expect(hook.result.current.infos.map((t) => t.id)).toEqual(["t2"]);
    expect(hook.result.current.activeTitle).toBe("Untitled");
  });

  it("Save in the close prompt saves first and keeps the tab when the save fails (B13)", async () => {
    const { hook, handle } = setup({ choices: ["save", "save"] });
    const failing = handle(false);
    act(() => {
      hook.result.current.newTab();
      hook.result.current.register("t2", failing);
      hook.result.current.reportMeta("t2", {
        path: null,
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
    });
    expect(await act(() => hook.result.current.closeTab("t2"))).toBe(false);
    expect(failing.save).toHaveBeenCalledTimes(1);
    const ok = handle(true);
    act(() => hook.result.current.register("t2", ok));
    expect(await act(() => hook.result.current.closeTab("t2"))).toBe(true);
    expect(hook.result.current.infos.map((t) => t.id)).toEqual(["t1"]);
    expect(hook.result.current.activeId).toBe("t1");
  });

  it("closing the window asks about each unsaved tab in turn; Cancel on the second keeps both (B14)", async () => {
    const { api, hook, handle } = setup({ choices: ["save", "cancel"] });
    const h1 = handle();
    const h2 = handle();
    act(() => {
      hook.result.current.newTab();
      hook.result.current.register("t1", h1);
      hook.result.current.register("t2", h2);
      hook.result.current.reportMeta("t1", {
        path: "/a.mosaic",
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
      hook.result.current.reportMeta("t2", {
        path: null,
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
    });
    await act(() => hook.result.current.closeWindow());
    expect(api.confirmDiscard.mock.calls.map((c) => c[0])).toEqual([
      "a.mosaic",
      "Untitled 2",
    ]);
    expect(h1.save).toHaveBeenCalledTimes(1);
    expect(api.requestClose).not.toHaveBeenCalled();
    expect(hook.result.current.infos).toHaveLength(2);
    expect(hook.result.current.activeId).toBe("t2");
  });

  it("closing the window closes once every unsaved tab is saved or discarded (B14)", async () => {
    const { api, hook, handle } = setup({ choices: ["discard", "save"] });
    act(() => {
      hook.result.current.newTab();
      hook.result.current.register("t1", handle());
      hook.result.current.register("t2", handle());
      hook.result.current.reportMeta("t1", {
        path: null,
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
      hook.result.current.reportMeta("t2", {
        path: null,
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
    });
    await act(() => hook.result.current.closeWindow());
    expect(api.requestClose).toHaveBeenCalledTimes(1);
  });

  describe("an edit made while a tab is being saved", () => {
    /** Two unsaved tabs. The first one is edited when `during` is saved. */
    function editedWhileSaving(during: 1 | 2, choices: DiscardChoice[]) {
      const all = setup({ choices });
      const h1 = all.handle();
      const h2 = all.handle();
      const saved = during === 1 ? h1 : h2;
      saved.save.mockImplementationOnce(async () => {
        if (during === 2) h2.isDirty = () => false;
        await Promise.resolve();
        h1.edit();
        return true;
      });
      const meta = {
        path: null,
        dirty: true,
        untouched: false,
        canUndo: true,
        canRedo: false,
      };
      act(() => {
        all.hook.result.current.newTab();
        all.hook.result.current.register("t1", h1);
        all.hook.result.current.register("t2", h2);
        all.hook.result.current.reportMeta("t1", meta);
        all.hook.result.current.reportMeta("t2", meta);
      });
      return { ...all, h1 };
    }

    it("is asked about before the tab closes", async () => {
      const { api, hook, h1 } = editedWhileSaving(1, ["save", "cancel"]);
      expect(await act(() => hook.result.current.closeTab("t1"))).toBe(false);
      expect(api.confirmDiscard).toHaveBeenCalledTimes(2);
      expect(h1.save).toHaveBeenCalledOnce();
      expect(hook.result.current.infos).toHaveLength(2);
    });

    it("is asked about before the window closes, in an earlier tab too", async () => {
      const { api, hook, h1 } = editedWhileSaving(2, ["save", "save", "save"]);
      await act(() => hook.result.current.closeWindow());
      expect(api.confirmDiscard.mock.calls.map(([name]) => name)).toEqual([
        "Untitled",
        "Untitled 2",
        "Untitled",
      ]);
      expect(h1.save).toHaveBeenCalledTimes(2);
      expect(api.requestClose).toHaveBeenCalledOnce();
    });
  });

  describe("opening a file that a tab already has", () => {
    async function openAgain(version: string, reload: boolean) {
      const all = setup({
        load: { ...loaded("/figs/a.mosaic"), version },
        reload,
      });
      const h1 = all.handle();
      act(() => {
        all.hook.result.current.register("t1", h1);
        all.hook.result.current.reportMeta("t1", {
          path: "/figs/a.mosaic",
          dirty: true,
          untouched: false,
          canUndo: false,
          canRedo: false,
        });
      });
      await act(() => all.hook.result.current.open());
      return { ...all, h1 };
    }

    it("asks nothing while the file is the one of the tab", async () => {
      const { api, h1 } = await openAgain("v1", true);
      expect(api.confirmReload).not.toHaveBeenCalled();
      expect(h1.applyLoaded).not.toHaveBeenCalled();
    });

    it("offers a newer version, and loads it into the tab", async () => {
      const { api, hook, h1 } = await openAgain("v2", true);
      expect(api.confirmReload).toHaveBeenCalledWith("a.mosaic", true);
      expect(h1.applyLoaded).toHaveBeenCalledOnce();
      expect(hook.result.current.infos).toHaveLength(1);
    });

    it("keeps the tab as it is when the user says no", async () => {
      const { h1 } = await openAgain("v2", false);
      expect(h1.applyLoaded).not.toHaveBeenCalled();
    });
  });

  it("lists the pictures of all tabs, its own included", () => {
    const { hook, handle } = setup();
    act(() => hook.result.current.newTab());
    const h1 = { ...handle(), pictures: () => ["/a.tif"] };
    const h2 = { ...handle(), pictures: () => ["/a.tif", "/b.tif"] };
    act(() => {
      hook.result.current.register("t1", h1);
      hook.result.current.register("t2", h2);
    });
    expect(hook.result.current.picturesInUse()).toEqual(["/a.tif", "/b.tif"]);
    act(() => hook.result.current.register("t2", null));
    expect(hook.result.current.picturesInUse()).toEqual(["/a.tif"]);
  });

  it("lists the files of the other tabs", () => {
    const { hook } = setup();
    act(() => {
      hook.result.current.newTab();
      hook.result.current.newTab();
      hook.result.current.reportMeta("t1", {
        path: "/a.mosaic",
        dirty: false,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
      hook.result.current.reportMeta("t2", {
        path: "/b.mosaic",
        dirty: false,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
    });
    expect(hook.result.current.pathsOfOthers("t1")).toEqual(["/b.mosaic"]);
  });

  const CLEAN = { dirty: false, canUndo: false, canRedo: false };

  it("tells main when a tab gets something to undo", () => {
    const { api, hook } = setup();
    const meta = { path: null, dirty: true, untouched: false };
    for (const canUndo of [false, true]) {
      act(() =>
        hook.result.current.reportMeta("t1", {
          ...meta,
          canUndo,
          canRedo: false,
        }),
      );
      expect(api.syncTabs).toHaveBeenLastCalledWith(
        [expect.objectContaining({ id: "t1", canUndo, canRedo: false })],
        "t1",
      );
    }
  });

  it("cycles through the tabs and keeps main's tab list current (B16)", () => {
    const { api, hook } = setup();
    act(() => {
      hook.result.current.newTab();
      hook.result.current.newTab();
    });
    act(() => hook.result.current.cycle(1));
    expect(hook.result.current.activeId).toBe("t1");
    act(() => hook.result.current.cycle(-1));
    expect(hook.result.current.activeId).toBe("t3");
    act(() => hook.result.current.select("t2"));
    expect(api.syncTabs).toHaveBeenLastCalledWith(
      [
        { id: "t1", title: "Untitled", ...CLEAN },
        { id: "t2", title: "Untitled 2", ...CLEAN },
        { id: "t3", title: "Untitled 3", ...CLEAN },
      ],
      "t2",
    );
  });

  it("says that a tab is still being saved when something else is to be closed", async () => {
    const { api, hook, handle, pushToast } = setup({ choices: ["save"] });
    const slow = handle();
    let end = (_saved: boolean): void => {};
    slow.save.mockReturnValueOnce(new Promise((resolve) => (end = resolve)));
    act(() => {
      hook.result.current.newTab();
      hook.result.current.register("t1", slow);
      hook.result.current.reportMeta("t1", {
        path: "/a.mosaic",
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
    });
    let closing: Promise<boolean> = Promise.resolve(true);
    await act(async () => {
      closing = hook.result.current.closeTab("t1");
      await Promise.resolve();
    });
    await act(() => hook.result.current.closeTab("t2"));
    await act(() => hook.result.current.closeOthers("t2"));
    await act(() => hook.result.current.closeWindow());
    expect(pushToast).toHaveBeenCalledTimes(3);
    expect(pushToast).toHaveBeenCalledWith({
      kind: "info",
      message: "a.mosaic is still being saved. Try again in a moment.",
    });
    expect(api.requestClose).not.toHaveBeenCalled();

    await act(async () => {
      end(false);
      expect(await closing).toBe(false);
    });
    expect(await act(() => hook.result.current.closeTab("t2"))).toBe(true);
  });

  it("a second close while a prompt is open starts no second sequence (B14)", async () => {
    const { api, hook, handle } = setup({ choices: ["discard"] });
    act(() => {
      hook.result.current.register("t1", handle());
      hook.result.current.reportMeta("t1", {
        path: null,
        dirty: true,
        untouched: false,
        canUndo: false,
        canRedo: false,
      });
    });
    await act(() =>
      Promise.all([
        hook.result.current.closeWindow(),
        hook.result.current.closeWindow(),
      ]),
    );
    expect(api.confirmDiscard).toHaveBeenCalledTimes(1);
    expect(api.requestClose).toHaveBeenCalledTimes(1);
  });

  it("starts a new figure with the folders open last, and a project with none of them (file tree, B8, B-keep8)", async () => {
    const last = { open: ["/last"], expanded: [] };
    const own = { open: ["/pics"], expanded: ["/pics", "/pics/sub"] };
    let lastOpen: FolderSet = last;
    const { hook } = setup({
      lastOpenFolders: () => lastOpen,
      load: loaded("/figs/a.mosaic"),
    });
    const initial = () => hook.result.current.entries.at(-1)!.initialFolders;
    expect(initial()).toEqual(last);

    lastOpen = own;
    act(() => hook.result.current.newTab());
    expect(initial()).toEqual(own);

    act(() =>
      hook.result.current.reportMeta("t2", {
        path: "/figs/b.mosaic",
        dirty: false,
        untouched: false,
        canUndo: false,
        canRedo: false,
      }),
    );
    await act(() => hook.result.current.open());
    expect(initial()).toEqual(NO_FOLDERS);

    // The blank tab that takes the last one's place.
    lastOpen = last;
    await act(() => hook.result.current.closeOthers("t1"));
    await act(() => hook.result.current.closeTab("t1"));
    expect(hook.result.current.infos.map((t) => t.id)).toEqual(["t4"]);
    expect(initial()).toEqual(last);
  });

  it("menu events go to the active tab's handle (B15)", () => {
    const { hook, handle } = setup();
    const h1 = handle();
    const h2 = handle();
    act(() => {
      hook.result.current.newTab();
      hook.result.current.register("t1", h1);
      hook.result.current.register("t2", h2);
    });
    expect(hook.result.current.activeHandle()).toBe(h2);
    act(() => hook.result.current.select("t1"));
    expect(hook.result.current.activeHandle()).toBe(h1);
  });

  describe("closing the other tabs", () => {
    /** Four tabs, t2 without changes, and prompts answered one by one. */
    function setupFour() {
      const { api, hook } = setup();
      const answers: ((choice: DiscardChoice) => void)[] = [];
      api.confirmDiscard.mockImplementation(
        () => new Promise((done) => answers.push(done)),
      );
      act(() => {
        for (let i = 0; i < 3; i++) hook.result.current.newTab();
        for (const id of ["t1", "t3", "t4"]) {
          hook.result.current.reportMeta(id, {
            path: `/${id}.mosaic`,
            dirty: true,
            untouched: false,
            canUndo: false,
            canRedo: false,
          });
        }
      });
      return {
        api,
        tabs: () => hook.result.current,
        ids: () => hook.result.current.infos.map((t) => t.id),
        asked: () => api.confirmDiscard.mock.calls.map(([name]) => name),
        answer: (choice: DiscardChoice) =>
          act(() => Promise.resolve(answers.shift()!(choice))),
      };
    }

    it("shows each unsaved tab while it asks, and leaves the clicked one active", async () => {
      const { tabs, ids, asked, answer } = setupFour();
      act(() => void tabs().closeOthers("t3"));
      expect([asked(), tabs().activeId]).toEqual([["t1.mosaic"], "t1"]);
      await answer("discard");
      expect([asked(), tabs().activeId]).toEqual([
        ["t1.mosaic", "t4.mosaic"],
        "t4",
      ]);
      await answer("discard");
      expect([ids(), tabs().activeId]).toEqual([["t3"], "t3"]);
    });

    it("stops at Cancel, which keeps that tab and the ones after it", async () => {
      const { tabs, ids, asked, answer } = setupFour();
      act(() => void tabs().closeOthers("t2"));
      await answer("discard");
      await answer("cancel");
      expect(asked()).toEqual(["t1.mosaic", "t3.mosaic"]);
      expect([ids(), tabs().activeId]).toEqual([["t2", "t3", "t4"], "t3"]);
    });

    it("starts nothing while another prompt is open", async () => {
      const { tabs, ids, asked, answer } = setupFour();
      act(() => void tabs().closeTab("t4"));
      act(() => void tabs().closeOthers("t2"));
      expect([asked(), tabs().activeId]).toEqual([["t4.mosaic"], "t4"]);
      await answer("cancel");
      expect(asked()).toHaveLength(1);
      expect(ids()).toHaveLength(4);
    });
  });
});
