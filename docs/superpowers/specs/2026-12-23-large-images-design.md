# Mosaic Builder, large images: design

**Status:** confirmed 2026-12-23
**Repo:** `/Users/erikvlcak/Desktop/personal projects/mosaic-builder`
**Base:** erik/style-controls-and-tabs
**Branch:** feat/large-images

## Goal

Researchers build figures from large microscope TIFFs. Today every image is
held in memory at full size, so a few of them exhaust the machine; files over
2 GiB cannot be opened at all; and figures over about 268 million pixels export
blank. The editor will work on small in-memory copies, and exports will re-read
the originals from disk, with an optional 16-bit depth and full-resolution
TIFF. This ships as one PR on top of the document tabs branch.

## Decisions

### Importing and editing

### D1: `sharp` in the main process decodes PNG, JPEG and TIFF, and `utif` is removed

Why: `sharp` reads files in pieces instead of loading them whole.

JPEG rotation tags still apply. TIFF rotation tags are still ignored, as today.

### D2: Images over 2048 px on the longest side get an 8-bit, 2048 px working copy, in memory only

Why: memory follows pixel count, not file size.

The editor draws from working copies. The originals stay on disk and are read
again only for an export (D10).

### D3: Files over 4 GB are refused and the rest of the batch loads

Why: Erik's limit.

Message: "cells.tif is 5.2 GB. Mosaic Builder can open files up to 4 GB."

### D4: A batch enters the tray at once as one undo step, then its working copies load one at a time

Why: the editor stays usable during a long import.

The tray shows "Loading 3 of 12…" and panels show "Loading…". Both appear in
the editor only, never in an export.

### D5: Multi-page files use page 1

Why: the app is for single images.

Message: "stack.tif has 20 pages. Only the first one is used."

### D6: Refused files say why

Why: today the message is only "Failed to decode".

Example: "depth.tif could not be opened: 32-bit images are not supported."

### D7: Scale bars, calibration and 100% zoom use the original dimensions, and TIFF resolution tags are read exactly

Why: a working copy's dimensions are not the image's, and `sharp` rounds the
resolution to a whole number.

Tags 282, 283 and 296 are read by our own code, not from
`metadata().density`.

### D8: The editor canvas limit drops from 8192 to 4096 px

Why: at 8192 the canvas alone took about 850 MB.

This is `MAX_EDITOR_CANVAS_PX`. Accepted cost: letters also look softer when
zoomed far in.

### D9: Opening a project shows the layout at once and rebuilds the working copies, with no disk cache

Why: no hidden copies of research images.

### Exporting

### D10: All four formats use one export path in the main process

Why: one result for every format.

Images come from the originals, one panel at a time. The existing drawing code
adds the annotations on top.

### D11: Figures over 268 million pixels are scaled down, and the app says so

Why: larger ones come out blank today.

The Export menu shows the final size before the export. The message afterwards:
"Saved figure.png, scaled down to 18,903 × 14,177 px."

### D12: TIFF gets a "Full resolution" size

Why: an informed choice.

It is uncompressed, at 300 dpi, and shows the estimated file size. Over 4 GB it
is disabled: "Full resolution would be 5.1 GB. The limit is 4 GB."

### D13: TIFF and PNG get an 8-bit or 16-bit depth

Why: it works the same way as JPEG quality today.

The default is 8. The choice is enabled only when a placed image is 16-bit. It
is kept per tab, and exports from the menu bar use it too.

### D14: Originals are checked before the save dialog

Why: never export data the user has not seen.

- **Missing:** "Export stopped: cells.tif is missing.", then the relink window.
- **Size or modification time changed:** "cells.tif changed on disk since you
  added it. It has been reloaded. Check the figure, then export again."
- **Dimensions changed too:** the message adds "Its size in pixels is
  different, so check the crop and scale bar."

### D15: The save dialog comes first, then a percentage and a Cancel button

Why: no half-written files.

The file gets its final name only when it is complete.

### D16: Installers include `sharp` for each platform and its licence notice

Why: `sharp` ships libvips, which is LGPL.

### Correctness and edge cases

### D17: Scale-bar length accounts for the crop

