import { useRef } from "react";
import { sameValue } from "../model/same-value";

/** `value`, but the object of the last render while it holds the same. */
export function useSameValue<T>(value: T): T {
  const last = useRef(value);
  if (!sameValue(last.current, value)) last.current = value;
  return last.current;
}
