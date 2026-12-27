import { createContext, useContext, useEffect, useState } from "react";
import { ownsKey } from "./key-owner";

/**
 * `Space` = the hand tool (as in Figma/Photoshop/Excalidraw): while held,
 * every drag pans the viewport, overriding object-local gestures. Exposed
 * via context so deep handlers (annotation drags, track/corner handles)
 * can yield to the override without prop-threading.
 *
 * Components rendered outside the provider (unit tests) read the default:
 * not held.
 */
const SpaceHeldContext = createContext(false);

export function useSpaceHeld(): boolean {
  return useContext(SpaceHeldContext);
}

export function InteractionProvider({
  spaceHeld,
  children,
}: {
  spaceHeld: boolean;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <SpaceHeldContext.Provider value={spaceHeld}>
      {children}
    </SpaceHeldContext.Provider>
  );
}

/**
 * Owns the global Space-key listeners and returns the live held state.
 * We don't steal Space from a text field, or from a button reached with Tab; a
 * window blur clears the held state defensively in case keyup
 * is missed.
 */
export function useSpaceHeldState(enabled = true): boolean {
  const [spaceHeld, setSpaceHeld] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let isHeld = false;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.code !== "Space") return;
      // Also the repeated ones, wherever the focus is by now: each of them can
      // scroll the pane or press the button that was clicked last.
      if (!isHeld && ownsKey(e)) return;
      e.preventDefault();
      isHeld = true;
      setSpaceHeld(true);
    }
    function onKeyUp(e: KeyboardEvent): void {
      if (e.code !== "Space") return;
      isHeld = false;
      setSpaceHeld(false);
    }
    function onBlur(): void {
      isHeld = false;
      setSpaceHeld(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      // A tab switch mid-press never delivers the keyup here.
      setSpaceHeld(false);
    };
  }, [enabled]);
  return spaceHeld;
}
