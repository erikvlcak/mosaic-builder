import { useState } from "react";

/**
 * What is being typed in a field, or null. It stays until the field's value
 * changes from outside, such as by an Undo, and then it is gone for good: a
 * Redo must not bring the old text back.
 *
 * Set it in the event that reports the change. The owner's answer, which may
 * be rounded, then comes in the same render as the text, and an Undo later.
 */
export function useDraft<T>(
  value: T,
): [typed: string | null, setTyped: (typed: string | null) => void] {
  const [draft, setDraft] = useState<{ raw: string; answer?: T } | null>(null);
  if (draft !== null) {
    if (!("answer" in draft)) setDraft({ ...draft, answer: value });
    else if (!Object.is(draft.answer, value)) setDraft(null);
  }
  return [
    draft?.raw ?? null,
    (typed) => setDraft(typed === null ? null : { raw: typed }),
  ];
}