Why: today the length ignores the crop, so a bar on a cropped image is wrong.

Existing projects with cropped images will show corrected, different bars.

### D18: Opening a project keeps the path and dimensions actually found

Why: today the resolved path is dropped, so a moved project keeps dead paths,
and exports now depend on those paths.

If the dimensions differ from the saved ones, D14's dimensions warning shows.

### D19: After undoing a removal or a relink, the working copy always reloads to match the restored image

Why: undo restores the tray entry today, but not its picture.

### D20: An image whose header reads but whose pixels don't stays in the tray, marked "Can't read this image"

Why: the batch is already in the tray (D4) when the pixels turn out to be
unreadable.

It keeps its × button. An export stops while the image is placed.

### D21: Closing a tab or the window during an export cancels it and removes the partial file

Why: no half-written files (D15), and one export at a time keeps memory
bounded.

Only one export runs at a time across all tabs. A second one shows "Another
export is still running."

### D22: The finished image is streamed straight into the PDF, and `pdf-lib` is removed

Why: `pdf-lib` took 2.6 GB for a 256-megapixel figure; streaming peaked at
116 MB for 243 megapixels.

### D23: "keeps transparency" is removed from the PNG menu item

Why: exports are always opaque, so the label is wrong.

### Mock

```
 Export ▾                                While exporting:
┌───────────────────────────────────┐    [ Exporting TIFF… 45% ] [Cancel]
│ PNG…          18,903 × 14,177 px  │
│ JPEG…         18,903 × 14,177 px  │    Tray:
│ TIFF…                             │    ┌──────────────────────┐
│   Depth  (•) 8-bit  ( ) 16-bit    │    │    Add images…       │
│   Size   (•) 18,903 × 14,177 px   │    │ Loading 3 of 12…     │
│          ( ) Full resolution      │    │ ▣ cells-01.tif       │
│              26,667 × 20,000 px   │    │ ▣ cells-02.tif       │
│              about 1.6 GB         │    │ ◌ cells-03.tif       │
│   [ Export TIFF ]                 │    └──────────────────────┘
│ PDF           300.1 × 225.1 cm    │
└───────────────────────────────────┘
```

## Behaviours

- B1: A 3 GB TIFF opens → Add images; it appears with its real dimensions
- B2: Four 8000×8000 TIFFs import with each process under 1 GB at peak → `footprint` (today 2.2 and 2.7 GB)
- B3: A file over 4 GB is refused and the rest load → import a mixed batch
- B4: Loading progress shows while the editor responds → import 12 files and drag one
- B5: A multi-page TIFF shows the page notice → import one
- B6: A 32-bit TIFF shows its reason → import one
- B7: Four 10,000 px images in a 2×2 grid export in all four formats, not blank, with the scaled-down message → export and open each
- B8: The same figure exports at full resolution → TIFF, Full resolution; check its dimensions
- B9: Full resolution is disabled over 4 GB, with the reason → open the menu on a larger figure
- B10: A flat 16-bit area of 12345 stays 12345 → 16-bit TIFF and PNG, read the pixel
- B11: 16-bit is disabled when every placed image is 8-bit → open the menu
- B12: A missing original stops the export and opens relink → rename a file, export
- B13: A changed original stops the export and reloads → overwrite a file, export
- B14: The dialog comes first, progress shows, and Cancel leaves no file → export, cancel, check the folder
- B15: In B7's figure with crop, zoom, rotation and flip, positions match the editor within 2 px → automated test
- B16: A 100 µm bar is the right length at 50% crop → automated test, and by eye
- B17: A project folder that was moved opens and exports → move it, open, export
- B18: Undoing a removal brings the picture back → remove, undo
- B19: An unreadable image is marked in the tray → import a truncated TIFF
- B20: Closing a tab during an export leaves no partial file, and a second export is refused → try both
- B21: A 268 MP PDF export keeps each process under 1 GB → `footprint`
- B22: The PNG item no longer mentions transparency → open the menu
- B-keep1: An import is one undo step → `test/unit/figure-actions.test.ts:1926`
- B-keep2: One bad file doesn't stop a batch → `test/unit/decode-picked-files.test.ts:71`
- B-keep3: TIFF resolution tags set the calibration → `test/unit/tiff-decode.test.ts:18`
- B-keep4: Scale bars stay correct with zoom and rotation → `test/unit/scalebar.test.ts:65`, `:147`
- B-keep5: Project formats v1, v2, v3 and v5 open → `test/unit/schema.test.ts`, `test/unit/serialize.test.ts`
- B-keep6: Relinking keeps the calibration → `test/unit/figure-actions.test.ts:236`
- B-keep7: Editor hints and the dark theme stay out of exports → `test/unit/export-theme-independence.test.ts:67`
- B-keep8: Zooming never changes an export → `test/unit/zoom-export-invariance.test.ts:18`
- B-keep9: Rotated JPEGs open upright → `test/unit/decode-bytes.test.ts:90`, rewritten for `sharp`
- B-keep10: Unplaced images don't enlarge the figure → `test/unit/canvas-dims.test.ts:38`
- B-keep11: Cancelling the save dialog shows no error → `test/unit/use-figure-export.test.ts:60`

