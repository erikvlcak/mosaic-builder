import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

/** Says whether an element is in view, whenever that changes. */
type WatchInView = (
  element: Element,
  onChange: (inView: boolean) => void,
) => () => void;

/** How far outside its scroller an element counts, so that no scroll shows gaps. */
const MARGIN = "300px 0px";

/**
 * One observer for all elements of a panel. In the background tab, which isn't
 * displayed, nothing is in view.
 */
export function createInView(): WatchInView {
  const handlers = new Map<Element, (inView: boolean) => void>();
  let observer: IntersectionObserver | null = null;

  function start(): IntersectionObserver {
    // Not `rootMargin`, which would only widen the window: a scroller inside
    // it still cuts off. TypeScript doesn't know this one yet.
    const options: IntersectionObserverInit & { scrollMargin: string } = {
      scrollMargin: MARGIN,
    };
    return new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        handlers.get(target)?.(isIntersecting);
      }
    }, options);
  }

  return (element, onChange) => {
    observer ??= start();
    handlers.set(element, onChange);
    observer.observe(element);
    return () => {
      observer?.unobserve(element);
      handlers.delete(element);
    };
  };
}

export const InViewContext = createContext<WatchInView | null>(null);

/** Always in view where there is no `InViewContext`. */
export function useInView<E extends Element>(): [RefObject<E>, boolean] {
  const watch = useContext(InViewContext);
  const ref = useRef<E>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (watch === null || ref.current === null) return;
    return watch(ref.current, setInView);
  }, [watch]);
  return [ref, inView || watch === null];
}
