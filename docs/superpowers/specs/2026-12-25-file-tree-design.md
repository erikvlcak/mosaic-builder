# File tree in place of the image tray: design

**Status:** confirmed 2026-12-25
**Repo:** `/Users/erikvlcak/Desktop/personal projects/mosaic-builder`
**Base:** main
**Branch:** feat/file-tree

## Goal

The left panel becomes a file tree. The user opens the folder that holds a
figure's images, sees its subfolders and images with small previews, checks a
larger preview on hover, and drags images into panels. A file joins the project
only when it is placed. Today every image has to be picked into a tray first,
and each picked image is held in memory and saved in the project, used or not.

"The tree" below is the list of open folders. "Placed" means that a panel shows
the image.

## Decisions

### D1: A file tree replaces the tray

Images for a figure are usually already in one folder. The tree takes the
tray's place in the left panel. The word "tray" disappears from every label,
hint, title and aria label (list under Verified facts).

### D2: The tree shows subfolders and usable image files

Keeps the list relevant and big folders fast. It shows subfolders and PNG, JPEG
and TIFF files, folders first, in natural name order (`img2` before `img10`).
Other file types and hidden system files don't appear. A folder is read only
when it is expanded. The app never renames, moves or deletes files on disk.

### D3: A row shows a small preview, the name and whether it is used

Shows what is used without moving the list around. A placed file has a ✓, and
"✓ 2" when two panels show it. A closed subfolder shows how many of its images
are used, such as "✓ 3". Selecting a panel highlights its file's row, but opens
no folder and scrolls nothing.

### D4: Hovering a row opens a larger preview

Names alone often don't identify an image. After 0.3 s a preview of up to
480 px opens to the right of the panel, over the canvas, with one line for the
full file name and the size in pixels. It closes when the pointer leaves the
row, and on scroll, click or the start of a drag. It never takes the pointer.

### D5: A file the app can't read stays visible

Hiding it would look like a missing file. Its row is greyed out and can't be
dragged or placed, and hovering shows the reason, such as "32-bit images are
not supported".

### D6: Previews are made in a background process of their own

A huge or damaged file must not delay an import or crash the app. Previews are
made only for the rows that are visible.

### D7: The tree updates by itself

New, changed and deleted files show up without any action. Because some network
drives don't report changes, the tree also refreshes when a folder is expanded
and when the user returns to the app. Images already in the figure stay as they
are until export, which checks them as it does today.

### D8: The left panel can be resized

File names are often long. The panel's edge can be dragged, from 200 to 480 px.
One width applies to all projects and is remembered across restarts.

### D9: A project can have several open folders

Images can come from several places, but no file may be listed twice.
"Open folder…" is the panel's main button, with a smaller "Add images…" beside
it. File ▸ Open Folder… does the same, with `⇧⌘O` / `Ctrl+Shift+O`. Opening a
folder that is already in the tree, or lies inside an open one, shows it there.
Opening a parent of an open folder replaces that folder.

### D10: Recent folders are one click away

An arrow next to "Open folder…" and File ▸ Open Recent Folder list the last 10
folders, newest first, for all projects, with "Clear list" at the bottom.
Choosing one opens it at once, with no dialog. Folders that no longer exist are
left out. When two have the same name, the parent folder is shown too.

### D11: A new project starts with the previous project's folders

The user must not have to find the same folder again. A new project copies the
open folders of the tab the user was in. When that tab has none, or after a
restart, it copies the folders the user last had open. From then on each
project's folders are independent.

### D12: Open folders are saved with the project

Each figure keeps its folders. The open folders and the expanded subfolders are
saved in the `.mosaic` file, each open folder with a location relative to the
file too, so that they survive moving both together. An older app version can
open the file, and loses the folders when it saves.

- A folder that can't be found shows "Folder not found" and "Open folder…".
- Opening or closing a folder is an unsaved change only in a project that has
  already been saved. Expanding a subfolder never is.
- Undo and Redo never affect folders.
- A project saved without folders opens with none.

### D13: A file is in the project only while a panel shows it

