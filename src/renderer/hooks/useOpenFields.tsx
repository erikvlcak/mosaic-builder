import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

/**
 * A field whose text isn't in the figure yet: it waits for Enter, or for the
 * field to be left. Fields that change the figure with every key have
 * `useFieldVisits` around them instead.
 */
export interface OpenField {
  /** Whether `settle` would change the figure. */
  isUnsaved: boolean;
  /**
   * Applies what is typed. "stay" is for a file that is written meanwhile: the
   * caret stays where it is, and the typing can go on.
   */
  settle: (how: "stay" | "leave") => void;
  /** The field's own Undo, which leaves the figure's finished steps alone. */
  undo: () => void;
  redo?: () => void;
  /** Esc, when the caret is elsewhere. */
  cancel: () => void;
  /** Whether a press there leaves the field open. */
  owns: (target: Element) => boolean;
}

type FieldRef = RefObject<OpenField | null>;

interface Register {
  add: (field: FieldRef) => () => void;
  /** After every change of what the fields say of themselves. */
  update: () => void;
}

const RegisterContext = createContext<Register | null>(null);

/** `field` is null while nothing in it waits. */
export function useOpenField(field: OpenField | null): void {
  const register = useContext(RegisterContext);
  const latest = useRef(field);
  latest.current = field;
  const isOpen = field !== null;
  const isUnsaved = field?.isUnsaved === true;
  useLayoutEffect(
    () => (isOpen ? register?.add(latest) : undefined),
    [register, isOpen],
  );
  useLayoutEffect(() => register?.update(), [register, isUnsaved]);
}

export interface OpenFields {
  /** As of the last render. */
  hasOpen: boolean;
  hasUnsaved: boolean;
  /** As of now, for what runs outside a render. */
  isUnsaved: (this: void) => boolean;
  settle: (this: void, how: "stay" | "leave") => void;
  /** Whether there was a field to take it, as for the next two. */
  undo: (this: void) => boolean;
  redo: (this: void) => boolean;
  cancel: (this: void) => boolean;
  Provider: (props: { children: ReactNode }) => JSX.Element;
}

/** The open fields of one document. Needs its `Provider` around them. */
export function useOpenFields(isActive: boolean): OpenFields {
  const [{ hasOpen, hasUnsaved }, setNow] = useState({
    hasOpen: false,
    hasUnsaved: false,
  });

  const stable = useMemo(() => {
    const refs = new Set<FieldRef>();
    const all = (): OpenField[] =>
      [...refs].flatMap(({ current }) => (current === null ? [] : [current]));
    const isUnsaved = (): boolean => all().some((field) => field.isUnsaved);
    const update = (): void =>
      setNow((before) => {
        const now = { hasOpen: refs.size > 0, hasUnsaved: isUnsaved() };
        return now.hasOpen === before.hasOpen &&
          now.hasUnsaved === before.hasUnsaved
          ? before
          : now;
      });
    const register: Register = {
      add: (field) => {
        refs.add(field);
        update();
        return () => {
          refs.delete(field);
          update();
        };
      },
      update,
    };
    function each(act: (field: OpenField) => void): boolean {
      const fields = all();
      fields.forEach(act);
      return fields.length > 0;
    }
    return {
      all,
      isUnsaved,
      settle: (how: "stay" | "leave"): void => {
        each((field) => field.settle(how));
      },
      undo: () => each((field) => field.undo()),
      redo: () => each((field) => field.redo?.()),
      cancel: () => each((field) => field.cancel()),
      Provider: ({ children }: { children: ReactNode }) => (
        <RegisterContext.Provider value={register}>
          {children}
        </RegisterContext.Provider>
      ),
    };
  }, []);

  const { all } = stable;
  // Before the press gets to what it hits: a blur comes only after that, when
  // the press has already started from the old grid or taken the field's place.
  useEffect(() => {
    if (!isActive || !hasOpen) return;
    function onPress({ target }: PointerEvent): void {
      if (!(target instanceof Element)) return;
      const left = all().filter((field) => !field.owns(target));
      if (left.length === 0) return;
      flushSync(() => left.forEach((field) => field.settle("leave")));
    }
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
  }, [isActive, hasOpen, all]);

  return { ...stable, hasOpen, hasUnsaved };
}
