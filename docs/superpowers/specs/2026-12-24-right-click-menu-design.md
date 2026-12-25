# Right-click quick action menu: design

**Status:** confirmed 2026-12-24
**Repo:** `/Users/erikvlcak/Desktop/personal projects/mosaic-builder`
**Base:** main
**Branch:** feat/right-click-menu

## Goal

Right-clicking anything on the canvas opens a menu with that object's frequent
actions, so users don't have to go back and forth between the canvas, the
sidebar and the toolbar. Today a right-click does nothing. The menu's content
depends on what was clicked: an image, an empty panel, the gutter, a label, a
scale bar, a tray image, a tab. The work also fixes the undo and hit-testing
bugs that would make the menu act on the wrong object or undo too much.

## Decisions

### D1: The menu is one in-app component

The system's own menu can't hold swatches or fields. One `ContextMenu`, styled
like the existing `.menu`, is portalled to the page body, because the canvas
pane, tray and tab strip clip what overflows them. The app has no minimum
window size, so the menu moves or scrolls to stay fully reachable. A portalled
menu reads `useDocumentActive()`.

### D2: What a right-click hits is decided in `interaction/resolve.ts`

The repo keeps all gesture precedence there, as pure functions with
table-driven tests. The right-click rule joins them.

### D3: Commands close the menu, controls keep it open

Buttons in a row, swatches and fields keep the menu open and update the canvas
immediately, so a user can rotate twice or try colors. Every other item runs
and closes the menu.

### D4: Only frequent actions

A short menu is faster to scan, and the sidebar keeps the full set. An action
that can't run now is gray. One that doesn't apply to the object is hidden.

### D5: Right-click selects the object

The user sees what is about to change, and the sidebar shows the same object.
Any other selection is cleared: selecting a panel also clears the annotation
selection. Right-clicking one of several selected annotations, or one of
several Shift-clicked cells, keeps them all. A right-click never places an
armed tray image.

### D6: The topmost object wins

One menu never mixes two objects. To reach an image under a label, the user
right-clicks a clear part of the image.

### D7: Frame mode and waiting tools

In Frame mode, a right-click anywhere on the canvas opens the framed image's
menu and Frame mode stays on, as drag and scroll already work there. With a
placement tool waiting, the tool is put away, nothing is placed, and the menu
opens for what is under the cursor.

### D8: Ctrl+click on a Mac is a right-click

It opens the same menu and starts nothing else. Without this, the press would
also start a drag or pan, place a symbol, or restore a deleted panel.

### D9: The open menu takes all page key presses

Otherwise the arrow keys would move a framed image and Enter would leave Frame
mode. Arrow keys and Enter work in the menu. Shift+F10 opens it for the
selected object. Esc, or a click elsewhere, closes only the menu: the
selection stays and that click does nothing else.

### D10: The menu is discoverable

Shortcut keys appear next to their actions, and the hint bar adds "Right-click
for actions".

### D11: Image menu

The most frequent image work, in this order:

- controls: `Rotate 90° | Flip H | Flip V | Reset`, then `Fit | Fill | Stretch`
- Adjust framing (Done framing in Frame mode), Crop…, Reset crop (only with a
  crop)
- Add `Text | Symbol | Scale bar`, Calibrate scale…
- Merge N panels and Unmerge (only when they apply), Remove from panel

### D12: Empty panel, hidden panel and gap menus

- Empty panel: Browse for image…, Add `Text | Symbol`, Merge N panels,
  Unmerge, Hide panel, Delete panel
- Hidden panel: Show panel, Delete panel
- Deleted panel's gap: Restore panel

### D13: Gutter menu

It covers the gutter and the outer margin: width, color, Outer gutter, and
Make rows and columns equal. Rows and columns resized by dragging can only be
evened out by Undo today. The menu opens on the 12 px strip that resizes rows
and columns, so it still works between panels at width 0.

### D14: Text and symbol menus

- Text: text field, B/I, size, color, Halo, Duplicate, Delete
- Symbol: color, size, Outlined/Filled (closed shapes only), Duplicate, Delete

A duplicate lands slightly down and to the right, already selected.

### D15: Menu for several annotations

Color (only when text or symbols are selected), Duplicate (copies only text
and symbols), Delete all. Letters belong to their panels and scale bars to
their image, so neither is duplicated.

### D16: Scale bar menu

Length and unit, corner, Recalibrate…, Delete. Below a divider: Style for all
scale bars…, which opens the toolbar's STYLE popover. "All" in the name keeps
figure-wide items apart from this bar's own.

