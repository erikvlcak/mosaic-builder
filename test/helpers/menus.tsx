import { fireEvent, render, screen } from "@testing-library/react";
import {
  DocumentMenu,
  type MenuEnv,
} from "../../src/renderer/components/ContextMenu/DocumentMenu";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import type { FigureState } from "../../src/renderer/model/figure-state";
import { useHistoryReducer } from "../../src/renderer/state/use-history-reducer";

export const menu = () => screen.queryByRole("menu");
export const item = (name: string) => screen.getByRole("menuitem", { name });
export const isGray = (el: Element) =>
  el.getAttribute("aria-disabled") === "true";

/** Right-clicks an annotation or a letter in the app, just inside its corner. */
export function openMenuOf(testId: string): void {
  const el = screen.getByTestId(testId);
  fireEvent.contextMenu(el, {
    clientX: parseFloat(el.style.left) + 2,
    clientY: parseFloat(el.style.top) + 2,
  });
}

interface MenuPageProps {
  target: MenuTarget;
  start: FigureState;
  /** What the menu under test needs besides the figure. */
  env?: Partial<MenuEnv>;
  onClose?: () => void;
  onState: (state: FigureState) => void;
}

function MenuPage({ target, start, env, onClose, onState }: MenuPageProps) {
  const [state, dispatch, history] = useHistoryReducer(start);
  onState(state);
  return (
    <>
      <button type="button" onClick={history.undo}>
        Undo
      </button>
      <DocumentMenu
        menu={{ target, x: 0, y: 0, fx: 0, fy: 0 }}
        env={{ state, dispatch, ...env } as MenuEnv}
        onClose={onClose ?? (() => {})}
        onSettle={history.commit}
      />
    </>
  );
}

/** Shows a menu without the app, beside an Undo button. */
export const renderMenu = (props: MenuPageProps) =>
  render(<MenuPage {...props} />);
