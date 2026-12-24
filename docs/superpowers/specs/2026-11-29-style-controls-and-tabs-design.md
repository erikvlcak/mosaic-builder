# Style controls and document tabs: design

**Status:** confirmed 2026-11-29
**Repo:** `/Users/erikvlcak/Desktop/personal projects/mosaic-builder`
**Base:** main
**Branch:** erik/style-controls-and-tabs

## Goal

Make every figure-wide letter and scale-bar setting reachable at all times,
including on a fresh figure with an empty tray. Today the halo toggle is only
reachable after an image has been added. Fix the per-letter form, whose style
fields stay locked while "Use global" is ticked. Add in-app document tabs, so
several figures can be open and worked on side by side in one window. This
ships as three PRs, in order: letter form fix, STYLE popovers, tabs.

## Decisions

### PR 1: Letter form

### D1: Letter form fields are never disabled; editing one creates the override

Why: a locked field looks broken. In the reported case, the Font dropdown did
not open, which is the bug. Editing a field to override it is the expected
model.

`LetterAnnoForm` drops every `disabled={!…Overridden}`: the Font select, Size,
Bold/Italic, and Color and Background (`HexInput`). A change to a field calls
`patchStyle` for that key. The override takes the edited value; every other
field keeps the global value. The field's "Use global" box shows as unticked.

### D2: "Use global" shows override status and acts as a revert

Why: one checkbox per row and no hidden lock state.