### D17: Letter menu

Text, color, Reset this letter. Below a divider: Style for all letters…, which
opens the STYLE popover, and Hide all letters. A letter's corner is
figure-wide, so it stays in that popover.

### D18: Tray image menu

- Not placed: Place in first empty panel, Remove from tray
- Placed: Show in figure, Remove from panel

Show in figure selects the panel and scrolls it into view, because selecting
alone never scrolls.

### D19: Tab menu

Save, Save As…, Close, Close others. Save and Save As… act on the clicked tab.
Close others asks about each unsaved tab, as closing one does today, and
Cancel stops it.

### D20: Gray area menu

Around the figure: Fit, 100%, Zoom in, Zoom out, Add images…

### D21: Text and number fields get the system's Cut/Copy/Paste menu

They have no right-click menu today. The main process shows it for editable
fields, and the in-app menu never opens on them.

### D22: Add Text and Add Symbol place at the clicked point

They use the tools' current style and bind to the image under the point, as
the tools do.

### D23: Each menu change is one undo step

This includes one visit to the color picker, one edit of a text field, and
duplicating several objects at once. Anything not yet saved as a step is saved
before a menu command runs, and an open edit is saved when the menu closes.

### D24: Existing undo steps are fixed too

The menu shares these controls and actions, so the toolbar, the sidebar and
canvas drags follow the same rule:

- Too many steps today: gutter width and color, letter text and color, color
  for several annotations, dragging a gutter (one step per mouse movement)
- Too few today: instant text, symbol and scale bar changes in the sidebar
  (Bold, unit, corner), and dragging, resizing or rotating an annotation

### D25: A scale bar is clickable where it is drawn

Its clickable area stays at the panel's bottom right today, whatever its
corner, so a right-click on the bar would open the image's menu.

### D26: Gaps and hidden panels are found where they are

With uneven rows or columns, a gap's "+" is drawn and clickable in the wrong
place, and a hidden panel is taken for a gap. Both are fixed for left-click
and right-click.

### D27: Add Scale bar places the bar immediately

On a calibrated image it uses the last used length and corner, without asking,
because the bar's own menu can change both. On an uncalibrated image,
calibration opens first and the bar is placed after it; calibrating and adding
stay two undo steps.

### D28: Reset says what it resets

It also clears crop, flips and Fit/Fill, which its tooltip leaves out. What it
does stays the same. The tooltip, in the sidebar and the menu, becomes "Reset
framing, rotation, flips, fit and crop".

### D29: Small rules

- Right-clicking a tab doesn't switch to it. Right-clicking a tray image
  doesn't arm it for placing.
- A letter always opens its own menu, even within a multiple selection.
- Right-clicking elsewhere while a menu is open moves the menu there.
- Shift+F10 with nothing selected opens the gray-area menu.
- Size buttons step by 1 pt for text and 4 px for symbols. Gutter width steps
  by 1 px.

## Behaviours

