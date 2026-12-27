import { describe, expect, it, vi } from "vitest";
import { mkdir, truncate, writeFile } from "node:fs/promises";
import sharp, { type Sharp } from "sharp";
import { onDisk } from "../../src/main/disk/disk";
import { DriveSilentError } from "../../src/main/disk/silent";
import type { ImageHeader } from "../../src/preload/api";
import {
  pickAndProbeImages,
  readPaths,
  type PickAndProbeInput,
} from "../../src/main/open-images";
import { probeImage } from "../../src/main/images/read-image";
import { tiffBytes } from "../helpers/tiff-bytes";
import { tempDir } from "../helpers/temp-dir";

type Probe = PickAndProbeInput["probe"];

const HEADER: ImageHeader = {
  width: 3,
  height: 2,
  bitDepth: 8,
  pages: 1,
  stamp: { bytes: 1, mtimeMs: 1 },
};

const at = tempDir("open");

async function image(name: string, content: Sharp): Promise<void> {
  // sharp's types name a generic Buffer that this @types/node lacks.
  await writeFile(at(name), (await content.toBuffer()) as Buffer);
}

/** Has the length and takes no disk space. */
async function sparse(name: string, bytes: number): Promise<void> {
  await writeFile(at(name), "");
  await truncate(at(name), bytes);
}

function flat(width: number, height: number): Sharp {
  return sharp({
    create: { width, height, channels: 3, background: "#336699" },
  });
}

function pick(names: string[], probe: Probe) {
  return pickAndProbeImages({
    parentWindow: null,
    showOpenDialog: () =>
      Promise.resolve({ canceled: false, filePaths: names.map(at) }),
    probe,
  });
}

describe("pickAndProbeImages", () => {
  it.each([
    [undefined, "Add images to figure", ["openFile", "multiSelections"]],
    ["cells.tif", "Locate cells.tif", ["openFile"]],
  ])(
    "asked to locate %s, it titles its dialog %s",
    async (locate, title, properties) => {
      const showOpenDialog = vi.fn<PickAndProbeInput["showOpenDialog"]>(() =>
        Promise.resolve({ canceled: true, filePaths: [] }),
      );
      await pickAndProbeImages({
        parentWindow: null,
        showOpenDialog,
        probe: probeImage,
        locate,
      });
      // A Mac shows no title there, only the message.
      expect(showOpenDialog).toHaveBeenCalledWith(
        null,
        expect.objectContaining({ title, message: title, properties }),
      );
    },
  );

  it("returns canceled when the dialog is canceled", async () => {
    const r = await pickAndProbeImages({
      parentWindow: null,
      showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }),
      probe: probeImage,
    });
    expect(r).toEqual({ canceled: true });
  });

  it("gives the headers of the usable files and a sentence for each other one, in order", async () => {
    await image("a.png", flat(30, 20).png());
    await sparse("cells.tif", 5_200_000_000);
    await writeFile(
      at("depth.tif"),
      tiffBytes({
        width: 2,
        height: 2,
        bitsPerSample: 32,
        sampleFormat: 3,
        pixels: new Uint8Array(16),
      }),
    );
    await image(
      "stack.tif",
      sharp(Buffer.alloc(4 * 60 * 3), {
        raw: { width: 4, height: 60, channels: 3, pageHeight: 3 },
      }).tiff({ compression: "lzw" }),
    );
    await image("b.JPG", flat(8, 9).jpeg());
    const probe = vi.fn<Probe>(probeImage);

    const r = await pick(
      ["a.png", "cells.tif", "depth.tif", "stack.tif", "gone.png", "b.JPG"],
      probe,
    );

    expect(r).toMatchObject({
      canceled: false,
      files: [
        {
          filePath: at("a.png"),
          mime: "image/png",
          width: 30,
          height: 20,
          bitDepth: 8,
          pages: 1,
        },
        { filePath: at("stack.tif"), mime: "image/tiff", pages: 20 },
        { filePath: at("b.JPG"), mime: "image/jpeg", width: 8, height: 9 },
      ],
      refused: [
        "cells.tif is 5.2 GB. Mosaic Builder can open files up to 4 GB.",
        "depth.tif could not be opened: 32-bit images are not supported.",
        "gone.png could not be opened: the file is missing.",
      ],
    });
    // Refused by its size alone: nothing ever opens it.
    expect(probe.mock.calls.map(([filePath]) => filePath)).not.toContain(
      at("cells.tif"),
    );
  });

  it.each([
    [4_000_000_000, []],
    [
      4_000_000_001,
      ["big.tif is 4.1 GB. Mosaic Builder can open files up to 4 GB."],
    ],
    [
      5_000_000_000,
      ["big.tif is 5.0 GB. Mosaic Builder can open files up to 4 GB."],
    ],
  ])("a file of %i bytes gives the refusals %j", async (bytes, refused) => {
    await sparse("big.tif", bytes);
    const r = await pick(["big.tif"], () => Promise.resolve(HEADER));
    expect(r).toMatchObject({ refused });
  });

  it("skips a file that is no PNG, JPEG or TIFF without a word", async () => {
    await writeFile(at("bad.gif"), "GIF89a");
    const probe = vi.fn<Probe>(() => Promise.resolve(HEADER));
    const r = await pick(["bad.gif"], probe);
    expect(r).toEqual({ canceled: false, files: [], refused: [] });
    expect(probe).not.toHaveBeenCalled();
  });

  it("asks for every header at once, so no working copy gets in between", async () => {
    await image("a.png", flat(3, 2).png());
    await image("c.png", flat(3, 2).png());
    const waiting: (() => void)[] = [];
    const probe: Probe = () =>
      new Promise((resolve) => {
        waiting.push(() => resolve(HEADER));
        if (waiting.length === 2) for (const answer of waiting) answer();
      });
    const r = await pick(["a.png", "c.png"], probe);
    expect(r).toMatchObject({
      files: [{ filePath: at("a.png") }, { filePath: at("c.png") }],
    });
  });
});