Keeps memory use and saved files small. A file joins the project when it is
placed. It leaves, in the same undo step, once no panel shows it any more:
removed, replaced, merged away, or lost by shrinking the grid. A hand-typed
scale goes with it. Undo brings both back, but reads the picture from disk
again, so it shows as loading first; if the file was deleted meanwhile, Undo
can't show it. Files from outside the open folders follow D16.

### D14: Using a file from the tree always adds it

One figure often needs an overview and a close-up of the same image. A file can
be placed however often it is already in the figure. Moving and swapping stay
on the canvas, by dragging the image there.

- Ways to place: drag the file onto a panel; click it, then an empty panel;
  `Enter` or double-click, which use the first empty panel.
- A click on an occupied panel only selects it, also while a file is selected
  in the tree.
- While a file is dragged over a panel, the panel shows how the image will
  look.
- When a copy already in the project has a hand-typed scale, the new copy
  starts with that scale.

### D15: Several files can be placed at once

Fills a figure in one move. `Shift` and `⌘`/`Ctrl` select several files. The
first goes where it is dropped and replaces an image there. The rest fill the
empty panels after it, without wrapping to earlier ones. Clicking an empty panel does the same from that
panel, and `Enter` or double-click from the first empty one. It is one undo
step. Files that don't fit stay in the tree, and the app says: "Not enough
empty panels: 3 images were not placed."

### D16: "Other images" lists what the tree can't show

Every image of the project stays visible. The list lies under the tree and
holds the project's images whose files are outside the open folders, placed or
not. It is hidden when empty.

- An unplaced image stays there, and in the project, until it is removed with
  its ×.
- Closing a folder moves its placed images into the list. Opening a folder
  moves its images from the list into the tree, where D13 applies to them.
- Adding an image whose file is in an open folder, with "Add images…" or by
  dropping it outside a panel, doesn't list it here: the tree opens to that
  file and highlights it.

### D17: Files and folders can be dropped from Finder and File Explorer

- Images dropped on a panel are placed as in D15. Those that don't fit go to
  "Other images", and the app says: "Not enough empty panels: 3 images are in
  Other images."
- Images dropped anywhere else in the document go to "Other images".
- A folder dropped anywhere is opened in the tree, never poured into the
  figure.
- A file of another type is refused with "notes.docx is not a PNG, JPEG or
  TIFF image.", in one message for the whole drop.
- The app can't read a file before it is dropped, so the panel under the
  pointer is only highlighted.

### D18: The tree has right-click menus

- File: "Place in first empty panel", "Show in figure", "Remove from figure"
  (every panel that shows it), "Show in Finder" / "Show in File Explorer".
- Folder: "Show in Finder" / "Show in File Explorer", and "Close folder" for
  the folders the user opened.
- Other images: the file items, and "Remove from project".

"Show in figure" selects a panel that shows the image. When several do, using
it again selects the next one.

### D19: A dropped file never opens a window

Dropping a file on a text or number field opens a new app window with that file
today, and this feature makes file drops common.

### D20: The "Get started" card points to the folder

Its first step becomes "Open the folder with your images." and it gets an
"Open folder…" button. It still shows while the figure is empty.

## Behaviours

