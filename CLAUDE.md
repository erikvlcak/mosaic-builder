# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Mosaic Builder is a fully-offline Electron desktop app for assembling
publication-quality multi-panel scientific image figures. PNG/JPEG/TIFF
in, PNG/JPEG/TIFF/PDF out — pixel-WYSIWYG between the editor and exports.

Status: M8 (polish + packaging). Milestone plans live in
`docs/superpowers/plans/`. Design specs for in-flight work live in
`docs/superpowers/specs/`.

## Commands

Toolchain is pinned: **Node 22** (`.nvmrc`), **pnpm 10**.

```sh
pnpm install
pnpm dev         # Vite + Electron with HMR (vite-plugin-electron)
pnpm typecheck   # tsc -b across the 4 project refs
pnpm test        # vitest run (single pass)
pnpm test:watch
pnpm test:e2e    # builds, then drives the real app; opens windows (~90 s)
pnpm lint        # eslint --max-warnings 0  (zero-warning policy)
pnpm format      # prettier --write .
pnpm build       # tsc -b && vite build (preps dist/ + dist-electron/)
```

Run a single test file or filter: `pnpm vitest run test/unit/figure-actions.test.ts`
or `pnpm vitest run -t "merge"`.

Packaging (electron-builder, output → `release/`):

```sh
pnpm gen:icons       # regenerate icns/ico/png from resources/icon.png (one-off)
pnpm package         # current OS only
pnpm package:mac | :win | :linux | :all
```

For signed/notarized macOS builds, set `CSC_LINK`, `CSC_KEY_PASSWORD`,
`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` before
`pnpm package:mac`. Without them the `.dmg` is unsigned (Gatekeeper warns).

## Architecture

Three TS project refs, one root `tsconfig.json` that aggregates them:
`tsconfig.main.json`, `tsconfig.preload.json`, `tsconfig.renderer.json`.
Tests have their own `tsconfig.test.json`. ESLint runs **type-checked**
recommended rules — keep all four `tsbuildinfo` paths green or lint fails.

### Process layout (Electron)

```
src/main/      Node-side: window, menu, IPC handlers, fs writes, dialogs,
               project-io. Entry: src/main/index.ts. Three more entries run
               in helper processes: image-helper.ts and export-helper.ts,
               where `sharp` lives, and disk-helper.ts.
src/preload/   Bridges main↔renderer. preload.ts exposes `window.api`
               (typed `MosaicApi`) via contextBridge.
src/renderer/  React 18 UI. No Node access; all OS work goes through `window.api`.
               Entry: src/renderer/main.tsx → App.tsx.
```

**`src/preload/api.ts` is the single source of truth for the IPC contract.**
The renderer imports it as types only. Every channel string is a constant
there: `API_CHANNELS`, `APP_EVENTS`, and `MENU_EVENT_CHANNEL`, which carries the
`MENU_EVENTS`, plus those whose messages carry data: `SELECT_TAB_CHANNEL`,
`OPEN_RECENT_FOLDER_CHANNEL`, `FOLDER_CHANGED_CHANNEL` and
`EXPORT_PROGRESS_CHANNEL`.
Add a feature touching IPC? Update `api.ts` first, then both sides.

**Every way out of a window goes through `src/main/leave-guard.ts`**: Close and
Quit, the end of a Windows session, a page that hangs or crashed, and another
address. The page asks about unsaved tabs, the guard only when the page can't.
Reload is in the menu for development only, because it asks nothing. The page's
content policy (`index.html`) allows no `fetch`: loaded from a file, `'self'`
would mean the whole disk. Replace a user's file with `replace-file.ts`
(`findDestination`, then `replaceFile`), not `rename`: Windows refuses that while
a virus scanner holds the file, and it would replace a link or a write-protected
file.

**Main touches the user's files only through `Disk` (`src/main/disk/`), never
with `node:fs`.** A call to a network drive that is gone may never end, and Node
has four threads for them, so four such calls would stop every save.
`createDiskHost` runs them in the disk helper and gives up after 20 s with a
`DriveSilentError` (`isSilent`). Say that the drive doesn't answer; don't treat it
as a missing file where that would lose something. Whatever waits for a clean-up
needs an end too (`atMost`). `fs.watch` opens its folder on the main thread, so
`watch-folders.ts` asks the disk first.

