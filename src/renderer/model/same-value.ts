/**
 * Whether two pieces of figure state hold the same values. For plain data: a
 * field that is undefined counts as absent, as it is in a saved file. States
 * share what an edit left alone, so comparing two of them is cheap. Numbers may
 * differ in their last digits: a label that went along with its image and back
 * is computed anew each time.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "number" && typeof b === "number") {
    return Math.abs(a - b) < 1e-9;
  }
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  return Object.keys({ ...a, ...b }).every((key) => sameValue(a[key], b[key]));
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}