- B1: Open a folder → its subfolders and usable images appear in the tree, and nothing is added to the project
- B2: Hover a row → the larger preview opens with the full name and pixel size, and closes when the pointer leaves, on scroll, on click and when a drag starts
- B3: Open a folder with a 32-bit TIFF → its row is greyed out, can't be dragged, and shows "32-bit images are not supported" on hover
- B4: Save a new image into an open folder from another app → its row appears without any action in the app
- B5: Drag the panel's edge, then restart the app → the width is kept
- B6: Open a folder, then its parent → only the parent is listed
- B7: Open a folder, close it, then choose it in the recent list or in File ▸ Open Recent Folder → it opens without a file dialog
- B8: Press New → the same folders are open; close one there → the first project still has it; press New from a tab without folders → the folders last open elsewhere are open
- B9: Save, close and open a project again → the same folders are open and expanded
- B10: Open another folder in a saved project → it is marked unsaved; do the same in a new, empty project → it isn't
- B11: Drag the same file to two panels → both show it, the row says "✓ 2", and a scale typed for the first is set on the second
- B12: Remove an image from its panel → the ✓ goes and the saved project no longer contains it; one Undo brings both back
- B13: Drop four selected files on an occupied panel with two empty panels after it → three are placed, the message says 1 was not, and one Undo reverses it all
- B14: Open a project saved before this feature → its images are under "Other images"; open their folder → they move into the tree; add one of them again with "Add images…" → the tree highlights it and it isn't listed twice
- B15: Drop images from Finder on a panel → they are placed; drop a folder on the canvas → it opens in the tree; drop `notes.docx` → the app says "notes.docx is not a PNG, JPEG or TIFF image."
- B16: Drag a file from Finder over a panel and out of the window → the panel's highlight disappears
- B17: Use each item of D18's right-click menus → it does what it says; "Show in figure" on an image in two panels selects one, then the other
- B18: Select a panel → its file's row is highlighted when it is visible, and nothing opens or scrolls
- B19: Drop an image from Finder on the toolbar's Rows field → no new window opens
- B20: Start the app → the "Get started" card says "Open the folder with your images." and has an "Open folder…" button
- B-keep1: Dragging an image on the canvas onto another panel moves or swaps it → `dispatch-drop.test.ts`, `grid-cells-modes.test.tsx`, `figure-actions.test.ts`
- B-keep2: Clicking the middle of an empty panel opens the image picker, and what was picked fills forward → `grid-cells-modes.test.tsx`, `document-working-copies.test.tsx`, `figure-actions.test.ts`
- B-keep3: "Add images…" loads the good files of a batch and explains the refused ones → `document-working-copies.test.tsx`, `open-images.test.ts`
- B-keep4: Projects of version 1, 2, 3 and 5 open → `project-io.test.ts`
- B-keep5: Missing images open the relink window → `project-io.test.ts`, `document-working-copies.test.tsx`
- B-keep6: Export stops and says so when an original changed → `exports.test.ts`, `use-figure-export.test.ts`, `document-working-copies.test.tsx`
- B-keep7: A background tab ignores input → `document-active-gating.test.tsx`
- B-keep8: Opening a project from an untouched tab loads into that tab → `use-tabs.test.ts`, `tab-model.test.ts`, `document-working-copies.test.tsx`

## Scope and non-goals

Out, each possible later:

- a search box, and sort orders other than by name
- brightening dark images: 12-bit data in a 16-bit file shows almost black, in
  the previews as on the canvas
- updating the figure when a placed file changes on disk
- relinking all images of a moved folder at once
- opening LAS X project files (`.lif`, `.xlef`)

## Rejected alternatives

- R1: Load a whole folder into today's tray. The least work, but it fills
  memory and the project with unused images, and asks to relink files that were
  never used.
- R2: Put the tree above today's tray. Fewer changes, but two lists share one
  narrow column, and an image can be in both.
- R3: Browse the whole disk. It rebuilds Finder, less well.
- R4: No previews, or one fixed preview area. No previews would have been
  simpler, but names aren't enough. A fixed area takes height from the tree.
- R5: One folder shared live by all tabs. A change in one figure would affect
  the others.
- R6: Dragging a file that is already used moves it. That prevents using one
  image twice, and the canvas already does moves.
- R7: Remember typed scales for files that are no longer used. It brings back
  hidden clutter.
- R8: Arrow keys in the tree, and `Space` for the preview. The tree is used
  with the mouse.
- R9: A dropped folder fills the figure. Opening it is safer.
- R10: Build in layers, each with its own pull request. Erik chose one plan and
  one branch.

## Verified facts

Checked at 588edc3. Paths are under `src/renderer/` unless they start with
`src/` or `test/`.

**Images and panels**

- One pool id sits in at most one panel (`model/figure-actions.ts:487`,
  `:515-518`, `:443-446`). Each import makes a new id
  (`image/picked-files.ts:14`), so one file in two panels is two pool items.