### Renderer architecture

`App.tsx` is only a shell: top bar, tab strip, theme, toasts, the one
subscription to menu and app events, and what all tabs share: the left panel's
width, recent folders and previews, and which sections of Figure settings are
open (`hooks/useFigureSettings.ts`). Each open figure is a
**`DocumentView.tsx`** with its own reducer, undo history, zoom, selection and
tool. **All of them stay mounted**; background tabs are `display: none` (see
"Background tabs" below). `tabs/useTabs.ts` owns the tab list and every tab
command, and reaches a document through the `DocumentHandle` it registers.
`tabs/tab-model.ts` has the pure rules (names, neighbours, shortcuts).

A document is built around a **single immutable `FigureState` reducer**
plus **derived figure → canvas rendering**.

```
state ──► dispatch(FigureAction) ──► figureReducer ──► new FigureState
                                                           │
                                                           ▼
                                              deriveFigure(state) → Figure
                                                           │
                                                           ▼
                                              drawFigure(ctx, Figure, …)
```

Key modules (all under `src/renderer/`):

- **`model/figure-state.ts`** — `FigureState`: pool (insertion-ordered images),
  panels (non-overlapping rectangles partitioning a `rows × cols` grid;
  merged panels carry `rowSpan`/`colSpan` > 1), gutter, annotations,
  globalStyle, letterOverrides. Invariant: panels exactly partition the grid.
  One image id sits in at most one panel, so a file that two panels show is two
  images of the pool.

- **`model/figure-actions.ts`** — `FigureAction` discriminated union + the
  `figureReducer` switch (with an exhaustiveness guard at the bottom). Action
  creators are colocated; UI never builds raw action objects. The reducer
  is pure and rejects invalid transitions by returning the same state
  reference (so `===` short-circuits propagate). It also decides what stays in
  the project: an image that no panel shows leaves the pool, in the same undo
  step, when its file lies in an open folder and in no hidden one
  (`isTreeFile`). Any other file keeps at most one image without a panel, and
  none while a panel shows it. **No caller removes one, or checks the folders
  itself.**

- **`model/own-style.ts`** — the look of a letter, text, symbol or scale bar is
  the figure's shared style (`globalStyle`), with what that one sets itself
  (`style`): an absent field follows the figure, so "none" and "off" are stored
  (`TRANSPARENT_HEX`, `false`). Whoever draws, measures or shows one asks
  `letterLook`, `textLook`, `symbolLook` or `scaleBarLook`, **never its
  `style`**. Two things take the `style` as it is: what changes one, such as a
  drag or Duplicate, because a looked-up value written back would no longer
  follow, and what asks whether a setting is its own, such as a Reset. A new
  setting also needs what no type asks for: `OWN_FIELDS`, if a single one can
  have it, its row in `FigureSettings.tsx`, the check of the colors in
  `SET_GLOBAL_STYLE`, and `sameFont` (`relocate-anno.ts`), if it changes how
  large a text is.

- **`model/figure-derivations.ts`** — `deriveFigure(state, opts)` produces
  the immutable `Figure` shape consumed by render code: turns panels into
  `HardCodedPanel` (image | placeholder), synthesises auto letter
  annotations in row-major order, filters dangling annotations and those whose
  spot is out of view.

- **`model/panel-geometry.ts`** — where a panel lies in the figure and where
  a point of its image is drawn (`computePanelRectMap`, `placedScale`,
  `sourceToFigure` and its inverse `figureToSource`). In `model/`, because
  **`model/relocate-anno.ts`** needs it: after every action the reducer runs
  `followLabels`, so no action moves an annotation itself. A label belongs to the
  image below it (`imageId` and `anchor`), or else to its panel (`panelId`
  alone), or else to the figure. On an image it stays on its spot: a text by its
  middle and at its size, a symbol growing, turning and flipping along. A new
  symbol needs its `symmetry` (`symbols/library.ts`). A label whose spot is out
  of view (`labelsOutOfView`) isn't in the derived `Figure` at all.

