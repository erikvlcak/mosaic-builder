/**
 * Moving through an open menu with the keyboard. It works on the DOM because
 * the menu also holds form fields it knows nothing about.
 */
const CONTROLS =
  "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";
const ROWS = ".menu-row, .menu-fields > *";
/** A setting of an element, in its row, and its Reset beside that. */
const OWN_ROW = ".own-row";
/** Buttons in lines of so many, all in one row of the menu. */
const GRID = "[data-columns]";

export interface MenuKey {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** Of a group of choices, the one that is pressed. */
export function firstControl(menu: HTMLElement): HTMLElement | null {
  const first = menu.querySelector<HTMLElement>(CONTROLS);
  return pressedIn(first?.closest('[role="group"]')) ?? first;
}

/** A number is replaced by what is typed next. */
export function goTo(control: HTMLElement): void {
  control.focus();
  if (control instanceof HTMLInputElement) control.select();
}

/** A field with a caret: it keeps ←/→, and the system's edit menu. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;
  return (
    target instanceof HTMLInputElement &&
    (target.type === "text" || target.type === "number")
  );
}

/** ↑ and ↓ in a number field, where the browser would change the number. */
export function isNumberStep(e: {
  key: string;
  target: EventTarget | null;
}): boolean {
  return (
    (e.key === "ArrowUp" || e.key === "ArrowDown") &&
    e.target instanceof HTMLInputElement &&
    e.target.type === "number"
  );
}

/** Shift+F10 or a Windows keyboard's Menu key: the menu of what is selected. */
export function isMenuKey(e: MenuKey): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  return e.shiftKey ? e.key === "F10" : e.key === "ContextMenu";
}

/** The control a key moves to, or null when the key isn't the menu's. */
export function controlForKey(
  menu: HTMLElement,
  e: MenuKey,
): HTMLElement | null {
  const controls = Array.from(menu.querySelectorAll<HTMLElement>(CONTROLS));
  const current = controls.find((c) => c === document.activeElement);
  if (e.key === "Tab") {
    return neighbour(controls, current, e.shiftKey ? -1 : 1);
  }
  if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return null;
  const vertical = e.key === "ArrowDown" || e.key === "ArrowUp";
  const horizontal = e.key === "ArrowRight" || e.key === "ArrowLeft";
  if (!vertical && !horizontal) return null;
  if (current !== undefined && keepsArrow(current, vertical)) return null;

  const direction = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
  const rows = rowsOf(controls);
  const row = rows.find((r) => current !== undefined && r.includes(current));
  if (vertical) {
    const [first] = neighbour(rows, row, direction) ?? [];
    return (
      inNextLine(current, direction) ??
      pressedIn(first?.closest(GRID)) ??
      first ??
      null
    );
  }
  return neighbour(row ?? [], current, direction);
}

function pressedIn(group: Element | null | undefined): HTMLElement | null {
  return group?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? null;
}

/** The one above or below in a grid; null at its edge, and outside of one. */
function inNextLine(
  current: HTMLElement | undefined,
  direction: 1 | -1,
): HTMLElement | null {
  const grid = current?.closest<HTMLElement>(GRID);
  if (current === undefined || !grid) return null;
  const cells = Array.from(grid.querySelectorAll<HTMLElement>(CONTROLS));
  const at = cells.indexOf(current) + direction * Number(grid.dataset.columns);
  return cells[at] ?? null;
}

/**
 * A select doesn't keep ↑/↓: they would open it or change its value, and the
 * rows after it could not be reached. Space and Alt+↓ still open it.
 */
function keepsArrow(control: HTMLElement, vertical: boolean): boolean {
  if (control instanceof HTMLTextAreaElement) return true;
  const isSlider =
    control instanceof HTMLInputElement && control.type === "range";
  return !vertical && (isSlider || isTextEntry(control));
}

function rowsOf(controls: HTMLElement[]): HTMLElement[][] {
  const rows = new Map<Element, HTMLElement[]>();
  for (const control of controls) {
    const row = control.closest(OWN_ROW) ?? control.closest(ROWS) ?? control;
    rows.set(row, [...(rows.get(row) ?? []), control]);
  }
  return [...rows.values()];
}

/** The next or previous one, around the ends; from nowhere, the first or last. */
function neighbour<T>(
  items: T[],
  current: T | undefined,
  direction: 1 | -1,
): T | null {
  const at = current === undefined ? -1 : items.indexOf(current);
  const next = direction === 1 ? at + 1 : Math.max(at, 0) - 1;
  return items[(next + items.length) % items.length] ?? null;
}
