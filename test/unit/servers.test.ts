import { readFile, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createServers } from "../../src/main/servers";
import { tempDir } from "../helpers/temp-dir";

const at = tempDir("servers");
const onWindows = () =>
  createServers({ file: at("servers.json"), platform: "win32" });

describe("servers that a project file names", () => {
  it.each([
    ["\\\\Lab\\data\\a.png", "lab"],
    ["//lab/data/a.png", "lab"],
    ["\\/lab/data/a.png", "lab"],
    ["\\\\?\\UNC\\lab\\data\\a.png", "lab"],
    ["\\\\.\\UNC\\lab\\data\\a.png", "lab"],
    ["\\??\\UNC\\lab\\data\\a.png", "lab"],
    // Leads to a server as well, without its name in the usual place.
    ["\\\\?\\GLOBALROOT\\Device\\Mup\\lab\\data\\a.png", "globalroot"],
    ["C:\\data\\a.png", null],
    ["\\\\?\\C:\\data\\a.png", null],
    ["\\data\\a.png", null],
    ["", null],
  ])("on Windows %s is on %s", (filePath, server) => {
    expect(onWindows().refused(filePath)).toBe(server);
  });

  it("elsewhere two slashes lead to no server", () => {
    const servers = createServers({
      file: at("servers.json"),
      platform: "darwin",
    });
    expect(servers.refused("//lab/data/a.png")).toBeNull();
  });

  it("are asked once the user has chosen something there, now and later", () => {
    const servers = onWindows();
    servers.trust("\\\\LAB\\other\\b.png");
    servers.trust("C:\\c.png");
    expect(servers.refused("\\\\lab\\data\\a.png")).toBeNull();
    expect(servers.refused("\\\\elsewhere\\data\\a.png")).toBe("elsewhere");
    expect(onWindows().refused("//lab/data/a.png")).toBeNull();
  });

  it("are refused when the list can't be read", async () => {
    await writeFile(at("servers.json"), "{");
    const servers = onWindows();
    expect(servers.refused("\\\\lab\\data\\a.png")).toBe("lab");
    servers.trust("\\\\lab\\data\\a.png");
    expect(JSON.parse(await readFile(at("servers.json"), "utf8"))).toEqual([
      "lab",
    ]);
  });
});
