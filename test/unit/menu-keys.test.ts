// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  controlForKey,
  isMenuKey,
  isNumberStep,
  isTextEntry,
  type MenuKey,
} from "../../src/renderer/components/ContextMenu/menu-keys";

afterEach(() => {
  document.body.innerHTML = "";
});

function pressed(key: string, held: Partial<MenuKey> = {}): MenuKey {
  return {
    key,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...held,
  };
}

function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`no #${id}`);
  return el;
}

describe("controlForKey", () => {
  /** The id of the control the key moves to from `from`, or null. */
  function moveFrom(from: string, key: MenuKey): string | null {
    document.body.innerHTML = `
      <div id="menu" tabindex="-1">
        <div class="menu-row">
          <button id="rotate"></button>
          <button id="off" disabled></button>
          <button id="flip" aria-disabled="true"></button>
        </div>
        <div class="menu-fields">
          <label><input id="length" type="number" /></label>
          <label><select id="unit"><option>um</option></select></label>
          <label><textarea id="note"></textarea></label>
          <label><input id="text" type="text" /></label>
          <label><input id="quality" type="range" /></label>
        </div>
        <button id="delete"></button>
      </div>`;
    byId(from).focus();
    return controlForKey(byId("menu"), key)?.id ?? null;
  }

  it.each([
    ["menu", "ArrowDown", "rotate"],
    ["menu", "ArrowUp", "delete"],
    ["flip", "ArrowDown", "length"],
    ["length", "ArrowDown", "unit"],
    ["length", "ArrowUp", "rotate"],
    ["unit", "ArrowDown", "note"],
    ["unit", "ArrowUp", "length"],
    ["quality", "ArrowRight", null],
    ["quality", "ArrowDown", "delete"],
    ["note", "ArrowDown", null],
    ["note", "ArrowUp", null],
    ["text", "ArrowDown", "quality"],
    ["delete", "ArrowDown", "rotate"],
    ["rotate", "ArrowUp", "delete"],
    ["rotate", "ArrowRight", "flip"],
    ["flip", "ArrowRight", "rotate"],
    ["rotate", "ArrowLeft", "flip"],
    ["length", "ArrowRight", null],
    ["text", "ArrowLeft", null],
    ["note", "ArrowLeft", null],
    ["flip", "Tab", "length"],
    ["delete", "Tab", "rotate"],
    ["unit", "Enter", null],
    ["unit", " ", null],
    ["unit", "n", null],
  ])("from %s, %s goes to %s", (from, key, to) => {
    expect(moveFrom(from, pressed(key))).toBe(to);
  });

  it("Shift+Tab goes back, around the start", () => {
    expect(moveFrom("length", pressed("Tab", { shiftKey: true }))).toBe("flip");
    expect(moveFrom("rotate", pressed("Tab", { shiftKey: true }))).toBe(
      "delete",
    );
  });

  it.each(["shiftKey", "altKey", "ctrlKey", "metaKey"])(
    "an arrow with %s isn't the menu's",
    (held) => {
      const key = pressed("ArrowDown", { [held]: true });
      expect(moveFrom("unit", key)).toBeNull();
      expect(moveFrom("rotate", key)).toBeNull();
    },
  );
});

describe("the fields", () => {
  it.each([
    ['<input type="text" />', true, false],
    ['<input type="number" />', true, true],
    ["<textarea></textarea>", true, false],
    ['<input type="color" />', false, false],
    ['<input type="checkbox" />', false, false],
    ["<select></select>", false, false],
    ["<button></button>", false, false],
  ])("%s: text entry %s, steps a number %s", (html, isText, steps) => {
    document.body.innerHTML = html;
    const target = document.body.firstElementChild;
    expect(isTextEntry(target)).toBe(isText);
    expect(isNumberStep({ key: "ArrowUp", target })).toBe(steps);
    expect(isNumberStep({ key: "ArrowDown", target })).toBe(steps);
    expect(isNumberStep({ key: "ArrowLeft", target })).toBe(false);
  });

  it("nothing focused is neither", () => {
    expect(isTextEntry(null)).toBe(false);
    expect(isNumberStep({ key: "ArrowUp", target: null })).toBe(false);
  });
});

describe("isMenuKey", () => {
  it.each<[string, Partial<MenuKey>, boolean]>([
    ["F10", { shiftKey: true }, true],
    ["F10", {}, false],
    ["F9", { shiftKey: true }, false],
    ["F10", { shiftKey: true, altKey: true }, false],
    ["F10", { shiftKey: true, ctrlKey: true }, false],
    ["F10", { shiftKey: true, metaKey: true }, false],
  ])("%s with %o: %s", (key, held, expected) => {
    expect(isMenuKey(pressed(key, held))).toBe(expected);
  });
});

it("the Menu key of a Windows keyboard is one too, but not with others", () => {
  const key = {
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  };
  expect(isMenuKey({ ...key, key: "ContextMenu" })).toBe(true);
  expect(isMenuKey({ ...key, key: "ContextMenu", ctrlKey: true })).toBe(false);
  expect(isMenuKey({ ...key, key: "F10", shiftKey: true })).toBe(true);
  expect(isMenuKey({ ...key, key: "F10" })).toBe(false);
});