describe("readPaths", () => {
  it("sorts paths into folders, images and a sentence for each other one, in order", async () => {
    await mkdir(at("figure 1"));
    await mkdir(at("stack.tif files.tif"));
    await image("one.png", flat(30, 20).png());
    await image("two.jpg", flat(8, 9).jpeg());
    await writeFile(at("notes.docx"), "");
    await writeFile(at("damaged.png"), "no pixels");
    await sparse("huge.tif", 5_200_000_000);

    const r = await readPaths(
      [
        "notes.docx",
        "two.jpg",
        "stack.tif files.tif",
        "damaged.png",
        "one.png",
        "huge.tif",
        "lost.png",
        "figure 1",
      ].map(at),
      probeImage,
    );

    expect(r).toMatchObject({
      folders: [at("stack.tif files.tif"), at("figure 1")],
      files: [
        { filePath: at("two.jpg"), mime: "image/jpeg", width: 8, height: 9 },
        { filePath: at("one.png"), mime: "image/png", width: 30, height: 20 },
      ],
      refused: [
        "notes.docx is not a PNG, JPEG or TIFF image.",
        "damaged.png could not be opened: the file is damaged or its format is not supported.",
        "huge.tif is 5.2 GB. Mosaic Builder can open files up to 4 GB.",
        "lost.png could not be opened: the file is missing.",
      ],
    });
  });

  it("doesn't hand the image reader a file whose drive doesn't answer", async () => {
    const probe = vi.fn<Probe>(() => Promise.resolve(HEADER));
    const stat = () => Promise.reject(new DriveSilentError());
    const disk = { ...onDisk, stat };
    const r = await readPaths([at("a.png")], probe, () => null, disk);
    expect(r).toEqual({
      folders: [],
      files: [],
      refused: ["a.png could not be opened: the drive doesn't answer."],
    });
    expect(probe).not.toHaveBeenCalled();
  });

  it("doesn't ask a server that the user has opened nothing from", async () => {
    await mkdir(at("share"));
    const probe = vi.fn<Probe>(() => Promise.resolve(HEADER));
    const r = await readPaths(
      [at("share"), at("share/a.png")],
      probe,
      () => "lab",
    );
    expect(probe).not.toHaveBeenCalled();
    expect(r.folders).toEqual([]);
    expect(r.refused[1]).toBe(
      "a.png is on the server lab, which you haven't opened anything from. Open its folder first.",
    );
  });
});
