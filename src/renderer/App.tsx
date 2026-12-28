import { useEffect, useRef, useState } from "react";
import { DocumentView } from "./DocumentView";
import { TabMenu, type OpenTabMenu } from "./components/ContextMenu/TabMenu";
import { TabStrip } from "./components/Tabs/TabStrip";
import { ThemeToggle } from "./components/Toolbar/ThemeToggle";
import { ToastTray } from "./components/Toasts/ToastTray";
import { shellDrops } from "./dnd/shell-drops";
import { useFolderMemory } from "./folders/useFolderMemory";
import { useFigureSettings } from "./hooks/useFigureSettings";
import { useMenuEvents } from "./hooks/useMenuEvents";
import { usePanelWidth } from "./hooks/usePanelWidth";
import { useFocusOrigin } from "./interaction/key-owner";
import { useNoWheelSteps } from "./hooks/useNoWheelSteps";
import { useToasts } from "./hooks/useToasts";
import { createPreviewStore } from "./image/preview-store";
import { GLYPHS, IS_MAC } from "./platform/shortcuts";
import { resolveTabShortcut, tabTitle } from "./tabs/tab-model";
import { useTabs } from "./tabs/useTabs";
import { useTheme } from "./theme/useTheme";

/**
 * The app shell (design D15): top bar, tab strip, theme, toasts and the one
 * menu/app-event subscription. Each open figure is a DocumentView; all stay
 * mounted, and only the active one is shown and listens to input.
 */
export function App(): JSX.Element {
  const {
    choice: themeChoice,
    effectiveTheme,
    setChoice: setThemeChoice,
  } = useTheme();
  useEffect(() => window.api.setTheme(themeChoice), [themeChoice]);
  const toasts = useToasts(5000);
  useNoWheelSteps();
  useFocusOrigin();
  const panel = usePanelWidth();
  const figureSettings = useFigureSettings();
  const folderMemory = useFolderMemory(window.api);
  const tabs = useTabs({
    api: window.api,
    pushToast: toasts.push,
    lastOpenFolders: folderMemory.lastOpen,
  });
  // One for the window: the tabs often have the same folders open.
  const [previews] = useState(() =>
    createPreviewStore((...request) => window.api.loadPreview(...request)),
  );
  // The active document portals its Save/Undo/name and Export into these.
  const [barLeft, setBarLeft] = useState<HTMLElement | null>(null);
  const [barRight, setBarRight] = useState<HTMLElement | null>(null);

  const [tabMenu, setTabMenu] = useState<OpenTabMenu | null>(null);
  // The native tab commands work while the menu is open.
  if (
    tabMenu !== null &&
    (tabMenu.activeId !== tabs.activeId ||
      !tabs.infos.some((t) => t.id === tabMenu.tabId))
  ) {
    setTabMenu(null);
  }

  const latest = useRef(tabs);
  latest.current = tabs;

  useMenuEvents({
    onNew: tabs.newTab,
    onOpen: tabs.open,
    onCloseTab: () => void latest.current.closeTab(latest.current.activeId),
    onNextTab: () => tabs.cycle(1),
    onPrevTab: () => tabs.cycle(-1),
    onClearRecentFolders: folderMemory.clearRecent,
    onDocumentEvent: (ev) => tabs.activeHandle()?.handleMenuEvent(ev),
  });

  useEffect(() => {
    return window.api.onAppEvent((ev) => {
      if (ev === "app:before-close") void latest.current.closeWindow();
    });
  }, []);

  useEffect(() => window.api.onSelectTab(tabs.select), [tabs.select]);

  useEffect(
    () =>
      window.api.onOpenRecentFolder((folder) =>
        latest.current.activeHandle()?.openFolder(folder),
      ),
    [],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      const dir = resolveTabShortcut(e, IS_MAC);
      if (dir === null) return;
      e.preventDefault();
      latest.current.cycle(dir === "next" ? 1 : -1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // The user may have changed a file's permissions meanwhile, which leaves its
  // stamp as it was.
  useEffect(() => {
    window.addEventListener("focus", previews.retryFailed);
    return () => window.removeEventListener("focus", previews.retryFailed);
  }, [previews]);

  useEffect(() => {
    document.title = tabs.activeTitle;
  }, [tabs.activeTitle]);

  return (
    <main
      style={{
        height: "100vh",
        margin: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ display: "contents" }} {...shellDrops(tabs.activeHandle)}>
        <div className="app-bar">
          <div className="app-bar-left">
            <h1 className="app-title">Mosaic Builder</h1>
            <span className="toolbar-divider" aria-hidden="true" />
            <button
              type="button"
              className="btn"
              onClick={tabs.newTab}
              data-testid="new-project"
              title={`New figure (${GLYPHS.chord(GLYPHS.mod, "N")})`}
            >
              New
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void tabs.open();
              }}
              data-testid="open-project"
            >
              Open…
            </button>
            <span ref={setBarLeft} className="app-bar-slot" />
          </div>
          <div className="app-bar-right">
            <ThemeToggle choice={themeChoice} onChoice={setThemeChoice} />
            <span ref={setBarRight} className="app-bar-slot" />
          </div>
        </div>
        <TabStrip
          tabs={tabs.infos.map((t) => ({
            id: t.id,
            title: tabTitle(t),
            path: t.path,
            dirty: t.dirty,
          }))}
          activeId={tabs.activeId}
          onSelect={tabs.select}
          onClose={(id) => void tabs.closeTab(id)}
          onNew={tabs.newTab}
          onTabContextMenu={(tabId, x, y) =>
            setTabMenu({ tabId, x, y, activeId: tabs.activeId })
          }
        />
      </div>
      {tabs.entries.map((entry) => (
        <DocumentView
          key={entry.id}
          tabId={entry.id}
          untitledN={entry.untitledN}
          isActive={entry.id === tabs.activeId}
          initialLoad={entry.initialLoad}
          initialFolders={entry.initialFolders}
          folderMemory={folderMemory}
          theme={effectiveTheme}
          pushToast={toasts.push}
          previews={previews}
          panelWidth={panel.width}
          onPanelWidthChange={panel.setWidth}
          figureSettings={figureSettings}
          barLeft={barLeft}
          barRight={barRight}
          onRegister={tabs.register}
          onMetaChange={tabs.reportMeta}
          pathsOfOthers={tabs.pathsOfOthers}
          picturesInUse={tabs.picturesInUse}
        />
      ))}
      {tabMenu !== null && (
        <TabMenu menu={tabMenu} tabs={tabs} onClose={() => setTabMenu(null)} />
      )}
      <ToastTray
        toasts={toasts.toasts}
        onDismiss={toasts.dismiss}
        onHold={toasts.hold}
      />
    </main>
  );
}
