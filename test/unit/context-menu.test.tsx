// @vitest-environment jsdom
import { useLayoutEffect, useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ContextMenu } from "../../src/renderer/components/ContextMenu/ContextMenu";
import {
  MenuButton,
  MenuCheck,
  MenuDivider,
  MenuFields,
  MenuItem,
  MenuRow,
  MenuStepper,
} from "../../src/renderer/components/ContextMenu/menu-items";
import { ColorField } from "../../src/renderer/components/Properties/inputs/ColorField";
import { NumberField } from "../../src/renderer/components/Properties/inputs/NumberField";
import { SelectField } from "../../src/renderer/components/Properties/inputs/SelectField";
import { TextField } from "../../src/renderer/components/Properties/inputs/TextField";
import { DocumentActiveContext } from "../../src/renderer/tabs/DocumentActiveContext";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A page with a focused button that opens the menu, as a right-click does. */
function Page({
  children,
  onSettle,
  onClose,
  active = true,
  focusFirst = false,
}: {
  children: ReactNode;
  onSettle?: () => void;
  onClose?: () => void;
  active?: boolean;
  focusFirst?: boolean;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <DocumentActiveContext.Provider value={active}>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <ContextMenu
          x={20}
          y={30}
          label="Image"
          focusFirst={focusFirst}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
          {...(onSettle !== undefined ? { onSettle } : {})}
        >
          {children}
        </ContextMenu>
      )}
    </DocumentActiveContext.Provider>
  );
}

function openPage(page: JSX.Element): ReturnType<typeof render> {
  const view = render(page);
  const opener = screen.getByRole("button", { name: "Open" });
  opener.focus();
  fireEvent.click(opener);
  return view;
}

/** One of the menu, or of the page around it. */
const button = (name: string): HTMLElement =>
  screen.queryByRole("menuitem", { name }) ??
  screen.getByRole("button", { name });
const item = (name: string): HTMLElement =>
  screen.getByRole("menuitem", { name });
const theMenu = (): HTMLElement => screen.getByRole("menu", { name: "Image" });
const isOpen = (): boolean => screen.queryByRole("menu") !== null;
/** Presses a key where the focus is; false when its default was prevented. */
const press = (key: string, init: object = {}): boolean =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
const layer = (): HTMLElement => {
  const el = theMenu().parentElement;
  if (el === null) throw new Error("the menu has no layer");
  return el;
};

const noop = (): void => {};

describe("items and closing", () => {
  it("an item runs and closes the menu; a gray one does neither", () => {
    const onSelect = vi.fn();
    openPage(
      <Page>
        <MenuItem label="Crop…" onSelect={onSelect} />
        <MenuItem label="Unmerge" disabled onSelect={onSelect} />
      </Page>,
    );
    fireEvent.click(item("Unmerge"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);
    fireEvent.click(item("Crop…"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
  });

  it("a shortcut stands beside its label, not in its name", () => {
    openPage(
      <Page>
        <MenuButton label="Flip H" shortcut="H" onPress={noop} />
        <MenuItem label="Delete" shortcut="⌫" onSelect={noop} />
      </Page>,
    );
    expect(button("Flip H").textContent).toBe("Flip HH");
    expect(item("Delete").textContent).toBe("Delete⌫");
  });

  it("a button and a check stay open, unless the button closes", () => {
    const onRotate = vi.fn();
    const onOuter = vi.fn();
    const onText = vi.fn();
    openPage(
      <Page>
        <MenuRow>
          <MenuButton label="Rotate 90°" onPress={onRotate} />
          <MenuButton label="Flip H" disabled onPress={onRotate} />
          <MenuButton label="Text" closes onPress={onText} />
        </MenuRow>
        <MenuCheck label="Outer gutter" checked onChange={onOuter} />
      </Page>,
    );
    fireEvent.click(button("Rotate 90°"));
    fireEvent.click(button("Rotate 90°"));
    fireEvent.click(button("Flip H"));
    expect(onRotate).toHaveBeenCalledTimes(2);
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", {
        name: "Outer gutter",
        checked: true,
      }),
    );
    expect(onOuter).toHaveBeenCalledWith(false);
    expect(isOpen()).toBe(true);
    fireEvent.click(button("Text"));
    expect(onText).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
  });

  it.each([
    ["left", 0],
    ["middle", 1],
    ["right", 2],
  ])("a %s press outside closes it at once", (_name, pressed) => {
    openPage(
      <Page>
        <MenuItem label="Crop…" onSelect={noop} />
      </Page>,
    );
    fireEvent.pointerDown(item("Crop…"), { button: pressed });
    expect(isOpen()).toBe(true);
    // Prevented: the press would go on to focus or drag what is below.
    expect(fireEvent.pointerDown(layer(), { button: pressed })).toBe(false);
    expect(isOpen()).toBe(false);
  });

  it("closes when its tab goes to the background", () => {
    const page = (active: boolean): JSX.Element => (
      <Page active={active}>
        <MenuItem label="Crop…" onSelect={noop} />
      </Page>
    );
    const { rerender } = openPage(page(true));
    expect(isOpen()).toBe(true);
    rerender(page(false));
    expect(isOpen()).toBe(false);
  });
});