## Scope and non-goals

In scope: D1–D23, in one PR on `feat/large-images`.

Not in scope:

- choosing a page of a multi-page file;
- files over 4 GB, in or out;
- 32-bit images and vendor microscope formats;
- brightness adjustment and channel merging;
- a disk cache of working copies.

## Rejected alternatives

- R1: JPEG working copies. No memory saved, and quality lost.
- R2: 4096 px working copies. Four times the memory.
- R3: A page selector. Erik's users use single images.
- R4: Files over 4 GB. Erik's limit, though `sharp` could read them.
- R5: A disk cache. Hidden copies; it would have saved time on reopening.
- R6: Exporting the working copy when an original is missing. Silent quality loss.
- R7: Keeping the old export for 8-bit. Less work, but two slightly different results.
- R8: Exported TIFFs over 4 GB. Many programs can't open them.
- R9: Three PRs. Erik chose one.
- R10: Building on `main`. Large conflicts with tabs.
- R11: Brightness adjustment, channel merging, vendor formats and 32-bit support. Out of scope.

## Verified facts

Checked on 2026-12-23 against `a76ba98`, the tip of the base (Electron 43.1.0,
Chrome 150, `sharp` 0.35.6). `R` stands for `src/renderer`.

**Memory and size limits today**

Measured with generated, uncompressed files, probably cached by the OS; one run
each.

- Importing four 8000×8000 8-bit RGB TIFFs (192 MB each) peaks at 2.2 GB in the main process and 2.7 GB in the renderer. The renderer keeps 1013 MB after garbage collection.
- All files are read before the first one is decoded: `src/main/open-images.ts`.
- With 2048 px copies only, an 8192×6144 editor canvas still took 854 MB of GPU memory.
- `OffscreenCanvas` is blank above 268,435,456 px in total, or 65,535 px on a side.
- `fs.readFile` refuses files over 2 GiB (`ERR_FS_FILE_TOO_LARGE`).
- UTIF has no BigTIFF support.

**`sharp`: reading**

- It loads in this Electron version. A 4.6 GB, 48,000² 16-bit BigTIFF went to 2048 px in 3.1 s at a 485 MB peak. An 8000² region took 1.7 s.
- It refuses inputs over 268,402,689 px unless `limitInputPixels: false`.
- 16-bit files with LZW, Deflate and PackBits compression read back exactly. Zstandard is not built in.
- It returns 8-bit values unless given `toColourspace("rgb16")` or `"grey16"` and `raw({ depth: "ushort" })`.
- 32-bit float input decodes without an error, so the refusal must come from `metadata().depth` or the bits-per-sample tag.
- `metadata().density` is a whole number: 3907.6884 became 3908.
- EXIF rotation needs `autoOrient`. `metadata().width` and `height` are the values before rotation.

**`sharp`: composing and writing**