- B1: The image menu's controls keep it open → right-click an image, click Rotate twice: it turns 180° and the menu stays open
- B2: Right-click selects → right-click an unselected image: the sidebar shows it
- B3: A multiple selection is kept → select two labels, right-click one, Delete all: both go
- B4: Shift-clicked cells can be merged from the menu → Shift-click two cells, right-click one: "Merge 2 panels" works
- B5: Empty, hidden and deleted panels have menus → hide, show, delete and restore a panel using only right-click
- B6: The gutter has a menu → right-click it, change width and color: the canvas follows
- B7: Rows and columns can be made equal → drag a gutter, then right-click it and choose Make rows and columns equal
- B8: A label is edited in the menu → right-click a label and change its words in the text field
- B9: Symbols can be restyled and duplicated → change color and size, then Duplicate: the copy is selected, slightly down and right
- B10: A scale bar has a menu → change length and corner, then open Style for all scale bars…
- B11: A letter has a menu → change one letter, then Reset this letter
- B12: Add places at the clicked point → right-click an image, Add Text: the text field opens at that point
- B13: Frame mode stays on → in Frame mode, right-click outside the framed panel: the image's menu opens, and arrows move through the menu, not the image
- B14: A waiting tool is put away → choose Symbol, right-click: nothing is placed and the menu opens; the same with Ctrl+click on a Mac
- B15: Closing the menu changes nothing else → with an image selected, open the menu, press Esc, or click another panel: only the menu closes
- B16: The menu opens from the keyboard → select an image, press Shift+F10
- B17: A placed tray image can be found → zoom in, right-click it in the tray, Show in figure: its panel scrolls into view
- B18: Close others asks about unsaved work → right-click a tab, Close others with an unsaved tab open: it asks, and Cancel keeps that tab
- B19: The gray area has a menu → right-click beside the figure, choose Fit
- B20: Text fields have a system menu → right-click the hex color field: Cut, Copy and Paste appear
- B21: One visit to the color picker is one undo step → drag through gutter colors in the menu, then one Undo restores the old color
- B22: An instant sidebar change is its own undo step → toggle Bold on a label, change its color, Undo: Bold stays
- B23: The menu fits a small window → make the window small, right-click near its bottom corner: the whole menu can be reached
- B24: An annotation drag is its own undo step → move a label, rotate an image, Undo: the label stays moved
- B25: A scale bar is clickable in any corner → move a bar to the top left and right-click it there: the scale bar menu opens
- B26: A gap is where it is drawn → drag a gutter, delete a panel: the "+" sits in the real gap, and clicking it restores the panel
- B27: Add Scale bar is immediate → right-click a calibrated image, Add Scale bar: a bar appears without a question
- B28: Reset's tooltip is complete → hover over Reset in the sidebar and in the menu
- B29: Right-click doesn't switch tabs → right-click a background tab: the current tab stays open
- B-keep1: Left-drag, scroll, middle-drag and Space work as before → `test/unit/interaction-resolve.test.ts`, `test/unit/viewport-gestures.test.tsx`
- B-keep2: Esc unwinds one level at a time → `test/unit/interaction-resolve.test.ts`, `test/unit/frame-gestures.test.tsx`
- B-keep3: Background tabs ignore input → `test/unit/document-active-gating.test.tsx`
- B-keep4: Esc closes a style popover before anything else sees it → `test/unit/popover.test.tsx`
- B-keep5: The `.mosaic` file version stays at 5 → `test/unit/serialize.test.ts`, `test/unit/schema.test.ts`
- B-keep6: Dragging images between panels moves or swaps them → `test/unit/dispatch-drop.test.ts`, `test/unit/grid-cells-modes.test.tsx`

## Scope and non-goals

In: the menus of D11–D21, and the fixes of D24–D26 and D28. One plan, one
branch.

Out: copy and paste of objects, one image in two panels, inserting a row or
column at a chosen spot, menus on the toolbar and sidebar forms, and any
change to the `.mosaic` format.

## Rejected alternatives

- R1: The system's native menu for objects. It can't hold swatches or fields. It would have saved building the menu component.
- R2: Everything from the sidebar in the menu. Too slow to scan.
- R3: Copy/paste, and the same image in two panels. Separate projects: the app allows each image in only one panel.
- R4: One menu that mixes an annotation and the image under it. It would be unclear what an action applies to.
- R5: Menus on the toolbar and sidebar forms. Their controls are already visible.
- R6: Inserting a row or column at a chosen spot. A new ability.
- R7: Building in layers. It would have let the first menus be tested earlier; Erik chose one compact plan.
- R8: Asking for a length when the menu adds a scale bar, as the Scale tool does. The bar's own menu can change it.
- R9: Changing what Reset does. Only its tooltip was wrong.
- R10: Fixing the sidebar's color field for a selection of only scale bars. Outside this feature; listed under Risks.

## Verified facts

Checked at `b91c824`. `AIL` is
`src/renderer/components/Annotations/AnnotationInteractionLayer.tsx`, `DV` is
`src/renderer/DocumentView.tsx`, `FA` is
`src/renderer/model/figure-actions.ts`.

**Right-click events**

- On macOS and Linux `contextmenu` fires on press, on Windows on release.
- On a Mac, Ctrl+click arrives as a button 0 `pointerdown` with `ctrlKey`, then
  `contextmenu`, and no `click`. No handler checks `ctrlKey`. These would act
  on it: `useViewportGestures.ts:93`, `useFrameGestures.ts:216` (and `:279`
  leaves Frame mode), `AIL:711` (waiting tool), `AIL:837`, `AIL:927`,
  `AIL:1217`, `AIL:1288`, `AIL:1571`, `GridCells.tsx:595`,
  `SelectedPanelHandles.tsx:97`. Native image dragging doesn't start.
- `preventDefault()` on `contextmenu` stops Electron's `context-menu` event, so
  the two menus can't both open. `isEditable` is true for text and number
  inputs and textareas, false for color, select, checkbox and read-only text.
- On Windows and Linux, Shift+F10 also fires `contextmenu`, unless the page's
  keydown handler prevents it. A keyboard `contextmenu` targets the focused
  element, not the canvas selection.