- A canvas drag and a tray drag carry the same payload,
  `{kind:"tray", imageId}` (`components/Grid/GridCells.tsx:267-273`,
  `components/Sidebar/Thumbnail.tsx:82-87`). `dispatchDrop` turns a placed id
  into `SWAP_PANELS` (`dnd/dispatch-drop.ts:31-35`). D14 needs the two sources
  told apart.
- `IMPORT_IMAGES` places nothing when its start panel is occupied, hidden or
  unknown (`model/figure-actions.ts:440-473`). D15's replace-then-fill is new.
- Images also lose their panel through `MERGE_CELLS`, `RESIZE_GRID` and
  `REPLACE_INTO_PANEL`, not only `UNPLACE_PANEL`.
- Annotations attached to an image are already deleted when it leaves its
  panel, and placing it again doesn't bring them back; Undo does
  (`model/figure-actions.ts:532`, `model/relocate-anno.ts:88-90`). D13 loses
  only the hand-typed calibration in addition.
- Calibration is stored only on the pool item
  (`model/figure-actions.ts:949-968`). One from a TIFF's tags is read again.
- An image that leaves the pool has its picture closed, and Undo loads it again
  (`document-working-copies.test.tsx:220`).
- The drop preview is drawn by image id, and `PLACE_INTO_PANEL` refuses an id
  that isn't in the pool (`model/figure-actions.ts:486`), so a file from the
  tree has no preview unless one is passed in.

**Project file and tabs**

- The v5 validator accepts unknown fields. At the root, an older app drops them
  on save (`model/serialize.ts:34-42`). Under `state`, they would enter
  `FigureState` and the undo history (`:128`).
- `withRelPathsFor` handles only the pool (`model/serialize.ts:51-64`), and the
  loader looks for images only (`src/main/project-io.ts:107-115`).
- "Unsaved" compares only the `FigureState` reference (`state/dirty.ts:20`).
  Its readers: `DocumentView.tsx:316`, `:332`, `:1265`; `tabs/useTabs.ts:132`,
  `:148-152`, `:206`, `:261`, `:297`; `src/main/index.ts:138`. "Clean" is set at
  `DocumentView.tsx:1107` and `:324-330`.
- "Untouched" also compares the state reference (`DocumentView.tsx:319-322`)
  and decides whether Open uses the tab (`tabs/tab-model.ts:75`).
- `localStorage` holds only the theme today. A value survived a restart with
  origin `file://`. The dev server is another origin with its own storage.
- The native menu is rebuilt on `syncTabs`, which fires only when the tab list
  changes (`tabs/useTabs.ts:130-135`). A change of recent folders needs its own
  trigger. `MenuEvent` carries no data; `SELECT_TAB_CHANNEL` is the pattern for
  an item with an argument.
- `⇧⌘O` / `Ctrl+Shift+O` is free (`src/main/menu.ts:33-126`,
  `hooks/useKeyboardShortcuts.ts`, `tabs/tab-model.ts:93-106`).

**Previews**

- The image helper answers one request at a time for all tabs
  (`src/main/images/helper-host.ts:52`, `:86-107`). Two instances from the same
  entry file ran in parallel, with no change to vite or packaging. The queue
  can't cancel a request.
- `handleHelperRequest` treats every kind except `"probe"` as a working copy
  (`src/main/images/helper-handler.ts:19-22`), so a new kind without its own
  branch silently returns a 2048 px picture.
- Previews of 112 and 480 px from 8000×6000 files took 46–74 ms for PNG and
  TIFF and about 235 ms for JPEG. Readable reasons come from `refusing()`
  (`src/main/images/read-image.ts:157`).
- An import reads only the header, so a file with damaged pixels passes it and
  fails only in the preview.
- The page's CSP allows images from `'self' data: blob:`, so bytes over IPC
  work and a custom protocol would need a change.

**Panel and popup**