- `composite()` cuts to 8 bits (12345 became 12288), so our own code must assemble the panels.
- `flatten()` with white gives 65280, not 65535, so our own code must fill the backgrounds.
- TIFF output defaults to JPEG compression.
- Flip and flop always run before a 90° rotation, which matches the canvas: `R/render/draw-figure.ts:209-214`.
- Extracting with a margin, resizing, then extracting again placed marks within 0.42 px at 1:1 and 1.08 px at 6.1× zoom.
- A 1 GB enlarged panel peaked at 300–364 MB when written through a temporary file, against 1180 MB when held in memory.
- There is no abort API.

**PDF**

- PNG IDAT data copied straight into an image object rendered correctly: 243 megapixels at a 116 MB peak. The object needs `/FlateDecode`, `/Predictor 15` and `/Colors 3`, and the PNG must have no alpha.
- `pdf-lib` took 2.6 GB and 13 s for 256 megapixels.

**Image dimensions in the code**

- The original size is taken from the bitmap in `draw-annotations.ts`, `CalibrationModal.tsx` (`srcScale`), `DocumentView.tsx:791` (ratios only), `RelinkModal.tsx` and `decode-picked-files.ts`.
- Crop is stored as 0–1 fractions and pan in panel px, so other geometry does not depend on the bitmap's size.
- The scale bar ignores the crop: `R/render/draw-annotations.ts:355-364` passes the full bitmap size. A 50% crop drew 28.8 px where 57.6 px is right.
- `sourceScale` feeds the editor backing store (`DocumentView.tsx:1261`, `editor-renderer.ts:78`) and `useCanvasZoom`. The cap is `MAX_EDITOR_CANVAS_PX` (`editor-renderer.ts:12`); tests use the constant.

**Drawing**

- `drawFigure` paints "(missing)" when a bitmap is absent, in exports too. "Loading…" must be gated by `opts.editorHints`.
- Panels show the gutter colour behind transparent or letterboxed images (`draw-figure.ts:114-121`). `gutterColor` may carry alpha.

**Tray, undo and project load**

- Removing an image closes its bitmap, and undo restores only the pool: `DocumentView.tsx:388-402`. Only unplaced images can be removed.
- `RELINK_POOL_IMAGE` is undoable, but undo does not restore the bitmap.
- Project load resolves by `relPath` in main, but the renderer drops the resolved path (`R/state/load-project.ts`).
- `RESET_TO_STATE` is dispatched only after every image decodes, and `markCleanNextRef` relies on that order: `DocumentView.tsx:949-959`.
- Clicking Calibrate or Crop before the bitmap arrives opens nothing; the window then pops up when the bitmap lands: `DocumentView.tsx:1387`, `:1411`.
- The app never writes `sha256` and never shows `shaMismatch`. `project-io.test.ts:174` pins the hashing.
- Project format v4 is refused on purpose, with a message: `R/model/schema.ts:471`.

**Export wiring**

- Exports render first, then ask for a path (`src/main/index.ts:126-146`), then write with a plain `writeFile` (`src/main/fs-write.ts:21`).
- The native menu has no busy guard: `DocumentView.tsx:985-988`. JPEG quality is per tab.
- `ExportMenu` is portaled only for the active tab (`DocumentView.tsx:1094`), so progress hides on a tab switch. The app bar is a 42 px row that does not wrap.
- `R/components/Toolbar/ExportMenu.tsx:5` imports `PDF_DPI` from `R/export/pdf.ts`.
- "keeps transparency" is at `R/components/Toolbar/ExportMenu.tsx:123`, pinned by `export-menu.test.tsx:62`.

**Tests**

- The real export suites skip under Node, so nothing tests real export pixels today.
- A new `FigureAction` needs an entry in the exhaustive transient-action test.
- `MAX_HISTORY` is 50 (`R/state/history.ts:12`), not the 10 that `CLAUDE.md` says.

**Packaging**

- `sharp` must be external in `vite.config.ts`. It needs no install script.
- `asarUnpack` for `sharp` and `@img` matters on Linux.
- Building both Mac architectures needs `supportedArchitectures` in `pnpm-workspace.yaml`. Both would probably ship in each dmg.
- Prebuilt packages exist for win32-x64, darwin-x64, darwin-arm64 and linux-x64, about 28 MB on this Mac.
- CI builds only the Windows installer.

## Architecture and data flow

