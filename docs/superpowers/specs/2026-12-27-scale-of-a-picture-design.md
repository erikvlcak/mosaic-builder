# Which scale a picture has

Settles 19 findings of the whole-app QA (part 3a of its fix plan) with one rule.
Until now placing, opening, relinking, reloading and Undo each had their own.

## The rule

1. **An image knows which file it describes.** Its size, bit depth and scale
   come from one reading of the file, and `stamp` says which: size, time and a
   sample of the content. Two files that differ in none of these are one file.
2. **A scale from the file follows the file.** When another file is read for the
   image, it takes that file's scale, or none.
3. **A typed scale stays.** When the new file has another size in pixels it is
   marked `needsCheck`: a cropped copy still has the scale and a shrunken one
   doesn't, and the app can't tell them apart. The mark is saved, shows on the
   panel, and each export asks about it while a scale bar uses the scale. "Scale
   is right" or a new calibration removes it.
4. **One file has one typed scale.** Typing it for one image sets it for every
   image of the file.
5. **The tab remembers typed scales** while it is open, also of files that left
   the project, and a file placed again starts with it. Not when the file has
   another size by then, and not a scale marked `needsCheck`: a new image has no
   scale bar yet, so nothing is lost by asking.
6. **A change on disk is no edit.** It is applied to every state of Undo and
   Redo, so neither brings back what a file no longer holds.

`withFile` (`model/original-file.ts`) is rules 2 and 3, for every way a file is
read. `REFRESH_FILES` applies it to all images of a file.

## Print resolutions

A TIFF's resolution tags can describe the paper instead of the object. Up to
1,200 dpi (21 µm per pixel, far coarser than a microscope) the value is a
suggestion only: `printScale`. The image counts as not calibrated, and
"Calibrate scale" offers the value with one click. That click makes it a typed
scale. A TIFF whose vertical resolution differs from its horizontal one gets no
scale, because a calibration has one number for both directions.

## When a changed file is noticed

- When it is placed, dropped or picked again.
- When a picture is loaded: its stamp is compared with the image's. This covers
  a file replaced while others were loading, and one that Undo brings back.
- When an export checks the originals.
- When a project is opened or an image is located.

Each says what changed. Pictures that failed to load are tried again when the
window gets the focus, when their tab is shown, and by an export.

## Messages

Errors and warnings stay until they are dismissed, and no other message pushes
them out. The others go after 5 seconds, but not while the pointer or the focus
is on them. The same words are never shown twice at once.

## Open

A TIFF saved by Fiji or ImageJ names its unit elsewhere (F-2.32). It waits for a
real file.
