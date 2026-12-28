import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { isWindowSwitch } from "../../hooks/useFieldCommit";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";
import {
  controlForKey,
  firstControl,
  isNumberStep,
  isTextEntry,
} from "./menu-keys";
import { placeMenu, type Box } from "./place-menu";

interface Menu {
  /** Makes an instant change its own undo step, apart from a pending edit. */
  run: (action: () => void) => void;
  /** Like `run`, but presses on one button after the other are one step. */
  step: (button: string, action: () => void) => void;
  close: () => void;
  hasFields: boolean;
}

const MenuContext = createContext<Menu | null>(null);

/** For what is inside a `ContextMenu`. */
export function useMenu(): Menu {
  const menu = useContext(MenuContext);
  if (menu === null) throw new Error("useMenu needs a ContextMenu around it");
  return menu;
}

interface Props {
  /** The point it opens at, in window coordinates. */
  x: number;
  y: number;
  /** What it edits, when that should stay in sight. */
  beside?: Box | undefined;
  /** Accessible name of the menu. */
  label: string;
  /**
   * A menu can only hold items. One with fields is a dialog for a screen
   * reader, and its items are buttons.
   */
  hasFields?: boolean;
  /** Starts in its first control instead of on the menu itself. */
  focusFirst?: boolean;
  onClose: () => void;
  /** Turns what is pending into an undo step; does nothing when all is saved. */
  onSettle?: () => void;
  children: ReactNode;
}

/**
 * The menu of a right-click (right-click menu, design D1). It lives in the
 * page body, because the canvas pane, the left panel and the tab strip clip.
 *
 * The layer around it takes the press that closes the menu, so that press does
 * nothing else (D9). It has to be gone on `pointerdown`: a right press's
 * `contextmenu` follows at once, and must land on what is below for the menu
 * to move there (D29).
 */