**IPC.** `src/preload/api.ts` changes first, as the repo's rule says. Today
`OpenedFileDto` and `ResolvedImageDto` carry whole files as `bytes`, and the
four `export*` methods send a finished image to main. Under D1 and D10 neither
crosses the boundary: main sends working copies and metadata to the renderer,
and the renderer sends a description of the figure to main. Export progress
(D15) and cancelling (D15, D21) are new traffic. `preload-api-shape.test.ts`
holds a full `MosaicApi` literal and changes with it.

**Import.** Main picks the files, checks size, depth and page count, and reads
the header of each (D3, D5, D6, D7). The accepted files enter the pool through
the existing `IMPORT_IMAGES` action, with their original dimensions and
calibration, as one undo step (D4). Main then makes the working copies one at a
time. The renderer keeps them in the `bitmaps` map in `DocumentView.tsx`, keyed
by image id, as it does today.

**Dimensions.** Every reader of `bitmap.width` and `bitmap.height` listed under
Verified facts moves to the pool item's original dimensions (D7). The
scale-bar length also takes the crop (D17).

**Project load.** `applyLoadedProject` dispatches `RESET_TO_STATE` first, with
the paths and dimensions main found (D9, D18). The working copies arrive
afterwards. The clean mark (`markCleanNextRef`) must keep working in the new
order.

**Undo.** A working copy belongs to an image id and the file it came from. When
undo or redo brings back an entry with no matching copy, the copy is loaded
again (D19).

**Export.**

1. The renderer asks main to check the placed images' files (D14, D20).
2. Main shows the save dialog (D15).
3. Main reads each panel's part of its original, applies crop, zoom, rotation
   and flip, and writes it into the figure (D10), at the size D11 or D12 gives
   and the depth D13 gives.
4. The annotations, drawn by the existing drawing code, go on top.
5. The result is encoded to a temporary file, which is renamed when complete
   (D15). For a PDF, the PNG data is streamed into the page (D22).

Main holds the single export slot for all tabs (D21).

**Removed.** `utif` with its worker and encoder (`R/image/tiff-worker.ts`,
`tiff-worker-host.ts`, the UTIF parts of `tiff-decode.ts`, `R/export/tiff.ts`),
and `pdf-lib` with its use in `R/export/pdf.ts`. `PDF_DPI` stays: the Export
menu shows the page size from it.

## Risks

- **Real microscope files are untested.** Every measurement used generated files. Fiji saves stacks over 4 GB in a non-standard way. Mitigation: Erik gives one real file before the release.
- **The Windows installer is not checked locally.** The release workflow builds it. Mitigation: Erik checks it (D16).
- **Zstandard TIFFs** should be refused with a reason, because the codec is not built in. This was not run. Mitigation: a test with such a file.
- **Cancel takes effect after the current panel**, because `sharp` can't stop in the middle of a step. Accepted.
- **Native decoding runs in the main process**, so a crash inside `sharp` would take the whole app down, unsaved tabs included. This was not discussed with Erik. No mitigation is designed.
- **Annotations on a full-size figure can break the memory limits.** One RGBA layer at 268 megapixels is about 1 GB on its own, which is B21's whole limit. Mitigation: the plan draws annotations in pieces and measures B21.
- **Exports have no real pixel tests today.** Mitigation: B10 and B15 need tests that run the real `sharp` path under Node.
- **The tabs branch is not merged or pushed.** It is local, 17 commits over `main` (`3fcc81e`), with no PR. Mitigation: it merges first or ships in the same release; both are Erik's steps.

## Open questions

These came up while writing the doc. None changes an approved decision.

1. **What does "4 GB" mean in D3 and D12?** Recommended: 4,000,000,000 bytes. It matches what Finder shows and stays under the 4 GiB limit of a standard TIFF. Windows Explorer would show such a file as 3.7 GB.
2. **What happens to a figure under 268 million pixels but over 65,535 px on one side?** It also comes out blank today, and D11 names only the pixel count. Recommended: scale it down by the same rule, with the same message.
3. **Does a TIFF export from the menu bar use the "Full resolution" choice?** D13 says so for depth, and D12 does not say for size. Recommended: yes, kept per tab like depth.