- **`render/coords.ts`** — `computePanelRects(figure)` is the canonical
  layout math (gutter, remainders absorbed by the right/bottom edge,
  merged panels span). It passes on `panel-geometry` and `framing`, and has
  `panForCursorZoom`.

- **`model/framing.ts`** — how far a picture can be moved and zoomed in its
  panel (`snapTransform`). After every action the reducer runs `keepFramed`:
  a picture whose panel, crop or file changed keeps the same spot in the middle
  and stays within the limits. No action does that itself.

- **`render/draw-figure.ts`** — paints background → gutter → each panel
  (with clipped pan/zoom/rotation/flip) → annotations. Targets a
  **`DrawCtx` interface** (a structural subset of CanvasRenderingContext2D),
  so it works against the editor's HTMLCanvas, the export OffscreenCanvas,
  AND a recorder fake in tests. Don't add to `DrawCtx` casually; the
  surface area is intentional. `drawFigureOverlay` draws only what an export
  puts on top of its panels: the annotations.

- **`render/editor-renderer.ts`** paints the working copies into the
  on-screen canvas at DPR scale. **`render/export-layout.ts`** tells main
  where each panel goes in an exported file, in the editor's paint order,
  because old free layouts can overlap. Its numbers must mirror
  `drawPanelImage` and `drawPlaceholder`, or the file no longer matches the
  editor. Both go by the original's size, never by a working copy's, whose sides
  are rounded to whole pixels.

- **`state/use-history-reducer.ts`** — wraps `figureReducer` with undo/redo.
  **Transient actions (`TRANSIENT_ACTIONS`: canvas drags, and fields that change
  the figure with every key) mutate state without pushing history.**
  Call `history.commit()` on `pointerup`/blur to seal a drag/edit into one
  undo step. `RESET_TO_STATE` (project load) clears history wholesale.
  Any other action seals an open edit as a step of its own first, and so does a
  transient one when only one of the two is about the whole figure
  (`isFigureWide`): a label can be moved while Figure settings has the caret.
  Capped at `MAX_HISTORY = 50` entries (`state/history.ts`). It also hands the
  reducer the open folders (`setOpenFolders`), which are no part of
  `FigureState`.

- **`hooks/useFieldVisits.ts`** — one visit to a field is one undo step, however
  long it takes. Figure settings has it around its fields, and `ContextMenu` does
  the same for those of a menu. What is complete at once (a toggle, a select) is
  a step of its own. `hooks/useFieldCommit.ts`, where a pause ends the step, is
  only for a run of arrow keys on the figure. What a pause ends calls
  `history.endRun`, never `commit`, which would cut a visit begun since in two.

- **`hooks/useOpenFields.tsx`** — for a field whose text waits for Enter or for
  the field to be left (a new label, Rows and Columns, the zoom). It registers
  with `useOpenField`, and then counts as an unsaved change, is in a saved or
  exported file, takes Undo, and **is settled before a press elsewhere is
  handled**. A `blur` alone comes too late for that. What arrives while something
  is being edited goes in with `history.insert`, below the open edit, never with
  `dispatch` or `commit`.

- **`dnd/`** — HTML5 drag/drop. During a drag only its types can be read, so
  each kind has its own (`dragKindOf`). A panel's image is moved or swapped, by
  the handlers on the panels and the annotation layer (`dispatch-drop.ts`).
  Files, from the left panel or another app, are copied in, by the one handler
  on the document's root (`hooks/useFileDrops.ts`).

- **`image/`** — the editor's pictures. The renderer never sees an
  original: it draws from **working copies** (8-bit RGBA, at most 2048 px).
  `working-copy-store.ts` follows `state.pool` and loads them one at a time;
  `hooks/useWorkingCopies.ts` hands them to `DocumentView`. Import, undo,
  relink and project load only change the pool, **never set a bitmap**.
  The left panel's small pictures are previews (`preview-store.ts`), and only
  one that something wants is sure to stay.
  `ImagePoolItem.width`/`height` are always the original's. Loading,
  unreadable and missing are the store's state, not `FigureState`'s.

- **`model/original-file.ts`** — an image's size, depth, scale and `stamp` come
  from one reading of its file. **Whoever reads a file hands it to
  `useOriginalFiles`** (`noteRead`, `refresh`), which uses `withFile` on every
  state of the undo history: a change on disk is no edit. A typed scale stays,
  marked `needsCheck` when the size differs. The rules:
  `docs/superpowers/specs/2026-12-27-scale-of-a-picture-design.md`.