- The sidebar clips its content (`components/Sidebar/Tray.tsx:59`), so the
  large preview needs a portal, and anything portalled must read
  `useDocumentActive()`. No existing popover fits: `Popover` isn't portalled
  and takes Esc, and `ContextMenu` takes the pointer and the focus.
  `placeMenu` (`components/ContextMenu/place-menu.ts`) can compute the place.
- z-index in use: canvas up to 7, `.menu` 10, context menu 900, dialogs and
  toasts 1000.
- A thumbnail's `title` tooltip (`components/Sidebar/Thumbnail.tsx:109`) would
  show on top of the large preview.
- The canvas refits when the panel's width changes, tested from 120 to 900 px.
  The window has no minimum size.

**Drops from the system**

- `webUtils.getPathForFile` works in the sandboxed preload and gives the path
  of files and folders. During the drag, `dataTransfer.files` is empty.
- Two handlers accept drags, and both ask for `DRAG_MIME`:
  `components/Grid/GridCells.tsx:226` and
  `components/Annotations/AnnotationInteractionLayer.tsx:1242`, `:1263`. The
  corner handles of a selected panel and the track handles lie above both and
  have no drag handler.
- A system drag fires no `dragend`, and both handlers ignore `dragleave` on
  purpose (`GridCells.tsx:239-247`), so the highlight would stay (B16).
- Outside the text and number fields, a dropped file does nothing today. On
  such a field it asks for `window.open`, and main has no
  `setWindowOpenHandler`.
- `fs.watch` with `recursive` reported new and changed files in subfolders on
  macOS. Node's documentation calls it unreliable on network drives, and says
  that Windows reports nothing when the watched folder itself is moved.

**The word "tray" on screen** (D1)

- `components/Sidebar/Tray.tsx:99`, `components/Sidebar/Thumbnail.tsx:188`,
  `components/ContextMenu/TrayMenu.tsx:25`,
  `components/ContextMenu/DocumentMenu.tsx:161`,
  `components/StatusHints/HintBar.tsx:45`,
  `components/Properties/PropertiesPanel.tsx:350`,
  `components/Properties/PanelPropertiesForm.tsx:211`
- Tests pin some of them: `hint-bar.test.tsx:44-45`,
  `tray-tab-menus.test.tsx:99`, `:112`, `tray-loading.test.tsx:56`

## Architecture and data flow

```
open folder ─► main: list folder (on expand), watch ─► tree rows
row visible ─► preview process ─► small preview ─► row
row hovered ─► preview process ─► large preview ─► popup
file placed ─► main: read header ─► one FigureAction: pool + panel ─► working copy
no panel left ─► the same FigureAction also drops it from the pool
```

- The renderer has no disk access: listing, watching, previews and "Show in
  Finder" are new calls in `src/preload/api.ts`, answered by main.
- Open and expanded folders are per document and live outside `FigureState`
  (D12). The reducer is pure and can't see them, so an action that takes an
  image off its panel has to be told which files are outside the open folders
  (D13, D16).
- The saved folders are an optional field at the root of the `.mosaic` file,
  still `schemaVersion: 5`. Relative locations are worked out in main for the
  path actually written, as `relPath` is for images.
- The panel width, the recent folders and the last open folders belong to the
  app, not to a project.
- Every `window` or `document` listener of the tree goes quiet in a background
  tab.

## Risks

- **Not tested on Windows, nor with real drags from Finder or File Explorer:**
  only simulated drags ran. Mitigation: Erik checks B4, B15, B16 and B19 by
  hand, on a Mac and on Windows.
- **Network drives not tested.** Mitigation: D7's refresh on expand and on
  return.
- **macOS may ask for permission** when a remembered folder lies in Documents,
  Desktop or on an external drive. Not tested. Mitigation: a folder that can't
  be read is shown as such; Erik checks it in a packaged build.
- **One file in several panels costs a picture each**, up to 16 MB, and a row
  each in the relink window. Accepted.
- **A `.mosaic` file from someone else names folders** that the app then reads.
  Image paths already work that way. Accepted.
- **A very wide panel leaves little canvas in a small window.** Accepted: 480 px
  is the limit, and the user can narrow it.