**Keys while the menu is open**

- `useFrameGestures.ts:359` listens on `window` in the capture phase and
  registers first, so a menu listener there can't stop it. The hook has to be
  told to yield.
- `InteractionContext.tsx:55` cancels Space for everything but fields and turns
  on the hand tool, so Space never presses a focused button.
- Other listeners: `App.tsx:57`, `useKeyboardShortcuts.ts:117`,
  `InteractionContext.tsx:65`, `Popover.tsx:55`, `AIL:648`,
  `ExportMenu.tsx:61`. Native accelerators (Undo, Close Tab, zoom) can't be
  stopped from the page.

**Hit-testing and selection**

- A scale bar's hit area is about 120 × 24 px at the bottom right (`AIL:514`).
- Hidden panels are missing from `panelRectsById`, so `holeAt` reports them as
  gaps. `holeAt` (`AIL:407`) and the gap boxes (`GridCells.tsx:191`) assume
  equal rows and columns. `GridCells` draws hidden panels at the right place,
  with `data-panel-id` and `data-hidden`.
- The gutter's top element is the 12 px `TrackHandle`, only in `uniform`
  layouts.
- `onPanelSingleClick` (`DV:529`) places an armed tray image and doesn't clear
  the annotation selection, so it can't serve as the right-click's select.
- No scroll-to-panel code exists. Panel elements carry `data-panel-id`.

**Adding and duplicating**

- The inline text input is private state of `AIL` and inherits
  `pointer-events: none` in select mode, so the mouse can't reach it there. It
  commits on blur, and gets focus in a `requestAnimationFrame` (`AIL:689`), so
  a menu that restores focus later would close it.
- Symbol placement is inline in `onLayerPointerDown` (`AIL:770`) and has to be
  extracted. A placed symbol isn't selected, and a test pins that.
- `DV:924` places a bar with the default length after calibration. Calibrate
  needs the image's working copy; without it a toast says why.
- No bulk add action exists: adding three annotations makes three steps.

**Undo**

- `SET_GUTTER_PX`, `SET_GUTTER_COLOR`, `SET_LETTER_OVERRIDE` and
  `BULK_UPDATE_ANNOS` each make one step per dispatch.
- `useFieldCommit`'s `flush()` does nothing unless `markDirty()` ran first. The
  `immediate` path in `TextAnnoForm`, `SymbolAnnoForm` and `ScalebarAnnoForm`
  only flushes. `LettersStylePopover.tsx:59` has the right pattern.
- Annotation drags never commit (`AIL:1186`). A gutter drag commits on every
  move (`DV:617`).
- `useFieldCommit` drops its timer on unmount without committing.
- If those actions become transient, these need a commit: `DV:1198`,
  `DV:1199`, `LetterAnnoForm.tsx:77` (immediate path) and `:91`.
- These make one step each: fit, rotate, flip, resets, hide, delete, restore,
  merge, unmerge, unplace, remove from pool, outer gutter, letters on/off.

**Tabs and layout**

- `useTabs` exposes only `activeHandle()`; a background tab's handle needs a
  lookup by id. `closeTab` returns false when the user cancels.
- `RESET_TO_UNIFORM_GRID` (`FA:1190`) evens out dragged rows and columns, but
  the toolbar's Reset grid shows only for `free` layouts
  (`GridControls.tsx:121`).
- Merge and unmerge give panels new ids, remove annotations bound to the old
  ones, and even out rows and columns.

## Risks

- Windows and Linux right-click timing, and Shift+F10 there, were checked only in Chromium's source. Mitigation: a manual check on Windows before the next release.
- The open color picker was checked only in source: its presses shouldn't close the menu. Mitigation: B21 is checked by hand in the running app.
- `test/unit/use-history-reducer.test.ts` and `test/unit/m7-roundtrip.test.ts` use `setGutterPx` as their example of an action that makes its own step. Mitigation: if D24 makes it transient, those tests switch to another action and keep their assertions.
- `test/unit/text-anno-form.test.tsx` has a "one commit per toggle" test that only checks a mocked flush, so it passed despite the bug. Mitigation: D24's tests check real undo steps.
- Outside the menu, pausing for over 400 ms in a color picker still starts a new undo step. Accepted.
- When the gutter is narrower than 12 px, its strip covers the panels' edges, so a right-click there opens the gutter menu. Accepted, as for resizing today.
- With only scale bars selected, the sidebar shows a color field that does nothing. Accepted; the menu shows no color there.
