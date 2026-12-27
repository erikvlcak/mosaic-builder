import { useEffect } from "react";
import { isTextEntry } from "../components/ContextMenu/menu-keys";
import { isPressedByEnter } from "./hit-test";

/**
 * How the focus got where it is. A click on a control leaves the focus there,
 * but the user goes on with the figure; one who came with Tab is about to use
 * the control. `:focus-visible` doesn't tell the two apart: Chromium sets it
 * with the first key after the click.
 */
let cameByTab = false;
let isTabDown = false;

/** Whether the keyboard is where the user is now, and not only the focus. */
export function isFocusFromKeys(): boolean {
  return cameByTab;
}

/**
 * Whether the focus is moving because of the Tab key. It also comes back to
 * where it was when a menu closes or the window is active again.
 */
export function isTabbing(): boolean {
  return isTabDown;
}

/** Follows the focus, for `ownsKey`. For the whole window, once. */
export function useFocusOrigin(): void {
  useEffect(() => {
    function onPointerDown(): void {
      cameByTab = false;
      isTabDown = false;
    }
    function onKeyDown(e: KeyboardEvent): void {
      isTabDown = e.key === "Tab";
      if (isTabDown) cameByTab = true;
    }
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      cameByTab = false;
      isTabDown = false;
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);
}

/** Inputs without text. All the others count as text. */
const WITHOUT_TEXT = new Set(["checkbox", "radio", "range", "color"]);
const WITH_ARROWS = new Set(["radio", "range"]);

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || isTextEntry(target)) return true;
  return target instanceof HTMLInputElement && !WITHOUT_TEXT.has(target.type);
}

/** Whether a key is for what has the focus, and not for the figure. */
export function ownsKey({
  target,
  key,
}: {
  target: EventTarget | null;
  key: string;
}): boolean {
  if (isTypingTarget(target)) return true;
  // Its letters choose an entry.
  if (target instanceof HTMLSelectElement) return cameByTab;
  const isInput = target instanceof HTMLInputElement;
  if (key === " ") {
    const isPressed = isInput || target instanceof HTMLButtonElement;
    return isPressed && cameByTab;
  }
  if (key === "Enter") {
    return isInput
      ? target.type === "color" && cameByTab
      : isPressedByEnter(target);
  }
  return isInput && key.startsWith("Arrow") && WITH_ARROWS.has(target.type);
}