export function ContextMenu({
  x,
  y,
  beside,
  label,
  hasFields = false,
  focusFirst = false,
  onClose,
  onSettle,
  children,
}: Props): JSX.Element {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const focusedRef = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;
  const documentActive = useDocumentActive();
  const [place, setPlace] = useState(() =>
    placeMenu({ x, y, width: 0, height: 0, ...windowSize(), beside }),
  );

  const menu = useMemo(() => {
    let steppedBy: string | null = null;
    const settle = (): void => {
      steppedBy = null;
      onSettleRef.current?.();
    };
    return {
      hasFields,
      settle,
      /** The end of a visit to a control, unless its caret is still there. */
      settleChange: (e: Event): void => {
        // Only for a text field: the color panel of a Mac has the focus itself.
        if (isTextEntry(e.target) && isWindowSwitch(e.target)) return;
        settle();
      },
      run: (action: () => void): void => {
        settle();
        action();
        settle();
      },
      step: (button: string, action: () => void): void => {
        if (steppedBy !== button) settle();
        steppedBy = button;
        action();
      },
      close: (): void => {
        settle();
        onCloseRef.current();
      },
    };
  }, [hasFields]);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const el = menuRef.current;
    if (layer === null || el === null) return;
    const measure = (): void => {
      const borders = el.offsetHeight - el.clientHeight;
      const next = placeMenu({
        x,
        y,
        width: el.offsetWidth,
        height: el.scrollHeight + borders,
        ...windowSize(),
        beside,
      });
      setPlace((now) =>
        now.left === next.left &&
        now.top === next.top &&
        now.maxHeight === next.maxHeight
          ? now
          : next,
      );
    };
    measure();
    // The layer is as large as the window, so it reports the window's size.
    const observer = new ResizeObserver(measure);
    observer.observe(layer);
    observer.observe(el);
    return () => observer.disconnect();
  }, [x, y, beside]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (el === null) return;
    const before = document.activeElement;
    // Here and not in the field, whose `autoFocus` would come before this: the
    // field itself would then be what gets the focus back.
    const first = focusFirst ? firstControl(el) : null;
    if (first === null) el.focus({ preventScroll: true });
    else startIn(first);
    // React swallows the `change` a color input fires when its picker closes,
    // and that is the end of a visit to the picker (D23).
    el.addEventListener("change", menu.settleChange);
    return () => {
      el.removeEventListener("change", menu.settleChange);
      // Not a moment later: a text field that a command opens takes the focus
      // in the next frame, and loses its text when it loses the focus.
      if (
        before instanceof HTMLElement &&
        el.contains(document.activeElement)
      ) {
        before.focus({ preventScroll: true });
      }
    };
  }, [menu, focusFirst]);

  useLayoutEffect(() => {
    // A change can take the focused control away, and the menu's keys with it.
    // Between two controls the page has the focus too: taking it there would
    // keep a click from reaching the field it is on.
    if (
      document.activeElement === document.body &&
      focusedRef.current?.isConnected === false
    ) {
      menuRef.current?.focus({ preventScroll: true });
    }
  });

  useLayoutEffect(() => {
    if (!documentActive) menu.close();
  }, [documentActive, menu]);

  function onLayerPointerDown(e: PointerEvent): void {
    e.stopPropagation();
    if (e.target !== e.currentTarget) return;
    // The layer is gone before the rest of the press, which would otherwise
    // move the focus to what is below, or start to drag it.
    e.preventDefault();
    menu.close();
  }

  function onContextMenu(e: MouseEvent): void {
    e.stopPropagation();
    if (!isTextEntry(e.target)) e.preventDefault();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    const isNewLine = e.shiftKey && e.target instanceof HTMLTextAreaElement;
    const isDone = e.key === "Enter" && isTextEntry(e.target) && !isNewLine;
    if (e.key === "Escape" || isDone) {
      // Otherwise the rest of this Enter presses the button that gets the
      // focus back.
      e.preventDefault();
      menu.close();
      return;
    }
    if (isNumberStep(e)) e.preventDefault();
    const next = controlForKey(e.currentTarget, e);
    if (next === null) return;
    e.preventDefault();
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
  }

  function onBlur(e: FocusEvent<HTMLDivElement>): void {
    if (e.currentTarget.contains(e.relatedTarget)) menu.settle();
  }

  function onChange(e: FormEvent): void {
    // The listener above hears a select's `change` before React's handlers
    // have changed anything.
    if (e.nativeEvent.type === "change") menu.settleChange(e.nativeEvent);
  }

  // React events bubble through a portal to the component that renders it.
  return createPortal(
    <div
      ref={layerRef}
      className="context-menu-layer"
      onPointerDown={onLayerPointerDown}
      // A file from another app is for what is below the menu.
      onDragEnter={menu.close}
      onClick={stop}
      onDoubleClick={stop}
      onContextMenu={onContextMenu}
    >
      <div
        ref={menuRef}
        className="menu context-menu"
        role={hasFields ? "dialog" : "menu"}
        aria-label={label}
        data-context-menu
        tabIndex={-1}
        style={place}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          focusedRef.current = e.target;
        }}
        onBlur={onBlur}
        onChange={onChange}
      >
        <MenuContext.Provider value={menu}>{children}</MenuContext.Provider>
      </div>
    </div>,
    document.body,
  );
}

function windowSize(): { windowWidth: number; windowHeight: number } {
  return { windowWidth: window.innerWidth, windowHeight: window.innerHeight };
}

/** Typing goes on with the words that are there, and replaces a number. */
function startIn(control: HTMLElement): void {
  control.focus({ preventScroll: true });
  if (control instanceof HTMLInputElement && control.type === "number") {
    control.select();
  } else if (
    control instanceof HTMLTextAreaElement ||
    (control instanceof HTMLInputElement && control.type === "text")
  ) {
    control.setSelectionRange(control.value.length, control.value.length);
  }
}

function stop(e: SyntheticEvent): void {
  e.stopPropagation();
}
