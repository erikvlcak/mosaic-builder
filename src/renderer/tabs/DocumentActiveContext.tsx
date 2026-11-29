import { createContext, useContext } from "react";

/**
 * Whether the enclosing document is the active tab. Background tabs stay
 * mounted (design D15), so every window- or document-level listener below a
 * document must go quiet while this is false, or a hidden tab would react to
 * keys, `Esc` and outside clicks meant for the visible one. Defaults to true
 * so components rendered outside a document (tests, the shell) keep working.
 */
export const DocumentActiveContext = createContext<boolean>(true);

export function useDocumentActive(): boolean {
  return useContext(DocumentActiveContext);
}
