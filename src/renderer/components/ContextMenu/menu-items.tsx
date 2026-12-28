import { useId, type ReactNode } from "react";
import { clamp } from "../../render/coords";
import { MixedNote } from "../Properties/inputs/MixedNote";
import { NumberInput } from "../Properties/inputs/NumberField";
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
  title?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export function MenuItem({
  label,
  shortcut,
  title,
  disabled = false,
  danger = false,
  onSelect,
}: ItemProps): JSX.Element {
  const menu = useMenu();
  return (
    <button
      type="button"
      role={menu.hasFields ? undefined : "menuitem"}
      className={danger ? "menu-item is-danger" : "menu-item"}
      title={title}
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
  isMixed = false,
  children,
}: {
  label?: string;
  /** Several objects differ, so that none of the choices is pressed. */
  isMixed?: boolean;
  children: ReactNode;
}): JSX.Element {
  const mixedId = useId();
  return (
    <div
      className="menu-row"
      role="group"
      aria-label={label}
      aria-describedby={isMixed ? mixedId : undefined}
    >
      {label !== undefined && (
        <span className="menu-label">
          {label}
          {isMixed && <MixedNote id={mixedId} />}
        </span>
      )}
      <div className="seg">{children}</div>
    </div>
  );
}

interface ButtonProps {
  label: string;
  shortcut?: string;
  title?: string;
  pressed?: boolean;
  /** One of several in its row that exclude each other. */
  isChoice?: boolean;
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
  isChoice = false,
  disabled = false,
  closes = false,
  onPress,
}: ButtonProps): JSX.Element {
  const menu = useMenu();
  const role =
    pressed === undefined
      ? "menuitem"
      : isChoice
        ? "menuitemradio"
        : "menuitemcheckbox";
  return (
    <button
      type="button"
      className="btn"
      title={title}
      {...(menu.hasFields
        ? { "aria-pressed": pressed }
        : { role, "aria-checked": pressed })}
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
  /** Null for several objects that differ; a press turns it on for all. */
  checked: boolean | null;
  onChange: (checked: boolean) => void;
}): JSX.Element {
  const menu = useMenu();
  return (
    <button
      type="button"
      role={menu.hasFields ? "checkbox" : "menuitemcheckbox"}
      className="menu-item"
      aria-checked={checked ?? "mixed"}
      onClick={() => menu.run(() => onChange(checked !== true))}
    >
      {label}
      {checked === null && (
        <span className="menu-mixed" aria-hidden="true">
          Mixed
        </span>
      )}
      <span className="menu-check" aria-hidden="true">
        {checked === null ? "–" : checked && "✓"}
      </span>
    </button>
  );
}

interface StepperProps {
  label: string;
  /** Null for several objects that differ: there is nothing to step from. */
  value: number | null;
  step: number;
  min: number;
  max: number;
  unit?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function MenuStepper({
  label,
  value,
  step,
  min,
  max,
  unit,
  disabled = false,
  onChange,
}: StepperProps): JSX.Element {
  const menu = useMenu();

  function stepButton(name: string, sign: string, by: number): JSX.Element {
    const button = `${name} ${label.toLowerCase()}`;
    const next = value === null ? null : clamp(value + by, min, max);
    const isGray = disabled || next === null || next === value;
    return (
      <button
        type="button"
        className="btn btn-icon"
        aria-label={button}
        aria-disabled={isGray}
        onClick={() => {
          if (!isGray) menu.step(button, () => onChange(next));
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
      <NumberInput
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        isGray={disabled}
        {...(value === null ? { placeholder: "Mixed" } : {})}
        onChange={onChange}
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