describe("what the page notices", () => {
  it("no press, click or key in the menu reaches it", () => {
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    render(
      <div
        onClick={seen}
        onDoubleClick={seen}
        onPointerDown={seen}
        onContextMenu={seen}
        onKeyDown={seen}
      >
        <ContextMenu x={0} y={0} label="Image" onClose={noop}>
          <MenuButton label="Fit" onPress={noop} />
        </ContextMenu>
      </div>,
    );
    for (const target of [button("Fit"), layer()]) {
      fireEvent.pointerDown(target);
      fireEvent.click(target);
      fireEvent.doubleClick(target);
      fireEvent.contextMenu(target);
    }
    for (const key of ["r", " ", "Enter", "ArrowDown", "Escape", "Delete"]) {
      fireEvent.keyDown(button("Fit"), { key });
    }
    window.removeEventListener("keydown", seen);
    expect(seen).not.toHaveBeenCalled();
  });

  it("hears that Space was let go, or the hand tool would stay on", () => {
    const seen = vi.fn();
    openPage(
      <Page>
        <MenuButton label="Fit" onPress={noop} />
      </Page>,
    );
    window.addEventListener("keyup", seen);
    fireEvent.keyUp(theMenu(), { key: " ", code: "Space" });
    window.removeEventListener("keyup", seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("only fields with a caret get the system's menu", () => {
    openPage(
      <Page>
        <MenuButton label="Fit" onPress={noop} />
        <MenuFields>
          <TextField label="Text" value="A" onChange={noop} />
          <TextField label="Note" value="B" onChange={noop} multiline />
          <ColorField label="Color" value="#112233" onChange={noop} />
        </MenuFields>
        <MenuStepper
          label="Size"
          value={12}
          step={1}
          min={4}
          max={144}
          onChange={noop}
        />
      </Page>,
    );
    const opensSystemMenu = (label: string): boolean =>
      fireEvent.contextMenu(screen.getByLabelText(label, { selector: "*" }));
    expect(fireEvent.contextMenu(button("Fit"))).toBe(false);
    expect(fireEvent.contextMenu(theMenu())).toBe(false);
    expect(opensSystemMenu("Color")).toBe(false);
    expect(opensSystemMenu("Color hex")).toBe(true);
    expect(opensSystemMenu("Text")).toBe(true);
    expect(opensSystemMenu("Note")).toBe(true);
    expect(fireEvent.contextMenu(screen.getByRole("spinbutton"))).toBe(true);
  });
});

describe("focus", () => {
  it("is in the menu while it is open, and back where it was after", () => {
    openPage(
      <Page>
        <MenuItem label="Crop…" onSelect={noop} />
      </Page>,
    );
    expect(document.activeElement).toBe(theMenu());
    press("Escape");
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(button("Open"));
  });

  it.each([
    [
      "the end of the words",
      <TextField label="Text" value="abc" onChange={noop} />,
      3,
    ],
    [
      "the end of several lines",
      <TextField label="Text" value={"ab\ncd"} multiline onChange={noop} />,
      5,
    ],
  ])(
    "starts at %s in the first field, and goes back after",
    (_, field, caret) => {
      openPage(
        <Page focusFirst>
          {field}
          <TextField label="Note" value="" onChange={noop} />
        </Page>,
      );
      const words = screen.getByLabelText<HTMLInputElement>("Text");
      expect(document.activeElement).toBe(words);
      expect([words.selectionStart, words.selectionEnd]).toEqual([
        caret,
        caret,
      ]);
      press("Escape");
      expect(document.activeElement).toBe(button("Open"));
    },
  );

  it("is given back before a field opened by a command asks for it", () => {
    const focusSeen: (Element | null)[] = [];
    function Opened(): JSX.Element {
      useLayoutEffect(() => {
        focusSeen.push(document.activeElement);
      }, []);
      return <input aria-label="New text" />;
    }
    function Canvas(): JSX.Element {
      const [adding, setAdding] = useState(false);
      return (
        <>
          <Page>
            <MenuItem label="Text" onSelect={() => setAdding(true)} />
          </Page>
          {adding && <Opened />}
        </>
      );
    }
    openPage(<Canvas />);
    item("Text").focus();
    fireEvent.click(item("Text"));
    expect(focusSeen).toEqual([button("Open")]);
  });

  it("goes to the menu when the focused control disappears", () => {
    function Panel(): JSX.Element {
      const [merged, setMerged] = useState(true);
      return (
        <Page>
          {merged && (
            <MenuButton label="Unmerge" onPress={() => setMerged(false)} />
          )}
          <MenuItem label="Delete panel" onSelect={noop} />
        </Page>
      );
    }
    openPage(<Panel />);
    button("Unmerge").focus();
    fireEvent.click(button("Unmerge"));
    expect(document.activeElement).toBe(theMenu());
    press("ArrowDown");
    expect(document.activeElement).toBe(item("Delete panel"));
  });

  // A click between two fields has the page focused while the first is saved.
  // jsdom moves the focus without that moment, so it is taken apart here.
  it("isn't taken by the menu between an edited field and the next", () => {
    function Label(): JSX.Element {
      const [saves, setSaves] = useState(0);
      return (
        <Page onSettle={() => setSaves(saves + 1)}>
          <TextField label="Text" value={`${saves}`} onChange={noop} />
          <TextField label="Note" value="" onChange={noop} />
        </Page>
      );
    }
    openPage(<Label />);
    const text = screen.getByLabelText("Text");
    act(() => text.focus());
    const onMenuFocus = vi.fn();
    theMenu().addEventListener("focus", onMenuFocus);
    act(() => text.blur());
    fireEvent.focusOut(text, { relatedTarget: screen.getByLabelText("Note") });
    expect(onMenuFocus).not.toHaveBeenCalled();
  });
});

describe("keys", () => {
  function openFullMenu(): void {
    openPage(
      <Page>
        <MenuRow>
          <MenuButton label="Rotate 90°" shortcut="R" onPress={noop} />
          <MenuButton label="Flip H" shortcut="H" onPress={noop} />
          <MenuButton label="Reset" disabled onPress={noop} />
        </MenuRow>
        <MenuDivider />
        <MenuFields>
          <TextField label="Text" value="A" onChange={noop} />
          <SelectField
            label="Unit"
            value="um"
            options={[
              { value: "um", label: "µm" },
              { value: "nm", label: "nm" },
            ]}
            onChange={noop}
          />
        </MenuFields>
        <MenuItem label="Delete" shortcut="⌫" onSelect={noop} />
      </Page>,
    );
  }
  const focused = (): string | null =>
    document.activeElement?.getAttribute("aria-label") ??
    document.activeElement?.firstChild?.textContent ??
    null;

  it("up and down move between rows and wrap", () => {
    openFullMenu();
    const visited = (key: string): (string | null)[] =>
      Array.from({ length: 5 }, () => {
        press(key);
        return focused();
      });
    expect(visited("ArrowDown")).toEqual([
      "Rotate 90°",
      "Text",
      "Unit",
      "Delete",
      "Rotate 90°",
    ]);
    expect(visited("ArrowUp")).toEqual([
      "Delete",
      "Unit",
      "Text",
      "Rotate 90°",
      "Delete",
    ]);
  });

  it("up from the menu itself goes to the last row", () => {
    openFullMenu();
    press("ArrowUp");
    expect(focused()).toBe("Delete");
  });

  it("left and right stay in the row, gray buttons included", () => {
    openFullMenu();
    press("ArrowDown");
    const visited = ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft"].map(
      (key) => {
        press(key);
        return focused();
      },
    );
    expect(visited).toEqual(["Flip H", "Reset", "Rotate 90°", "Reset"]);
  });

  it("a field keeps the arrows it needs", () => {
    openPage(
      <Page>
        <MenuFields>
          <TextField label="Text" value="A" onChange={noop} />
          <TextField label="Note" value="B" onChange={noop} multiline />
          <SelectField
            label="Unit"
            value="um"
            options={[{ value: "um", label: "µm" }]}
            onChange={noop}
          />
        </MenuFields>
        <MenuStepper
          label="Size"
          value={12}
          step={1}
          min={4}
          max={144}
          onChange={noop}
        />
      </Page>,
    );
    const kept = (field: HTMLElement): string[] =>
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].filter((key) => {
        field.focus();
        return press(key) && document.activeElement === field;
      });
    const sideways = ["ArrowLeft", "ArrowRight"];
    const upDown = ["ArrowUp", "ArrowDown"];
    expect(kept(screen.getByLabelText("Text"))).toEqual(sideways);
    expect(kept(screen.getByLabelText("Note"))).toEqual([
      ...sideways,
      ...upDown,
    ]);
    // Up and down would change the unit or the number: they move on, as from a
    // button.
    const unit = screen.getByLabelText("Unit");
    expect(kept(unit)).toEqual([]);
    const size = screen.getByRole("spinbutton");
    expect(kept(size)).toEqual(sideways);
    size.focus();
    for (const key of upDown) {
      expect(press(key, { shiftKey: true })).toBe(false);
      expect(document.activeElement).toBe(size);
    }
  });

  it("a list still opens from the keyboard", () => {
    const seen = vi.fn();
    openFullMenu();
    const unit = screen.getByLabelText("Unit");
    unit.focus();
    // The hand tool listens for Space there, and cancels it for most targets.
    window.addEventListener("keydown", seen);
    expect(press(" ", { code: "Space" })).toBe(true);
    expect(press("ArrowDown", { altKey: true })).toBe(true);
    window.removeEventListener("keydown", seen);
    expect(seen).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(unit);
    expect(isOpen()).toBe(true);
  });

  it("Tab goes through every control and around", () => {
    openFullMenu();
    const forward = Array.from({ length: 7 }, () => {
      press("Tab");
      return focused();
    });
    expect(forward).toEqual([
      "Rotate 90°",
      "Flip H",
      "Reset",
      "Text",
      "Unit",
      "Delete",
      "Rotate 90°",
    ]);
    press("Tab", { shiftKey: true });
    expect(focused()).toBe("Delete");
    press("Tab", { shiftKey: true });
    expect(focused()).toBe("Unit");
  });

  it("leaves Enter and Space on a button to the button", () => {
    openFullMenu();
    press("ArrowDown");
    expect(press("Enter")).toBe(true);
    expect(press(" ")).toBe(true);
    expect(isOpen()).toBe(true);
  });

  it.each(["Text", "Note", "Size"])(
    "Enter in the %s field saves and closes",
    (label) => {
      const onSettle = vi.fn();
      openPage(
        <Page onSettle={onSettle}>
          <MenuFields>
            <TextField label="Text" value="A" onChange={noop} />
            <TextField label="Note" value="B" onChange={noop} multiline />
          </MenuFields>
          <MenuStepper
            label="Size"
            value={12}
            step={1}
            min={4}
            max={144}
            onChange={noop}
          />
        </Page>,
      );
      screen.getByLabelText(label, { selector: "input, textarea" }).focus();
      // Prevented: the rest of the press would go to the button that gets the
      // focus back.
      expect(press("Enter")).toBe(false);
      expect(onSettle).toHaveBeenCalled();
      expect(isOpen()).toBe(false);
    },
  );

  it("Shift+Enter is a new line where there can be one", () => {
    openPage(
      <Page>
        <TextField label="Text" value="" onChange={noop} multiline />
        <TextField label="Letter" value="" onChange={noop} />
      </Page>,
    );
    screen.getByLabelText("Text").focus();
    expect(press("Enter", { shiftKey: true })).toBe(true);
    expect(isOpen()).toBe(true);
    screen.getByLabelText("Letter").focus();
    press("Enter", { shiftKey: true });
    expect(isOpen()).toBe(false);
  });

  it("Enter that ends an input method's word keeps the menu open", () => {
    openFullMenu();
    screen.getByLabelText("Text").focus();
    press("Enter", { isComposing: true });
    expect(isOpen()).toBe(true);
  });
});

describe("undo steps", () => {
  /** What happens, in order: edits, commands, settling and closing. */
  function openLogged(children: (log: string[]) => ReactNode): string[] {
    const log: string[] = [];
    openPage(
      <Page
        onSettle={() => log.push("settle")}
        onClose={() => log.push("close")}
      >
        {children(log)}
      </Page>,
    );
    return log;
  }

  it("a command is apart from what was pending and from what follows", () => {
    const log = openLogged((l) => (
      <>
        <MenuButton label="Rotate 90°" onPress={() => l.push("rotate")} />
        <MenuCheck
          label="Halo"
          checked={false}
          onChange={() => l.push("halo")}
        />
        <MenuItem label="Duplicate" onSelect={() => l.push("duplicate")} />
      </>
    ));
    fireEvent.click(button("Rotate 90°"));
    expect(log).toEqual(["settle", "rotate", "settle"]);
    log.length = 0;
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Halo" }));
    expect(log).toEqual(["settle", "halo", "settle"]);
    log.length = 0;
    fireEvent.click(item("Duplicate"));
    expect(log.slice(0, 3)).toEqual(["settle", "duplicate", "settle"]);
    expect(log.at(-1)).toBe("close");
  });

  it("presses on the same + are one step, and the next − another", () => {
    const log = openLogged((l) => (
      <>
        <MenuStepper
          label="Size"
          value={8}
          step={1}
          min={1}
          max={20}
          onChange={(n) => l.push(String(n))}
        />
        <MenuButton label="Rotate 90°" onPress={() => l.push("rotate")} />
      </>
    ));
    const more = button("Increase size");
    for (let i = 0; i < 3; i++) fireEvent.click(more);
    fireEvent.click(button("Decrease size"));
    fireEvent.click(button("Rotate 90°"));
    fireEvent.click(more);
    expect(log).toEqual([
      ...["settle", "9", "9", "9"],
      ...["settle", "7"],
      ...["settle", "rotate", "settle"],
      ...["settle", "9"],
    ]);
    fireEvent.keyDown(theMenu(), { key: "Escape" });
    expect(log.slice(-2)).toEqual(["settle", "close"]);
  });

  it("a visit to the color picker is saved when the picker closes", () => {
    const log = openLogged((l) => (
      <MenuFields>
        <ColorField label="Color" value="#000000" onChange={(c) => l.push(c)} />
      </MenuFields>
    ));
    const swatch = screen.getByLabelText("Color");
    fireEvent.input(swatch, { target: { value: "#111111" } });
    fireEvent.input(swatch, { target: { value: "#222222" } });
    expect(log).toEqual(["#111111", "#222222"]);
    act(() => {
      swatch.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(log).toEqual(["#111111", "#222222", "settle"]);
  });

  it("a choice from a list is saved after it is made", () => {
    const log = openLogged((l) => (
      <MenuFields>
        <SelectField
          label="Unit"
          value="um"
          options={[
            { value: "um", label: "µm" },
            { value: "nm", label: "nm" },
          ]}
          onChange={(u) => l.push(u)}
        />
      </MenuFields>
    ));
    fireEvent.change(screen.getByLabelText("Unit"), {
      target: { value: "nm" },
    });
    expect(log.slice(log.indexOf("nm"))).toEqual(["nm", "settle"]);
  });

  it("typing is saved when the focus moves on, or the menu closes", () => {
    const log = openLogged((l) => (
      <MenuFields>
        <TextField label="Text" value="" onChange={(t) => l.push(t)} />
        <TextField label="Note" value="" onChange={(t) => l.push(t)} />
      </MenuFields>
    ));
    const text = screen.getByLabelText("Text");
    text.focus();
    log.length = 0;
    fireEvent.input(text, { target: { value: "a" } });
    fireEvent.input(text, { target: { value: "ab" } });
    expect(log).toEqual(["a", "ab"]);
    act(() => screen.getByLabelText("Note").focus());
    expect(log).toEqual(["a", "ab", "settle"]);
    fireEvent.pointerDown(layer());
    expect(log).toEqual(["a", "ab", "settle", "settle", "close"]);
  });

  it("the arrows of a number field end nothing, leaving it does", () => {
    const log = openLogged((l) => (
      <MenuFields>
        <NumberField
          label="Length"
          value={5}
          onChange={(n) => l.push(String(n))}
        />
        <TextField label="Note" value="" onChange={noop} />
      </MenuFields>
    ));
    const length = () => screen.getByLabelText("Length");
    /** Each step sends a native `change`, as Chromium does. */
    function step(): void {
      act(() => length().focus());
      log.length = 0;
      for (const value of ["6", "7", "8"]) {
        fireEvent.input(length(), { target: { value } });
        act(() => {
          length().dispatchEvent(new Event("change", { bubbles: true }));
        });
      }
      expect(log).toEqual(["6", "7", "8"]);
      log.length = 0;
    }
    step();
    act(() => screen.getByLabelText("Note").focus());
    expect(log).toEqual(["settle"]);
    step();
    fireEvent.keyDown(length(), { key: "Escape" });
    expect(log.slice(0, 2)).toEqual(["settle", "close"]);
    fireEvent.click(button("Open"));
    step();
    fireEvent.pointerDown(layer());
    expect(log.slice(0, 2)).toEqual(["settle", "close"]);
  });

  it("typing isn't over when the user switches to another app", () => {
    const log = openLogged((l) => (
      <MenuFields>
        <TextField label="Text" value="A" onChange={noop} multiline />
        <TextField label="Note" value="" onChange={noop} />
        <ColorField label="Color" value="#000000" onChange={(c) => l.push(c)} />
        <SelectField
          label="Unit"
          value="um"
          options={[
            { value: "um", label: "µm" },
            { value: "nm", label: "nm" },
          ]}
          onChange={(u) => l.push(u)}
        />
      </MenuFields>
    ));
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    // The browser fires it before the blur of a field that was typed in.
    const change = (el: HTMLElement): void => {
      act(() => el.focus());
      log.length = 0;
      act(() => {
        el.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };
    const text = screen.getByLabelText("Text");
    change(text);
    fireEvent.blur(text);
    expect(log).toEqual([]);
    // The system's color panel can have the focus when it closes.
    change(screen.getByLabelText("Color"));
    expect(log).toEqual(["settle"]);
    change(screen.getByLabelText("Unit"));
    expect(log.at(-1)).toBe("settle");
    hasFocus.mockReturnValue(true);
    act(() => text.focus());
    log.length = 0;
    act(() => screen.getByLabelText("Note").focus());
    expect(log).toEqual(["settle"]);
  });
});

describe("MenuStepper", () => {
  function Sized({ start }: { start: number }): JSX.Element {
    const [size, setSize] = useState(start);
    return (
      <Page>
        <MenuStepper
          label="Size"
          value={size}
          step={4}
          min={4}
          max={20}
          unit="px"
          onChange={setSize}
        />
      </Page>
    );
  }
  const field = (): HTMLInputElement =>
    screen.getByRole<HTMLInputElement>("spinbutton", { name: "Size" });

  it("steps up to its ends, where the button is gray", () => {
    openPage(<Sized start={14} />);
    const more = button("Increase size");
    const less = button("Decrease size");
    fireEvent.click(more);
    expect(field().value).toBe("18");
    expect(more.getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(more);
    expect(field().value).toBe("20");
    expect(more.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(more);
    expect(field().value).toBe("20");
    for (let i = 0; i < 4; i++) fireEvent.click(less);
    expect(field().value).toBe("4");
    expect(less.getAttribute("aria-disabled")).toBe("true");
  });

  it("lets a number be typed digit by digit, and limits it after", () => {
    openPage(<Sized start={14} />);
    field().focus();
    fireEvent.input(field(), { target: { value: "" } });
    expect(field().value).toBe("");
    fireEvent.input(field(), { target: { value: "1" } });
    expect(field().value).toBe("1");
    fireEvent.input(field(), { target: { value: "12" } });
    act(() => theMenu().focus());
    expect(field().value).toBe("12");
    fireEvent.input(field(), { target: { value: "500" } });
    fireEvent.blur(field());
    expect(field().value).toBe("20");
  });
});

describe("its place", () => {
  it("moves into the window, and again when its content or the window changes", () => {
    const observers = new Map<Element, () => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: () => void) {}
        observe(el: Element): void {
          observers.set(el, this.callback);
        }
        disconnect = noop;
      },
    );
    vi.stubGlobal("innerWidth", 1000);
    vi.stubGlobal("innerHeight", 700);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(240);
    const height = vi
      .spyOn(Element.prototype, "scrollHeight", "get")
      .mockReturnValue(300);
    render(
      <ContextMenu x={900} y={600} label="Image" onClose={noop}>
        <MenuItem label="Crop…" onSelect={noop} />
      </ContextMenu>,
    );
    expect(theMenu().style.left).toBe("752px");
    expect(theMenu().style.top).toBe("392px");
    height.mockReturnValue(400);
    act(() => observers.get(theMenu())?.());
    expect(theMenu().style.top).toBe("292px");
    vi.stubGlobal("innerHeight", 500);
    act(() => observers.get(layer())?.());
    expect(theMenu().style.top).toBe("92px");
    expect(theMenu().style.maxHeight).toBe("484px");
  });
});
