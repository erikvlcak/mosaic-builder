import { useState, type ReactNode } from "react";
import { minAttribute } from "../Properties/inputs/NumberField";
import { useMenu } from "./ContextMenu";

/*
 * What a menu is built from (right-click menu, design D3): an item runs and
 * closes the menu, a control changes something and leaves it open.
 *
 * Gray is `aria-disabled`, never `disabled`: a disabled button drops the
 * focus, and the menu's keys with it.
 */

interface ItemProps {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export function MenuItem({
  label,
  shortcut,
  disabled = false,
  danger = false,
  onSelect,
}: ItemProps): JSX.Element {
  const menu = useMenu();
  return (
    <button
      type="button"
      role="menuitem"
      className={danger ? "menu-item is-danger" : "menu-item"}
      aria-disabled={disabled}
      onClick={() => {
        if (disabled) return;
        menu.run(onSelect);
        menu.close();
      }}
    >
      {label}
      <Shortcut keys={shortcut} />
    </button>
  );
}

export function MenuRow({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="menu-row" role="group" aria-label={label}>
      {label !== undefined && <span className="menu-label">{label}</span>}
      <div className="seg">{children}</div>
    </div>
  );
}

interface ButtonProps {
  label: string;
  shortcut?: string;
  title?: string;
  pressed?: boolean;
  disabled?: boolean;
  /** For a command that stands in a row. */
  closes?: boolean;
  onPress: () => void;
}

export function MenuButton({
  label,
  shortcut,
  title,
  pressed,
  disabled = false,
  closes = false,
  onPress,
}: ButtonProps): JSX.Element {
  const menu = useMenu();
  return (
    <button
      type="button"
      className="btn"
      title={title}
      aria-pressed={pressed}
      aria-disabled={disabled}
      onClick={() => {
        if (disabled) return;
        menu.run(onPress);
        if (closes) menu.close();
      }}
    >
      {label}
      <Shortcut keys={shortcut} />
    </button>
  );
}

export function MenuCheck({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}): JSX.Element {
  const menu = useMenu();
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      className="menu-item"
      aria-checked={checked}
      onClick={() => menu.run(() => onChange(!checked))}
    >
      {label}
      <span className="menu-check" aria-hidden="true">
        {checked && "✓"}
      </span>
    </button>
  );
}

interface StepperProps {
  label: string;
  value: number;
  step: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}

export function MenuStepper({
  label,
  value,
  step,
  min,
  max,
  unit,
  onChange,
}: StepperProps): JSX.Element {
  const menu = useMenu();
  // What is being typed. With a minimum of 4, the 1 of "12" would otherwise
  // turn into a 4 under the caret, and the size into 42.
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number): number => Math.min(max, Math.max(min, n));

  function stepButton(name: string, sign: string, by: number): JSX.Element {
    const next = clamp(value + by);
    const atEnd = next === value;
    return (
      <button
        type="button"
        className="btn btn-icon"
        aria-label={`${name} ${label.toLowerCase()}`}
        aria-disabled={atEnd}
        onClick={() => {
          if (!atEnd) menu.run(() => onChange(next));
        }}
      >
        {sign}
      </button>
    );
  }

  return (
    <div className="menu-row" role="group" aria-label={label}>
      <span className="menu-label">{label}</span>
      {stepButton("Decrease", "−", -step)}
      <input
        type="number"
        className="input"
        aria-label={label}
        value={draft ?? value}
        {...minAttribute(min, step)}
        max={max}
        step={step}
        onChange={(e) => {
          const raw = e.currentTarget.value;
          setDraft(raw);
          if (raw !== "") onChange(clamp(Number(raw)));
        }}
        onBlur={() => setDraft(null)}
      />
      {unit !== undefined && <span className="menu-unit">{unit}</span>}
      {stepButton("Increase", "+", step)}
    </div>
  );
}

export function MenuFields({ children }: { children: ReactNode }): JSX.Element {
  return <div className="menu-fields">{children}</div>;
}

export function MenuDivider(): JSX.Element {
  return <div className="menu-divider" role="separator" />;
}

function Shortcut({ keys }: { keys: string | undefined }): JSX.Element | null {
  if (keys === undefined) return null;
  return (
    <span className="menu-shortcut" aria-hidden="true">
      {keys}
    </span>
  );
}
