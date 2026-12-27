import { isTextEntry } from "../components/ContextMenu/menu-keys";

/**
 * Undo or Redo in the text field that has the focus. The browser keeps the
 * steps of the typing, and nothing else gives access to them.
 */
export function changeTyping(command: "undo" | "redo"): void {
  // Without one, it would take back what was typed in a field left long ago.
  if (isTextEntry(document.activeElement)) document.execCommand(command);
}