- **`hooks/useFigureExport.ts`** — runs all four exports, for the toolbar
  menu and the native one. It sends main the layout, then the annotations in
  tiles (`export/overlay-tiles.ts`). Sizes and limits: `model/export-size.ts`,
  which main uses too.

### The left panel (`components/FileTree/`)

The file tree offers what is on the disk; "Other images" below it lists the
project's images that the tree can't show (`canShow`): their files are outside
the open folders, in a hidden folder or one that can't be read, or gone.

- A hidden folder inside an open one isn't in its tree, so it can be open by
  itself. Ask `isTreeFile` or `foldersTo` which tree has a path, not `isInside`.
- `hooks/useDocumentFolders.ts` has the open and expanded folders of a document,
  outside `FigureState`: Undo never changes them. **Only the active tab lists
  and watches**, because `watchFolders` replaces the window's whole set.
- `usePlaceableFiles` is the selection and the drag, `useFilePlacement` the way
  into the figure, for clicks, keys, drops and files picked for a panel alike.
  It reads the headers first, one batch after the other, so go by the state that
  `commit()` gives there, never by the state last drawn. The figure can change
  meanwhile: `panelFor` compares the panel with what it was at the drop, and an
  image that came into an empty panel is never replaced. Until the files are in,
  the tab counts as used (`isPlacing`).
- **Compare paths only through `model/paths.ts`**, never with `===`: macOS and
  Windows spell one folder in several ways. The original spelling is what is
  shown, saved and sent to main. Whether two images have one file is a
  question for `fileKey`, which also knows links (`realPath`, from main).

### Reading images (`src/main/images/`)

