import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const read = (path: string): string => readFileSync(path, "utf8");
const versionOf = (packageJson: string): string =>
  (JSON.parse(read(packageJson)) as { version: string }).version;

describe("sharp", () => {
  it("encodes and decodes a small image on this machine", async () => {
    const pixels = Buffer.from([255, 0, 0, 0, 0, 255]);
    // sharp's types name a generic Buffer that this @types/node lacks, so
    // without the cast the result has no type.
    const png = (await sharp(pixels, {
      raw: { width: 2, height: 1, channels: 3 },
    })
      .png()
      .toBuffer()) as Buffer;
    const decoded = (await sharp(png).raw().toBuffer()) as Buffer;
    expect([...decoded]).toEqual([255, 0, 0, 0, 0, 255]);
  });
});

describe("licence notice", () => {
  // pnpm keeps the @img packages next to sharp, out of the app's own reach.
  const sharpEntry = createRequire(__filename).resolve("sharp");
  const fromSharp = createRequire(sharpEntry);
  const notice = read(
    resolve(root, "build/licenses/THIRD-PARTY-NOTICES.txt"),
  ).split("\n");

  it("names the installed version of sharp", () => {
    const version = versionOf(resolve(root, "node_modules/sharp/package.json"));
    expect(notice).toContain(`sharp ${version}`);
  });

  // Every package that carries libvips into an installer. On Windows that is
  // sharp's own package, so it has no libvips package version to check.
  it.each([
    "@img/sharp-libvips-darwin-arm64",
    "@img/sharp-libvips-darwin-x64",
    "@img/sharp-libvips-linux-x64",
    "@img/sharp-win32-x64",
  ])("names the LGPL libraries of %s with their versions", (name) => {
    const packageJson = fromSharp.resolve(`${name}/package`);
    if (name.includes("libvips")) {
      expect(notice).toContain(`sharp-libvips ${versionOf(packageJson)}`);
    }
    const versions = JSON.parse(
      read(fromSharp.resolve(`${name}/versions`)),
    ) as Record<string, string>;
    const lgpl = [
      ...read(resolve(dirname(packageJson), "README.md")).matchAll(
        /^\| (\S+) +\| LGPL/gm,
      ),
    ].map((row) => row[1] ?? "");
    expect(lgpl).toContain("libvips");
    // versions.json drops the "lib" prefix: librsvg is "rsvg".
    const expected = lgpl.map(
      (lib) => `${lib} ${versions[lib.replace(/^lib/, "")]}`,
    );
    expect(notice).toEqual(expect.arrayContaining(expected));
  });
});
