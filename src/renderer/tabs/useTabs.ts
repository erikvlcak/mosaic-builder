import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
  LoadProjectResult,
  MenuEvent,
  MosaicApi,
} from "../../preload/api";
import type { Toast } from "../hooks/useToasts";
import { NO_FOLDERS, type FolderSet } from "../model/folders";
import {
  activeAfterClose,
  neighbourTabId,
  nextUntitledN,
  resolveOpenTarget,
  tabTitle,
  type TabInfo,
} from "./tab-model";

export type LoadedProject = Extract<LoadProjectResult, { ok: true }>;

/** A tab as the shell creates it; the rest comes from its document. */
export interface TabEntry {
  id: string;
  untitledN: number;
  /** A project to load once the document mounts (Open into a new tab). */
  initialLoad: LoadedProject | null;
  /** The file tree of a new figure; a loaded project brings its own. */
  initialFolders: FolderSet;
}

/** What a document reports up whenever it changes. */
export interface DocumentMeta {
  path: string | null;
  dirty: boolean;
  untouched: boolean;
  /** For the Edit menu. */
  canUndo: boolean;
  canRedo: boolean;
}

/** What the shell may ask of a mounted document. */
export interface DocumentHandle {
  /** Document-level menu events (save, export, undo, zoom, …). */
  handleMenuEvent: (ev: MenuEvent) => void;
  /** Resolves false when the save was cancelled or failed. */
  save: () => Promise<boolean>;
  /** Now. What `reportMeta` brings is one render behind. */
  isDirty: () => boolean;
  /** What the tab's file held when it was last read or written. */
  fileVersion: () => string | null;
  applyLoaded: (r: LoadedProject) => void;
  openFolder: (folder: string) => void;
  /** False behind an open window. */
  takesFiles: () => boolean;
  /** Files and folders from another app that were dropped on no panel. */
  dropFiles: (files: readonly File[]) => void;
  /** The files of its images. */
  pictures: () => string[];
}

export interface UseTabsDeps {
  api: Pick<
    MosaicApi,
    | "confirmDiscard"
    | "confirmReload"
    | "loadProject"
    | "syncTabs"
    | "requestClose"
  >;
  pushToast: (t: Omit<Toast, "id">) => void;
  /**
   * What a new figure starts with (file tree, D11): the folders of the active
   * tab, or of the last one that had some.
   */
  lastOpenFolders: () => FolderSet;
  newId?: () => string;
}

export interface Tabs {
  infos: readonly TabInfo[];
  entries: readonly TabEntry[];
  activeId: string;
  activeTitle: string;
  register: (id: string, handle: DocumentHandle | null) => void;
  reportMeta: (id: string, meta: DocumentMeta) => void;
  activeHandle: () => DocumentHandle | undefined;
  handleOf: (id: string) => DocumentHandle | undefined;
  /** The project files that the other tabs have. */
  pathsOfOthers: (id: string) => string[];
  /** The files of all tabs' images, each once. */
  picturesInUse: () => string[];
  newTab: () => void;
  select: (id: string) => void;
  cycle: (dir: 1 | -1) => void;
  /** Resolves false when the user cancelled or the save failed. */
  closeTab: (id: string) => Promise<boolean>;
  /** Leaves only this tab, unless a prompt is cancelled or a save fails. */
  closeOthers: (id: string) => Promise<void>;
  open: () => Promise<void>;
  /** The window-close sequence: ask about each unsaved tab in turn. */
  closeWindow: () => Promise<void>;
}

interface TabsState {
  entries: TabEntry[];
  activeId: string;
}

function freshMeta(entry: TabEntry): DocumentMeta {
  return {
    path: entry.initialLoad?.filePath ?? null,
    dirty: false,
    untouched: entry.initialLoad === null,
    canUndo: false,
    canRedo: false,
  };
}

function toInfos(
  entries: readonly TabEntry[],
  metas: ReadonlyMap<string, DocumentMeta>,
): TabInfo[] {
  return entries.map((e) => ({
    id: e.id,
    untitledN: e.untitledN,
    ...(metas.get(e.id) ?? freshMeta(e)),
  }));
}

/**
 * The shell's tab list and every tab-level command (design D12–D14, D17).
 * Documents register a handle and report their meta; the hook never reaches
 * into document state itself.
 */