- **`sharp` runs only in helper processes** (`image-helper.ts` and
  `export-helper.ts`), so nothing that `src/main/index.ts` imports may import
  it: a crash in native decoding must not take the unsaved tabs with it.
  `helper-host.ts` (main's side) sends the image helper one request at a time,
  with a time limit, and asks a new one once more after a crash. The helper runs
  twice, the second one for previews, so that a bad file in an open folder can't
  hold up an import. A request can't be taken back: the preview store asks for
  one at a time.
- `read-image.ts` reads headers and makes the working copies and the previews.
  A file it can't use is refused with an `ImageRefusedError`, whose reason the
  user reads. The code `unread` means that nothing is known about the file.
- `open-image.ts` is the only place that opens a file with `sharp`, so that all
  readers refuse the same ones. **Before a read of the pixels, the image goes
  through `plain-copy.ts`** (`usingPlainPixels`, or `withPlainPixels` in an
  export): `sharp` takes a second stain or a saved selection for transparency,
  and leaves out the profile of 16-bit gray (`gray-profile.ts`).
- `tiff-tags.ts` reads a TIFF's tags itself, before `sharp` sees the file:
  `sharp` rounds the resolution, which calibration comes from, and decodes
  some formats wrongly without an error.

### Exporting (`src/main/export/`)

- `exports.ts` (main's side) holds the one export of all tabs: it checks the
  originals, asks for a path, and gives the file its name only when it is
  complete. Each export has a process of its own, and **Cancel is ending that
  process**. Its files are removed once it is gone. It checks the originals once
  more before the file gets its name, and never replaces a picture that any open
  tab uses (`picturesInUse`).
- Temporary files go into a folder of `working-folders.ts`, whose name says which
  process made it: at the next start the app removes those of processes that are
  gone.
- In that process, `run-export.ts` paints the panels one at a time, pictures
  from their originals (`paint-picture.ts`), into an uncompressed TIFF on disk
  (`figure-file.ts`).
  That file is the TIFF export; `encode.ts` makes the other formats from it.
  Nothing may hold the whole figure in memory.
- **`sharp` changes 16-bit values** in `composite`, `flatten` and `resize`
  (a flat 12345 comes out up to 0.3% off). So our own code assembles the
  panels, fills the background and resizes 16-bit images (`resize-16-bit.ts`).

### Interaction model (the One Rule)

> **Verbs are fixed; modes change only the subject.** Scroll pans;
> `⌘`/`Ctrl`+scroll and pinch zoom; drag moves the thing under the
> cursor, and copies a file into the figure; `Space`+drag and middle-drag
> always pan the viewport; a right-click opens the menu of the topmost object;
> `Esc` unwinds one level.

All gesture-routing precedence lives in **`interaction/resolve.ts`**
(pure functions, table-driven tests): `resolveWheel`,
`resolvePointerDown`, `resolveContextMenu`, `resolveEscape`. What lies at a
point of the figure is found in `interaction/figure-hit.ts`, for every click
alike. Only a symbol's handles, which stick out of it, are found by their
element (`data-handle-of`). One DOM owner per global gesture:

- **`interaction/useViewportGestures.ts`** — THE wheel listener and the
  background-pan pointer sequence on the canvas pane. Pans start only on
  targets without a `data-interactive` attribute — stamp it on anything
  clickable you add over the canvas (occupied panels use the value
  `"panel"`, which routes to native HTML5 drag).
- **`interaction/useFrameGestures.ts`** — Frame mode (`PanelInteraction`
  `"editing"`; entered by double-click / Enter on a placed panel):
  drag/wheel/keys retarget onto the framed image position-independently
  within the pane. 4 px click/drag threshold; wheel/key bursts commit
  after a 250 ms settle → one undo step.
- **`hooks/useDocumentMenu.ts`** — the canvas pane's `contextmenu` and
  Shift+F10: selects the object and opens its menu. On a Mac, Ctrl+click is
  a right-click but arrives as button 0, so ask `isMenuPress`, not `button`.
  In the left panel, `components/FileTree/FilePanel.tsx` owns both. The hook's
  `openLabel` is for a double-click or Enter on a label or a letter: the same
  menu, with the first field focused.
- **`interaction/InteractionContext.tsx`** — `useSpaceHeld()`.
  Object-local `pointerdown` handlers early-return when Space is held so
  the hand tool always wins.

A drag computes from where it began, never from the last move: step by step, the
way past a limit would be lost. An image drag gets no event over a disabled
button, so what ends its preview is in `useFileDrops`, for the whole document.

A press is a drag only once `isDrag` says so (`interaction/hit-test.ts`), so a
click moves nothing. The dividers lie below the annotation layer, which lets the
press through (`dividerRects`) except on a label and while a tool is armed: a new
handle in the grid needs the same. What selects on `pointerdown` never sees the
click that ends Frame mode, so `clickAt` of the layer does it.

A browser sends a click after a drag of the view too. Both gesture owners keep it
from what lies under the pointer (`interaction/click-guard.ts`), so nothing over
the canvas checks for that itself. What compares a press with its release does it
in screen px: the figure goes with the pointer while the view is dragged.

Several events can come between two renders on a slow computer. So a gesture
reads the state as the last action left it (`transformNow`, `latest` in
`hooks/useCanvasZoom.ts`), never the one last drawn.

Object-local handlers (annotation move/resize/rotate, track and corner
handles, HTML5 dnd, popovers) stay local, using pointer capture +
`stopPropagation`. **Never** reintroduce cursor-position-dependent wheel
behavior or `e.defaultPrevented` handshakes between listeners. Chrome
components own no gestures: `FrameChrome` (scrim + chip + zoom readout),
`SelectedPanelHandles` (corner resize on selected panels), `HintBar`
(`hintFor` is a pure projection of the interaction state). `⌘+`/`⌘−`/
`⌘0`/`⌘1` are single-bound to the View menu (MENU_EVENTS → canvas zoom;
no Electron zoom roles, no in-page keydown binding). Placement tools are
one-shot stamps: placing ends the tool, `Shift`+place keeps it armed. They have
no settings, and what they add follows the figure's style.

Whether a key is for the focused control or for the figure is decided only by
`ownsKey` (`interaction/key-owner.ts`). A click leaves the focus on a control,
but the user goes on with the figure, so what a control gets depends on whether
it was reached with Tab. Don't use `:focus-visible` for that: Chromium sets it
with the first key after a click. Undo during a drag ends it through a
`pointercancel` (`interaction/useOpenDrag.ts`), so every drag has to handle that.

**The figure for the keyboard and for screen readers is
`components/Canvas/FigureStops.tsx`**: one stop of the Tab key for all panels,
with the arrow keys between them, and one for each label and letter. It lies over
the canvas and never gets the mouse. What a panel shows is said there in words,
so a new state of a panel needs its words in `contentOf`. Only `isTabbing` tells
whether the focus came with Tab: it also comes back when a menu closes, and must
select nothing then. Arrow keys move the selected labels (`onNudge`), a run of
presses as one undo step.

Among ids of labels, as in a selection, a letter is `letter:<panel id>`
(`LETTER_PREFIX`). It isn't among the `annotations` of `FigureState`, so look it
up by its panel. Moving, deleting and duplicating skip it.

What shows the user's own color on the app's surface asks `groundFor`
(`model/color.ts`) which ground it can be seen on: a symbol or a label can be
black in the dark theme and white in the light one.

### Windows (`components/Modals/Dialog.tsx`)

Every window over the app is a `Dialog`. It has the focus and the keyboard:
`DocumentView` turns off the figure's keys with `hasKeys`, and Undo from the
menu goes to the text field in the window, never to the figure. A new window
belongs into `isModalOpen` there. **A key that closes something must stop
there** (`stopPropagation`): the figure has its keys back before that press is
over. For Esc, `hooks/useEscape.ts` does it, for windows, popovers and the
Export menu alike.

The crop window works on the picture as its panel shows it, turned and flipped;
`model/crop.ts` converts that to the stored crop. Its preview is what the reducer
would make of the crop, painted by `drawPanelImage`.

### Look and wording

- **Text has a contrast of 4.5 : 1 in both themes** (`theme-contrast.test.ts`):
  blue text is `--c-accent-text`, the blue under white text `--c-accent-fill`,
  and only something disabled gets `--c-text-disabled`. The dark tokens stand
  twice in `styles.css`.
- A pressed button is `aria-pressed`, which has its look from `.btn`. One whose
  name changes instead (Show, Hide) has none.
- The app says **panel** and **figure**, not cell, subpanel or canvas, and never
  "global" or "override". A "…" is for what opens a dialog or Figure settings, a
  "▾" for what unfolds.
- What the system draws follows the page: the theme (`setTheme`), and Undo and
  Redo in the Edit menu (`canUndo` and `canRedo` of a tab's `DocumentMeta`).
- The left panel gives way in a narrow window, and leaves room for Figure
  settings also while that is closed; its `max-width` in `styles.css` and
  `widestPanel` have to agree.

### Context menus (`components/ContextMenu/`)

A menu is a `ContextMenu` with the parts in `menu-items.tsx`: a `MenuItem`
runs and closes it, the other controls leave it open. A menu may hold only items,
so one with a field in it needs `hasFields`, which makes it a dialog for a screen
reader; the parts take their role from that. An instant change
goes through `useMenu().run`, which makes it one undo step, or through `step`,
which makes one of all presses on the same button. Gray is
`aria-disabled`, never `disabled`, or the menu loses the focus and its keys.

`DocumentMenu.tsx` maps a `MenuTarget` to its items. A new item goes into that
target's component, with what it calls in `MenuEnv`; pass the target's ids,
because the selection can be something else (files, the framed panel).
A new object needs a `MenuTarget` kind, and the compiler lists the switches
to extend. Render a menu outside the thing it is about: React events bubble
through the portal.

**Each setting has one place**: what is about one letter, text, symbol or scale
bar is in its menu, called its window though it is no `Dialog`, and what is about
the whole figure in Figure settings (`components/FigureSettings/`).
`OwnStyleFields` draws the style of one or of several (`SeveralMenu`); there
`null` is a value in which they differ, shown as "Mixed".

### Background tabs

A hidden document must not react to input meant for the visible one. **Every
`window` or `document` listener below a document has to go quiet while its tab
is in the background.** Components read `useDocumentActive()`
(`tabs/DocumentActiveContext.tsx`); hooks that `DocumentView` calls itself take
a flag: `isActive`, or `enabled` in the older ones. In `useFileDrops`, `enabled`
means "not behind an open window" instead. Anything portalled out of a document
needs the same check, because `display: none` doesn't hide it.

### UI vs domain state

`PanelInteraction` (`model/panel-interaction.ts`) is **UI-only** — it
controls "selected vs editing (Frame mode)" on a panel and lives outside
`FigureState` (not undo-able, not serialized). Single-click → `selected`
(corner handles, drag moves the image, Delete unplaces); double-click or
Enter → `editing` = Frame mode. Don't promote ephemeral UI selections
into `FigureState`.

### Persistence (`.mosaic` files)

- `model/schema.ts` defines `MosaicFile` and a hand-rolled validator returning
  `Result<T>`. Only the current version opens; nothing converts an older one.
  **Do not add `zod`** — schema is small and
  tightly coupled to error messages. What "Use for new figures" stores on this
  computer goes through it too (`validateFigureSettings`), so a new figure-wide
  setting outside `globalStyle` belongs into `NewFigureSettings` as well.
- `model/serialize.ts` translates between runtime `FigureState` (+ canvas)
  and on-disk `MosaicFile`. Computes posix `relPath` for pool images
  when the .mosaic file shares a root with the image; otherwise stores
  absolute `filePath`. The open folders are saved the same way, at the root of
  the file: under `state` they would get into the undo history. A single
  element's setting that isn't in `OWN_FIELDS` is dropped on load.
- `main/project-io.ts` owns disk I/O. Loader returns `images` (where each
  file is now, with its header), `folders` (where each one is now) and `missing`
  (paths to relink); the renderer's `RelinkModal` resolves stragglers.
- **A path from a project file or the page may name any server**, and Windows
  offers it the user's sign-in. So main asks `servers.ts` before it touches such
  a path (`guarded-reads.ts`); what the user picks or drops makes its server
  trusted.
- Every load and save gives the file's `version`, a hash of its content. The tab
  sends it with the next save, and main asks before it overwrites anything else.
  A tab's saves run one after the other (`saveTo` in `DocumentView`), and a
  waiting one reads the path only when its turn comes. No two tabs may have the
  same file.
- Outside a render, ask a document's handle whether it is dirty (`isDirty()`),
  because the tab list learns of an edit one render later.

## Testing conventions

- Vitest, `environment: "node"` (NOT jsdom by default — render code is
  tested against fake `DrawCtx` recorders, not real canvas). Component
  tests use `@testing-library/react`; jsdom is pulled in per-test.
- Tests live in `test/unit/*.test.ts(x)`. One test file per module is the
  pattern (e.g. `figure-actions.test.ts` ↔ `model/figure-actions.ts`).
- `test/e2e/*.e2e.ts` drives the built app through Playwright. CI runs it and the
  unit tests on Windows too, where the app is mainly used: build paths with
  `path.join`, and skip what needs Unix permissions there.
- `test/setup.ts` runs `cleanup()` after each test.
- Reducer tests reset the panel-id counter via `__resetPanelIdsForTests()`
  so panel ids in assertions stay stable. Don't call this in production.

## Conventions worth knowing

- **No comments stating WHAT code does.** Existing comments explain WHY
  (invariants, hidden constraints, derivations). Match that bar — see
  `panel-geometry.ts` `figureToSource` for an example of useful prose.
- **Reducers return `===` same state on no-op.** Many call sites depend
  on this for memoization and effect skipping.
- **Keep `Set`/`Map`/`Record` discipline immutable.** Helpers like
  `filterOverrides`/`deleteOverride` always allocate. Don't mutate state
  fields in place.
- **Prettier + ESLint must both pass.** ESLint is type-checked
  (`tseslint.configs.recommendedTypeChecked`) and `--max-warnings 0`.
- **TS strictness**: `@typescript-eslint/no-unused-vars` errors unless
  the var starts with `_`. The reducer's `default` branch uses a
  `const _exhaustive: never = a` guard — preserve this when adding
  `FigureAction` variants.
- **Editor canvas is fixed-size; an export is scaled up to keep every source
  pixel**, unless that passes 268 million pixels or 65,500 px on a side: then
  it is scaled down, and the app says so. Only a TIFF's "Full resolution"
  passes that limit, up to 4 GB (`model/export-size.ts`). See
  `docs/superpowers/specs/2026-05-04-full-resolution-canvas-design.md` for the
  rationale.
