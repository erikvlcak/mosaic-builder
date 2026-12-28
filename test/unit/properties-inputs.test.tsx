// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NumberField } from "../../src/renderer/components/Properties/inputs/NumberField";
import { TextField } from "../../src/renderer/components/Properties/inputs/TextField";
import { ColorField } from "../../src/renderer/components/Properties/inputs/ColorField";
import { SelectField } from "../../src/renderer/components/Properties/inputs/SelectField";
import { CornerField } from "../../src/renderer/components/Properties/inputs/CornerField";

// NOTE on test mechanisms:
//   - userEvent.type/click/selectOptions: preferred where supported.
//   - fireEvent.change: used for NumberField (jsdom doesn't support selection
//     APIs on <input type="number">, so userEvent.clear+type misbehaves). It
//     sets the DOM value directly, which is what a paste/instant-set would do.

const noop = (): void => {};

describe("NumberField", () => {
  it("clamps within [min,max] and calls onChange with parsed number", () => {
    const onChange = vi.fn();
    render(
      <NumberField
        label="Size"
        value={10}
        min={1}
        max={20}
        onChange={onChange}
      />,
    );
    const input = screen.getByLabelText("Size");
    fireEvent.change(input, { target: { value: "15" } });
    expect(onChange).toHaveBeenLastCalledWith(15);
    fireEvent.change(input, { target: { value: "999" } });
    expect(onChange).toHaveBeenLastCalledWith(20);
  });

  it("ignores non-numeric input (does not call onChange with NaN)", () => {
    const onChange = vi.fn();
    render(<NumberField label="X" value={5} onChange={onChange} />);
    const input = screen.getByLabelText("X");
    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.change(input, { target: { value: "" } });
    for (const c of onChange.mock.calls) expect(Number.isNaN(c[0])).toBe(false);
  });

  it("leaves a number below the minimum alone while it is typed", () => {
    render(<ControlledNumber />);
    const input = screen.getByLabelText<HTMLInputElement>("Length");
    for (const typed of ["", "0", "0.5"]) {
      fireEvent.input(input, { target: { value: typed } });
      expect(input.value).toBe(typed);
    }
    expect(screen.getByText("Now 0.5")).toBeTruthy();
    fireEvent.input(input, { target: { value: "0" } });
    fireEvent.blur(input);
    expect(input.value).toBe("0.001");
  });

  it("takes no step below the minimum", () => {
    render(<ControlledNumber />);
    const input = screen.getByLabelText<HTMLInputElement>("Length");
    fireEvent.input(input, { target: { value: "1" } });
    // Unlike typing, a step of the arrows is a plain Event.
    fireEvent.change(input, { target: { value: "0" } });
    expect(input.value).toBe("1");
    expect(screen.getByText("Now 1")).toBeTruthy();
  });

  // The browser counts its steps from `min`: 100 down would be 99.001.
  it("leaves out a minimum that lies between two steps", () => {
    const minOf = (min: number, step: number): string | null => {
      const { unmount } = render(
        <NumberField
          label="N"
          value={100}
          min={min}
          step={step}
          onChange={noop}
        />,
      );
      const attribute = screen.getByLabelText("N").getAttribute("min");
      unmount();
      return attribute;
    };
    expect(minOf(0.001, 1)).toBeNull();
    expect(minOf(4, 1)).toBe("4");
    expect(minOf(10, 5)).toBe("10");
  });

  it("shows a value that changes while it has the focus", () => {
    render(<ControlledNumber />);
    const input = screen.getByLabelText<HTMLInputElement>("Length");
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(screen.getByText("Undo"));
    expect(input.value).toBe("100");
  });
});

function ControlledNumber(): JSX.Element {
  const [v, setV] = useState(100);
  return (
    <>
      <NumberField label="Length" value={v} min={0.001} onChange={setV} />
      <span>Now {v}</span>
      <button onClick={() => setV(100)}>Undo</button>
    </>
  );
}

function ControlledText({
  onChange,
}: {
  onChange: (s: string) => void;
}): JSX.Element {
  const [v, setV] = useState("");
  return (
    <TextField
      label="Caption"
      value={v}
      onChange={(s) => {
        setV(s);
        onChange(s);
      }}
    />
  );
}

describe("TextField", () => {
  it("emits each typed character via onChange", async () => {
    const onChange = vi.fn();
    render(<ControlledText onChange={onChange} />);
    const input = screen.getByLabelText("Caption");
    await userEvent.type(input, "hi");
    expect(onChange).toHaveBeenCalledWith("h");
    expect(onChange).toHaveBeenCalledWith("hi");
  });
});

function ControlledColor({
  onChange,
  onBlur = noop,
}: {
  onChange?: (hex: string) => void;
  onBlur?: () => void;
}): JSX.Element {
  const [v, setV] = useState("#FF0000");
  return (
    <ColorField
      label="C"
      value={v}
      onChange={(hex) => {
        setV(hex);
        onChange?.(hex);
      }}
      onBlur={onBlur}
    />
  );
}