export function useTabs({
  api,
  pushToast,
  lastOpenFolders,
  newId: newIdArg,
}: UseTabsDeps): Tabs {
  // Read once: a fresh default arrow each render would churn every callback.
  const newId = useRef(newIdArg ?? (() => crypto.randomUUID())).current;
  const [state, setState] = useState<TabsState>(() => {
    const first: TabEntry = {
      id: newId(),
      untitledN: 1,
      initialLoad: null,
      initialFolders: lastOpenFolders(),
    };
    return { entries: [first], activeId: first.id };
  });
  const [metas, setMetas] = useState<ReadonlyMap<string, DocumentMeta>>(
    () => new Map(),
  );
  const handles = useRef(new Map<string, DocumentHandle>());
  // One prompt sequence at a time: ⌘Q while a close prompt is open would
  // otherwise start a second loop and could call requestClose twice.
  const prompting = useRef(false);
  /** The name of the tab that is being saved in that sequence. */
  const saving = useRef<string | null>(null);

  const infos = useMemo(
    () => toInfos(state.entries, metas),
    [state.entries, metas],
  );
  // Async commands (close prompts, open) read the latest list, not the one
  // captured when they started.
  const live = useRef({ infos, activeId: state.activeId, metas });
  live.current = { infos, activeId: state.activeId, metas };

  useEffect(() => {
    api.syncTabs(
      infos.map((t) => ({
        id: t.id,
        title: tabTitle(t),
        dirty: t.dirty,
        canUndo: t.canUndo,
        canRedo: t.canRedo,
      })),
      state.activeId,
    );
  }, [api, infos, state.activeId]);

  const register = useCallback(
    (id: string, handle: DocumentHandle | null): void => {
      if (handle === null) handles.current.delete(id);
      else handles.current.set(id, handle);
    },
    [],
  );

  const reportMeta = useCallback((id: string, meta: DocumentMeta): void => {
    setMetas((prev) => {
      const cur = prev.get(id);
      if (
        cur !== undefined &&
        cur.path === meta.path &&
        cur.dirty === meta.dirty &&
        cur.untouched === meta.untouched &&
        cur.canUndo === meta.canUndo &&
        cur.canRedo === meta.canRedo
      ) {
        return prev;
      }
      const next = new Map(prev);
      next.set(id, meta);
      return next;
    });
  }, []);

  const activeHandle = useCallback(
    () => handles.current.get(live.current.activeId),
    [],
  );

  const handleOf = useCallback((id: string) => handles.current.get(id), []);

  const pathsOfOthers = useCallback(
    (id: string) =>
      live.current.infos.flatMap((t) =>
        t.id === id || t.path === null ? [] : [t.path],
      ),
    [],
  );

  const picturesInUse = useCallback(
    () => [
      ...new Set([...handles.current.values()].flatMap((h) => h.pictures())),
    ],
    [],
  );

  /**
   * At once: Save can come right after New, and would otherwise still find the
   * tab from before.
   */
  const changeTabs = useCallback(
    (change: (s: TabsState) => TabsState): void =>
      flushSync(() => setState(change)),
    [],
  );

  const addTab = useCallback(
    (initialLoad: LoadedProject | null, initialFolders: FolderSet): void => {
      const id = newId();
      // Numbered against `s`, not the render's list: two New commands in one
      // batch must not both become "Untitled 2".
      changeTabs((s) => {
        const untitledN = nextUntitledN(toInfos(s.entries, live.current.metas));
        return {
          entries: [
            ...s.entries,
            { id, untitledN, initialLoad, initialFolders },
          ],
          activeId: id,
        };
      });
    },
    [changeTabs, newId],
  );

  const newTab = useCallback(
    () => addTab(null, lastOpenFolders()),
    [addTab, lastOpenFolders],
  );

  const select = useCallback(
    (id: string): void => {
      changeTabs((s) =>
        s.activeId === id || !s.entries.some((e) => e.id === id)
          ? s
          : { ...s, activeId: id },
      );
    },
    [changeTabs],
  );

  const cycle = useCallback(
    (dir: 1 | -1): void => {
      changeTabs((s) => {
        const ids = s.entries.map((e) => e.id);
        const next = neighbourTabId(ids, s.activeId, dir);
        return next === s.activeId ? s : { ...s, activeId: next };
      });
    },
    [changeTabs],
  );

  const hasUnsaved = useCallback(
    (info: TabInfo) => handles.current.get(info.id)?.isDirty() ?? info.dirty,
    [],
  );

  /**
   * Save / Don't Save / Cancel for each unsaved tab of `ids` in turn; true when
   * they may all go. The user can edit a tab while one is being written, so it
   * looks again after each save.
   */
  const resolveUnsaved = useCallback(
    async (
      ids: readonly string[],
      onAsk: (id: string) => void = () => {},
    ): Promise<boolean> => {
      const discarded = new Set<string>();
      for (;;) {
        const info = live.current.infos.find(
          (t) => ids.includes(t.id) && !discarded.has(t.id) && hasUnsaved(t),
        );
        if (info === undefined) return true;
        onAsk(info.id);
        const choice = await api.confirmDiscard(tabTitle(info));
        if (choice === "cancel") return false;
        if (choice === "discard") discarded.add(info.id);
        else {
          saving.current = tabTitle(info);
          try {
            const isSaved = await handles.current.get(info.id)?.save();
            if (isSaved !== true) return false;
          } finally {
            saving.current = null;
          }
        }
      }
    },
    [api, hasUnsaved],
  );

  /** On a slow drive nothing else shows why closing does nothing. */
  const isPrompting = useCallback((): boolean => {
    if (saving.current !== null) {
      const message = `${saving.current} is still being saved. Try again in a moment.`;
      pushToast({ kind: "info", message });
    }
    return prompting.current;
  }, [pushToast]);

  const closeTab = useCallback(
    async (id: string): Promise<boolean> => {
      const info = live.current.infos.find((t) => t.id === id);
      if (info === undefined) return true;
      if (isPrompting()) return false;
      prompting.current = true;
      try {
        if (!(await resolveUnsaved([id]))) return false;
      } finally {
        prompting.current = false;
      }
      const initialFolders = lastOpenFolders();
      changeTabs((s) => {
        const ids = s.entries.map((e) => e.id);
        const nextActive = activeAfterClose(ids, id, s.activeId);
        if (nextActive === null) {
          // Closing the last tab leaves a fresh untitled one (B13).
          const fresh: TabEntry = {
            id: newId(),
            untitledN: 1,
            initialLoad: null,
            initialFolders,
          };
          return { entries: [fresh], activeId: fresh.id };
        }
        return {
          entries: s.entries.filter((e) => e.id !== id),
          activeId: nextActive,
        };
      });
      setMetas((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
      return true;
    },
    [changeTabs, isPrompting, resolveUnsaved, newId, lastOpenFolders],
  );

  const closeOthers = useCallback(
    async (id: string): Promise<void> => {
      // `closeTab` would refuse too, but only after a tab was selected.
      if (isPrompting()) return;
      for (const other of live.current.infos) {
        if (other.id === id) continue;
        // Show the tab being asked about.
        if (other.dirty) select(other.id);
        if (!(await closeTab(other.id))) return;
      }
    },
    [closeTab, isPrompting, select],
  );

  const open = useCallback(async (): Promise<void> => {
    const r = await api.loadProject();
    if (!r.ok) {
      if (r.reason !== "canceled") {
        pushToast({
          kind: "error",
          message: `Open failed: ${r.message ?? r.reason}`,
        });
      }
      return;
    }
    const { infos: cur, activeId } = live.current;
    const target = resolveOpenTarget(cur, activeId, r.filePath);
    if (target.kind === "switch") {
      select(target.tabId);
      const info = cur.find((t) => t.id === target.tabId)!;
      const handle = handles.current.get(target.tabId);
      if (handle === undefined || handle.fileVersion() === r.version) return;
      if (await api.confirmReload(tabTitle(info), handle.isDirty())) {
        handle.applyLoaded(r);
      }
      return;
    }
    if (target.kind === "into-active") {
      handles.current.get(activeId)?.applyLoaded(r);
      return;
    }
    addTab(r, NO_FOLDERS);
  }, [api, pushToast, select, addTab]);

  const closeWindow = useCallback(async (): Promise<void> => {
    if (isPrompting()) return;
    prompting.current = true;
    try {
      const all = live.current.infos.map((t) => t.id);
      // Show the tab being asked about.
      if (!(await resolveUnsaved(all, select))) return;
    } finally {
      prompting.current = false;
    }
    api.requestClose();
  }, [api, isPrompting, select, resolveUnsaved]);

  const active = infos.find((t) => t.id === state.activeId);
  return {
    infos,
    entries: state.entries,
    activeId: state.activeId,
    activeTitle: active !== undefined ? tabTitle(active) : "",
    register,
    reportMeta,
    activeHandle,
    handleOf,
    pathsOfOthers,
    picturesInUse,
    newTab,
    select,
    cycle,
    closeTab,
    closeOthers,
    open,
    closeWindow,
  };
}