Ticking "Use global" removes that field's override, as `patchStyle(key,
undefined)` does today. Unticking it without editing seeds the override with
the global value, which is existing behaviour. Bold and Italic share one box.
"Reset to global" stays. An override equal to the global value is kept; the
reducer already does this.

### D3: No new per-letter override fields

Why: the reported problem (halo) is solved figure-wide.

`LetterOverride.style` stays `color | bgColor | font | sizePt | bold | italic`.
Halo, corner and padding stay figure-wide only.

### PR 2: STYLE popovers

### D4: A new STYLE toolbar group with `Letters ▾` and `Scale bar ▾`

Why: figure-wide style must never depend on selection or on whether the tray
has images.

A new `ToolGroup label="Style"` in the ribbon sits directly after ANNOTATE. Its
two buttons are always enabled and each opens a popover anchored to its button.

### D5: The Letters popover holds every `LetterStyle` field

Why: `font`, `bold`, `italic`, `bgColor` and `paddingPx` have no figure-wide
control today, and halo is only reachable through the right panel.

Contents, top to bottom:

- Header toggle: letters on/off (`globalStyle.letters.enabled` via
  `setLettersEnabled`). It moves out of the GRID group (`App.tsx:1093-1109`,
  testid `anno-letters-toggle`).
- Pattern (`setLetterPattern`).
- Font, Size (pt), Bold/Italic, Color, Background (with alpha), Halo, Default
  corner, Padding (px).
- "Reset all letter overrides", shown only when `letterOverrides` is not empty
  (`clearAllLetterOverrides`).

The three identical `FONT_OPTIONS` arrays (`LetterAnnoForm.tsx:39`,
`TextAnnoForm.tsx:16`, `TextStylePickerPanel.tsx:10`) become one shared
constant.

### D6: The Scale bar popover holds every `ScaleBarStyle` field

Why: the same reachability problem as letters; `font` and `paddingPx` have no
control today.

Contents: Font, Label size (pt), Thickness (px), Color (one control that writes
both `barColor` and `color`, as today), Corner (all bars), Padding (px), Show
label.

"Corner (all bars)" moves every existing scale bar to the chosen corner: it
sets each `ScaleBarAnnotation.cornerOverride` and `globalStyle.scalebar.corner`
in one undoable action. It also sets the Scale tool picker's
`DefaultScalebarStyle.cornerOverride`, so new bars go to the same corner. A
plain global "default corner" would do almost nothing, because every placed bar
stores its own corner.

### D7: Popover behaviour

Why: this matches the transient/commit undo pattern and the "Esc unwinds one
level" rule.

- Doesn't block the canvas. Only one STYLE popover is open at a time, so
  opening one closes the other.
- Closes on a `pointerdown` outside it, a second click on its button, or
  `Esc`. The `Esc` listener is on `window` in the capture phase and calls
  `stopPropagation`, so the same press does not also reach
  `useKeyboardShortcuts` / `resolveEscape` and clear the selection.
- Edits show live. Style fields use `setGlobalStyle` (transient) with App's
  `fieldCommit` (`markDirty` while typing, `flush` on blur or a discrete
  change), so each field is one undo step. The letters toggle, pattern, reset
  and corner-for-all-bars are discrete actions, each one undo step.

### D8: A new shared `Popover` component; `ExportMenu` unchanged

Why: the renderer has no generic popover, and refactoring `ExportMenu` is out
of scope.

`Popover` takes an anchor button, `open` and `onClose`, and handles the
outside-click and capture-phase `Esc` from D7. Both STYLE popovers use it.

### D9: Figure-wide style leaves the right panel

Why: figure-wide style should have one home.

`CanvasAndGlobalStyleForm` is no longer rendered by `PropertiesPanel`. Its
fields move into the two popovers. With nothing selected, and as the fallback
for a stale letter selection (`PropertiesPanel.tsx:118-133`):

- tray empty and nothing placed → "Get started" (unchanged);
- otherwise → `AnnotationOverview` (when the selection props are wired), then
  the line "Letter and scale-bar style: STYLE ▸ Letters / Scale bar".

The panel title for that state is no longer "Figure defaults". The Letter form
gets an "Edit global letter style…" link that opens the Letters popover. The
open state of the STYLE popovers lives in App, which passes an opener down.

### D10: The Scale tool picker stays separate; its corner is relabelled

Why: the picker sets what you place next, and the popover sets how every bar
looks.

`ScalebarPickerPanel`'s `CornerField` label changes from "Corner" to
"Corner (this bar)". The popover's corner is "Corner (all bars)" (D6).

### D11: No Figure button; GRID group otherwise unchanged

Why: every figure-level field (rows × cols, gutter, gutter colour, outer
gutter) is already in the toolbar, so a Figure button would have nothing to
hold.

The only change to the GRID group is that "Panel letters" moves into the
Letters popover (D5).

### PR 3: Tabs

### D12: An in-app tab strip below the top bar

Why: tabs that behave the same on macOS, Windows and Linux.

- Each tab shows the file's basename, or "Untitled", "Untitled 2", … for new
  documents.
- A dot marks unsaved changes; a close × is on each tab; "+" is at the end of
  the strip.
- Long names are cut off with an ellipsis; the full path shows on hover.
- `document.title` is the active tab's name. Today nothing sets it, so it is
  always "Mosaic Builder" from `index.html`.

### D13: New and Open always add a tab

Why: neither ever destroys a document, so neither needs a discard prompt.

- New (⌘N, menu, "+") opens a fresh untitled tab and makes it active.
- Open (⌘O) loads the file into a new tab, with two exceptions:
  - a path already open in a tab → switch to that tab, load nothing;
  - the active tab is untouched (no path, never edited) → load into it.
- `confirmDiscardIfDirty` is no longer called by New or Open.

### D14: Closing tabs and the window

Why: never lose work silently. This also fixes Save in the existing close
prompt, which is broken today: `index.ts:102` sends `beforeClose` with no
payload, so `App.tsx:961` never matches.

Keys:

- File ▸ Close Tab, ⌘W (Ctrl+W on Windows/Linux). It replaces the macOS
  `role: "close"` at `menu.ts:48`.
- File ▸ Close Window, ⌘⇧W.
- Windows/Linux keep Quit.

Closing a tab:

- If the tab has unsaved changes, it asks Save / Don't Save / Cancel. Save
  saves first (Save As for an untitled tab); a cancelled or failed save keeps
  the tab.
- Closing the last tab leaves a fresh untitled tab; the window stays open.

Closing the window or quitting:

- Asks about each tab with unsaved changes in turn, using the same prompt.
- Save on a prompt saves that tab before the next prompt.
- Cancel on any prompt aborts the whole close.

Main tracks unsaved changes per tab id instead of the single `rendererDirty`
boolean, and the window close guard checks "any tab has unsaved changes". The
save-then-close handshake is reworked so the renderer actually receives and
handles the save request.

### D15: Background tabs stay mounted and hidden; only the active tab listens

Why: each tab keeps its undo history, decoded images, zoom and selection, with
the least refactoring of the `App.tsx` monolith.

- `App.tsx` splits into an app shell (top bar, tab strip, theme, one menu/app
  event subscription) and a per-document component (everything that is
  per-document state today).
- Every open document stays mounted; inactive ones render with
  `display:none`.
- The shell subscribes to `onMenuEvent` / `onAppEvent` once and routes each
  event to the active document.
- Inside a document, these only act while it is the active tab:
  - window/document `keydown` (`useKeyboardShortcuts`, Space in
    `InteractionContext`, Frame-mode capture keys);
  - wheel and pointer gesture listeners;
  - modal and popover `Esc` listeners;
  - `setDirty` reporting.

### D16: Everything is per tab except the theme

Why: the theme is an app preference; the rest is document or session state.

- Per tab: the figure and its undo history, file path, unsaved state, active
  tool, zoom, selection, JPEG quality, and the Text/Symbol/Scale bar placement
  defaults.
- App-wide: the theme. `useTheme` (per-instance `useState`, `useTheme.ts:26`)
  moves to the shell; each document gets the effective theme as a prop.

### D17: Tab switching and the Window menu

Why: standard keys that don't collide with the View menu's zoom accelerators.

- Next tab: Ctrl+Tab and ⌘⇧]. Previous tab: Ctrl+Shift+Tab and ⌘⇧[.
- A new Window menu lists the open tabs and switches to the chosen one.
- ⌘1 stays bound to View ▸ Actual Size.

### D18: Three PRs, in order

Why: the small fix ships first, and tabs (the biggest risk) is isolated.

PR 1 (D1–D3), then PR 2 (D4–D11), then PR 3 (D12–D17), all from this one
design doc.

## Behaviours

All checked in `pnpm dev`; nothing is merged or pushed.

- B1: PR1 · Fresh app, click letter B, change Font to Georgia → the dropdown opens, B redraws in Georgia, and Font's "Use global" unticks.
- B2: PR1 · Letter B selected, type 18 in Size → only B grows. Tick Size's "Use global" → B returns to the global size.
- B3: PR2 · Fresh app with an empty tray, click STYLE ▸ Letters and untick Halo → the halo disappears from A–D.
- B4: PR2 · In the Letters popover, set font Times, Italic and a background colour → every letter changes, except a letter that overrides that field.
- B5: PR2 · Turn off the Letters popover's header toggle → all letters disappear, and the GRID group no longer shows "Panel letters".
- B6: PR2 · With a scale bar placed, change Thickness in the Scale bar popover → the bar updates live, and ⌘Z undoes the change in one step.
- B7: PR2 · An open STYLE popover closes on an outside click, on `Esc` (the current selection stays selected) and on its button. Opening Scale bar closes Letters.
- B8: PR2 · Images in the tray and nothing selected → the right panel shows the annotation overview and the STYLE pointer line, with no "Figure defaults" form.
- B9: PR2 · In the Letter form, click "Edit global letter style…" → the Letters popover opens.
- B10: PR2 · With the Scale tool armed, the picker's corner reads "Corner (this bar)". With two bars placed, set the popover's "Corner (all bars)" to top-left → both bars move there, the picker's corner shows top-left, the next placed bar lands top-left, and one ⌘Z puts both bars back.
- B11: PR3 · Press ⌘N → an "Untitled 2" tab appears and is active. Switch back to tab 1 → its images, zoom, selection and undo history are intact.
- B12: PR3 · Press ⌘O and pick a file already open in a tab → that tab becomes active and no new tab appears. From an untouched untitled tab, ⌘O on another file → it opens in that same tab.
- B13: PR3 · Edit tab 1 and press ⌘W → Save / Don't Save / Cancel. Cancel keeps the tab; Don't Save closes it. Closing the last tab leaves a fresh "Untitled". On macOS, ⌘⇧W closes the window.
- B14: PR3 · Two tabs with unsaved changes, press ⌘Q → you're asked about each in turn. Save writes the file and moves on to the next; Cancel on the second aborts the quit, and both tabs remain.
- B15: PR3 · In tab 2, press ⌘Z, Delete, the arrow keys or ⌘S → only tab 2 changes or saves; tab 1 is unchanged when you switch back.
- B16: PR3 · Ctrl+Tab and ⌘⇧] / ⌘⇧[ cycle through the tabs; choosing Window ▸ <tab name> switches to that tab.
- B17: PR3 · Choose Dark in tab 1 → tab 2 is dark too.
- B18: PR3 · The window title shows the active tab's file name (today it is always "Mosaic Builder").

## Scope and non-goals

In scope: D1–D17 across three PRs on `erik/style-controls-and-tabs`, based on
`main`.

Not in scope:

- restoring tabs on relaunch;
- reordering tabs by dragging;
- dragging images between tabs;
- a tab count limit;
- refactoring `ExportMenu` onto `Popover`;
- opening `.mosaic` files from Finder or Explorer (`open-file`);
- a Figure button;
- per-letter halo, corner or padding overrides;
- separate bar and label colours.

## Rejected alternatives

- R1: STYLE buttons that switch the right panel to the figure-wide form. That competes with selection-driven routing: clicking a letter would immediately replace the form.
- R2: Only removing the "Get started" gate, so the right panel shows figure defaults when nothing is selected. Style would still be hidden whenever something is selected.
- R3: One BrowserWindow per document with native macOS window tabs. It would have skipped most of PR 3 (no `App.tsx` split, listener gating or per-tab unsaved tracking), but Windows and Linux would get separate windows, not tabs.
- R4: Unmounting background tabs and restoring them from saved data. More refactoring, and undo history would have to be serialised or dropped.
- R5: Keeping "Figure defaults" in the right panel alongside the popovers. It would be a second home for the same settings.
- R6: A Figure button or popover. Every figure-level setting is already in the toolbar.
- R7: Per-letter halo, corner and padding overrides. Not needed for the reported problem.
- R8: Keeping "Use global" as a lock but styling disabled fields more clearly. The field would still be a lock.
- R9: Separate bar and label colours in the Scale bar popover. One colour covers the common case.
- R10: A global "Default corner" for scale bars. It would have almost no effect, because each placed bar stores its own corner.

## Verified facts

Checked at `main` 3fcc81e (Electron 43.1.0, React 18.3.1).

**Letter form and right panel**

- Letter style inputs are disabled while not overridden: `LetterAnnoForm.tsx:153, 178, 214, 226, 244, 258`. `HexInput` exists only because `ColorField` has no `disabled` prop: `LetterAnnoForm.tsx:340-345`.
- "Get started" replaces the figure-wide form while the pool and annotations are both empty: `PropertiesPanel.tsx:275-281`.
- The "Figure defaults" branch also renders `AnnotationOverview`, and it is the stale-letter fallback: `PropertiesPanel.tsx:118-133, 282-307`.
- The figure-wide form covers only Pattern, Reset overrides, Size, Color, Corner and Halo for letters, and Thickness, Color, Label size, Corner and Show label for scale bars: `CanvasAndGlobalStyleForm.tsx:83-201`.
- `LetterStyle` / `ScaleBarStyle` fields: `global-style.ts:8-36`.

**Reducer**

- `SET_LETTER_OVERRIDE`: `null` deletes the override; an empty override normalises to a delete; an equal override returns the same state: `figure-actions.ts:922-951, 1263`.
- `SET_LETTERS_ENABLED` is not transient: `figure-actions.ts:978`, `use-history-reducer.ts:18-21`.

**Toolbar and Scale tool**

- "Panel letters" is inline in the ribbon's GRID group: `App.tsx:1093-1109`.
- The Scale tool picker's corner is `CornerField label="Corner"` bound to `cornerOverride`: `ScalebarPickerPanel.tsx:66-70`.
- Every placed bar gets `cornerOverride`: `App.tsx:829`, `AnnotationInteractionLayer.tsx:1384`. The draw code falls back to `style.corner` only when a bar has none: `draw-annotations.ts:368`.
- `FONT_OPTIONS` is duplicated: `LetterAnnoForm.tsx:39`, `TextAnnoForm.tsx:16`, `TextStylePickerPanel.tsx:10`.

**Popovers and Esc**

- `ExportMenu` uses a document `pointerdown`/`keydown` with no `stopPropagation`, so its `Esc` also reaches the selection-clearing handler: `ExportMenu.tsx:48-69`.
- `resolveEscape` order: disarm tool → exit Frame → clear selection: `resolve.ts:64-73`. Popovers are expected to consume `Esc` in the capture phase: `App.tsx:581-584`.

**Menu and window close**

- The menu has no Window menu and no tab accelerators. macOS File ends in `role: "close"` (⌘W closes the window): `menu.ts:48`. Menu items `webContents.send("menu:event", …)`: `menu.ts:128-135`.
- Close guard state: `rendererDirty` and `allowClose` (single flags), and the Save path sends `APP_EVENTS.beforeClose` with no payload: `index.ts:31, 35, 88-104, 224-235`.
- The preload forwards that payload as `ev`: `preload.ts:67-74`. App checks `ev === "app:before-close"`: `App.tsx:959-967`. So Save from the close prompt never saves.
- `onMenuEvent` / `onAppEvent` return unsubscribe functions: `preload.ts:51-58, 67-74`.

**What a second mounted document would share**

- Window, document and IPC listeners that would fire in a hidden second document:
  - `useMenuEvents.ts:32` and `App.tsx:960`;
  - `useKeyboardShortcuts.ts:109` and `InteractionContext.tsx:64-66`;
  - `useFrameGestures.ts:284-287, 356` and `useViewportGestures.ts:123-127`;
  - `AnnotationInteractionLayer.tsx:646`, `CalibrationModal.tsx:129` and `CropImageModal.tsx:144`;
  - `setDirty` at `App.tsx:223, 231, 234`.
- Theme: stored in localStorage `mosaic-theme`, applied as `data-theme` on `<html>`, but held per instance in `useState`: `theme.ts:4-45`, `useTheme.ts:26`.
- The top bar is inline in App and uses document state: `App.tsx:982-1073`. Ribbon: 1074-1136. Document body: 1137-1395. `StrictMode` wraps App: `main.tsx:14-18`.

**Tests that change**

- `properties-panel-routing.test.tsx:34-47, 84-97` ("Figure defaults", "Subpanel letters").
- `canvas-and-global-style-form.test.tsx` (the whole form).
- `letter-anno-form.test.tsx:54-91`.
- `scalebar-picker-panel.test.tsx`.
- `menu-build.test.ts`.
- `preload-api-shape.test.ts:22-42`, a full `MosaicApi` literal that breaks on any new method.
- `use-menu-events.test.ts`, `useTheme.test.tsx`.

## Architecture and data flow

**PR 1.** This only touches `LetterAnnoForm`. Remove the `disabled` props.
Field `onChange` already routes through `patchStyle`, which writes the
override. Rows show "Use global" unticked whenever an override exists for that
key. `HexInput` loses its `disabled` prop, or keeps it unused.

**PR 2.**

- New components:

  - `components/Popover/Popover.tsx` (or under `Toolbar/`), handling anchor,
    outside click and capture-phase `Esc`;
  - `components/Toolbar/StyleControls.tsx`, the STYLE group with two buttons;
  - `LettersStylePopover`;
  - `ScalebarStylePopover`.

  The field markup comes from `CanvasAndGlobalStyleForm` plus the new fields.
  That form is deleted, or reduced to the two popover bodies.

- App owns `openStylePopover: "letters" | "scalebar" | null`. It passes the
  setter to `StyleControls` and an `onEditGlobalLetterStyle` opener through
  `PropertiesPanel` to `LetterAnnoForm`.
- Popover fields dispatch `setGlobalStyle` and use App's `fieldCommit`, the
  same path the form uses today.
- New reducer action: set the scale-bar corner on all bars. It is
  non-transient, a single undo step, and returns `===` state when nothing
  changes. It writes `globalStyle.scalebar.corner` and every scalebar
  annotation's `cornerOverride`. App also updates `defaultScalebarStyle.cornerOverride`.
- `FONT_OPTIONS` moves to one shared module.

**PR 3.**

- Renderer:
  - `App.tsx` becomes a shell with a `tabs: { id, … }[]` list and an
    `activeTabId`.
  - A `DocumentView` component holds today's per-document state and hooks.
    The top bar's document-bound controls (Save, Undo/Redo, Export, name, dirty
    dot) act on the active document through a handle each `DocumentView`
    registers with the shell.
  - Each `DocumentView` gets `isActive` and gates its window-level listeners
    and `setDirty` reporting on it.
  - The shell holds the single `onMenuEvent` / `onAppEvent` subscription, plus
    tab-level commands (new, open, close tab, next/prev, select).
- Preload/IPC (`api.ts` first):
  - menu events for close-tab, next-tab, prev-tab and select-tab, plus a way
    to push the tab list to main for the Window menu;
  - unsaved state reported per tab id;
  - a close handshake in which main asks the renderer to resolve unsaved tabs
    one at a time. Each step is save, discard, or cancel-all, and the payload
    actually reaches the renderer.
- Main: the File menu gets Close Tab ⌘W / Close Window ⌘⇧W, and a Window menu
  is rebuilt when the tab list changes. The close guard checks "any tab has
  unsaved changes" and runs the per-tab prompt sequence.

## Risks

- **Hidden documents measure 0×0** (`display:none`), so `useCanvasZoom`'s fit
  goes wrong. Mitigation: recompute fit, or restore the last zoom, when a tab
  becomes active; B11 checks zoom survives a switch.
- **Duplicate DOM ids across mounted documents:**

  - `text-picker-font` (`TextStylePickerPanel.tsx:28`);
  - `text-anno-font` (`TextAnnoForm.tsx:42`);
  - `cal-len` (`CalibrationModal.tsx:218`);
  - `letter-pattern` (`CanvasAndGlobalStyleForm.tsx:86`);
  - the SVG mask `crop-hole` (`CropImageModal.tsx:329`), where `url(#…)`
    resolves to the first match.

  Mitigation: switch these to React `useId` in PR 3.

- **A listener left ungated** makes a hidden tab react to keys, menu events or
  `Esc`. Mitigation: the D15 list is the checklist; B15 checks it end to end.
- **`StrictMode` double-mounts effects in dev.** Per-tab registrations (with
  the shell and main) must be idempotent and unsubscribe cleanly. Mitigation:
  key registrations by tab id; unregister on unmount.
- **Memory:** every open tab keeps its `ImageBitmap`s decoded. Accepted for
  v1 (no tab limit).
- **Shared TIFF worker:** `worker.onerror` rejects in-flight decodes from
  every tab (`tiff-worker-host.ts:17-18`). Accepted; the request ids are
  already unique.
- **Main's single-window assumptions** (`app.on("activate")` re-create,
  `closed` resetting the flags, `installMenu` bound to one window) must keep
  working with per-tab state. Mitigation: per-tab state lives in a map keyed
  by window and tab id, cleared on `closed`.
- **Many tests change** (see Verified facts). In particular,
  `preload-api-shape.test.ts` breaks on any new `MosaicApi` method. Accepted;
  update it with the `api.ts` change.