describe("ColorField", () => {
  it("rejects invalid hex from the text input", () => {
    const onChange = vi.fn();
    render(<ColorField label="C" value="#FF0000" onChange={onChange} />);
    const text = screen.getByLabelText("C hex");
    fireEvent.change(text, { target: { value: "not-a-color" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(text, { target: { value: "#00FF00" } });
    expect(onChange).toHaveBeenLastCalledWith("#00FF00");
  });

  it("lets a hex be typed, and emits it once it is whole", async () => {
    const onChange = vi.fn();
    render(<ControlledColor onChange={onChange} />);
    const text = screen.getByLabelText<HTMLInputElement>("C hex");
    await userEvent.clear(text);
    await userEvent.type(text, "#00ff0");
    expect(text.value).toBe("#00ff0");
    // "#00f" is a whole color too.
    expect(onChange.mock.calls).toEqual([["#0000ff"]]);
    await userEvent.type(text, "0");
    expect(onChange).toHaveBeenLastCalledWith("#00ff00");
    expect(text.value).toBe("#00ff00");
  });

  it.each([
    ["FF8800", "#FF8800"],
    ["#F80", "#FF8800"],
    ["f80", "#ff8800"],
    [" #FF8800 ", "#FF8800"],
  ])("takes a pasted %j", (pasted, hex) => {
    const onChange = vi.fn();
    render(<ControlledColor onChange={onChange} />);
    const text = screen.getByLabelText<HTMLInputElement>("C hex");
    fireEvent.change(text, { target: { value: pasted } });
    expect(onChange.mock.calls).toEqual([[hex]]);
    // What is typed stays as it is until the field is left.
    expect(text.value).toBe(pasted);
    fireEvent.blur(text);
    expect(text.value).toBe(hex);
  });

  it("takes a transparent hex without its # only where it can be transparent", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ColorField label="C" value="#FF0000" onChange={onChange} />,
    );
    const paste = (value: string): void => {
      fireEvent.change(screen.getByLabelText("C hex"), { target: { value } });
    };
    paste("FF880080");
    expect(onChange).not.toHaveBeenCalled();
    rerender(
      <ColorField label="C" value="#FF0000" allowAlpha onChange={onChange} />,
    );
    paste("00880080");
    expect(onChange.mock.calls).toEqual([["#00880080"]]);
  });

  it("goes back to the last whole hex when it is left", async () => {
    const onBlur = vi.fn();
    render(<ControlledColor onBlur={onBlur} />);
    const text = screen.getByLabelText<HTMLInputElement>("C hex");
    await userEvent.type(text, "{Backspace}{Backspace}");
    expect(text.value).toBe("#FF00");
    fireEvent.blur(text);
    expect(text.value).toBe("#FF0000");
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("shows a color that changes while a hex is typed", async () => {
    render(<ControlledColor />);
    const text = screen.getByLabelText<HTMLInputElement>("C hex");
    await userEvent.type(text, "{Backspace}");
    fireEvent.change(screen.getByLabelText("C"), {
      target: { value: "#0000ff" },
    });
    expect(text.value).toBe("#0000ff");
  });

  it("offers a transparent toggle only with allowAlpha", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ColorField label="Bg" value="#FF0000" onChange={onChange} />,
    );
    expect(screen.queryByLabelText("Bg transparent")).toBeNull();

    rerender(
      <ColorField label="Bg" value="#FF0000" allowAlpha onChange={onChange} />,
    );
    const toggle = screen.getByLabelText("Bg transparent");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith("#FFFFFF00");

    rerender(
      <ColorField
        label="Bg"
        value="#12345600"
        allowAlpha
        onChange={onChange}
      />,
    );
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith("#123456");
  });
});

describe("a value that isn't one of the choices", () => {
  it.each([
    [null, "Mixed"],
    ["Gill Sans", "Gill Sans"],
  ])("a list with %s shows %s", (value, shown) => {
    const options = [{ value: "Arial", label: "Arial" }];
    render(
      <SelectField<string>
        label="Font"
        value={value}
        options={options}
        onChange={() => {}}
      />,
    );
    const list = screen.getByLabelText<HTMLSelectElement>("Font");
    expect(list.selectedOptions[0]?.textContent).toBe(shown);
  });

  it("a color field without one color says Mixed", () => {
    render(<ColorField label="Color" value={null} onChange={() => {}} />);
    expect(screen.getByPlaceholderText("Mixed")).toBeTruthy();
  });
});

describe("SelectField", () => {
  it("emits the chosen value", async () => {
    const onChange = vi.fn();
    render(
      <SelectField
        label="Fit"
        value="contain"
        options={
          [
            { value: "contain", label: "Contain" },
            { value: "cover", label: "Cover" },
          ] as const
        }
        onChange={onChange}
      />,
    );
    await userEvent.selectOptions(screen.getByLabelText("Fit"), "cover");
    expect(onChange).toHaveBeenLastCalledWith("cover");
  });
});

describe("CornerField", () => {
  it("emits the picked corner", async () => {
    const onChange = vi.fn();
    render(<CornerField label="Corner" value="tl" onChange={onChange} />);
    await userEvent.click(screen.getByLabelText("Bottom-right"));
    expect(onChange).toHaveBeenLastCalledWith("br");
  });
});
