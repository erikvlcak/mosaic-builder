import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  DocumentMenu,
  type MenuEnv,
} from "../../src/renderer/components/ContextMenu/DocumentMenu";
import type { MenuTarget } from "../../src/renderer/interaction/intents";
import { shownIds } from "../../src/renderer/interaction/menu-target";
import type { FigureState } from "../../src/renderer/model/figure-state";
import { useHistoryReducer } from "../../src/renderer/state/use-history-reducer";
import { hitFigure } from "./figures";

/** One with fields in it is a dialog, and its items are buttons. */
export const menu = () =>
  screen.queryByRole("menu") ?? document.querySelector("[data-context-menu]");
export const item = (name: string) =>
  within(menu() as HTMLElement).getByRole(
    menu()?.getAttribute("role") === "menu" ? "menuitem" : "button",
    { name },
  );
const ROLES = [
  "button",
  "checkbox",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
];
/** One of the menu's controls, whatever it is announced as. */
export function control(name: string): HTMLElement {
  const inMenu = within(menu() as HTMLElement);
  const [found] = ROLES.flatMap((role) =>
    inMenu.queryAllByRole(role, { name }),
  );
  if (found === undefined) throw new Error(`The menu has no "${name}"`);
  return found;
}
export const isOn = (el: Element) =>
  [el.getAttribute("aria-pressed"), el.getAttribute("aria-checked")].includes(
    "true",
  );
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

/** The labels in the app that have such an element, by its test id. */
export const labelsWith = (testId: "anno-hit" | "anno-selection-chrome") =>
  screen
    .queryAllByTestId(new RegExp(`^${testId}-`))
    .map((el) => el.dataset.testid!.slice(testId.length + 1));

/** Clicks the first label in the app, and the others with Shift. */
export function selectLabels(...ids: string[]): void {
  ids.forEach((id, i) => {
    const el = screen.getByTestId(`anno-hit-${id}`);
    fireEvent.pointerDown(el, { shiftKey: i > 0 });
    fireEvent.pointerUp(el);
  });
}

/** Right-clicks a panel in the app, in its middle. */
export function openMenuOfPanel(panel: HTMLElement): void {
  const [left, top, width, height] = (
    ["left", "top", "width", "height"] as const
  ).map((side) => parseFloat(panel.style[side])) as [
    number,
    number,
    number,
    number,
  ];
  fireEvent.contextMenu(panel, {
    clientX: left + width / 2,
    clientY: top + height / 2,
  });
}

/** Chooses from the menu of a panel in the app. */
export function chooseForPanel(panel: HTMLElement, name: string): void {
  openMenuOfPanel(panel);
  fireEvent.click(control(name));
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
      <button type="button" onClick={history.redo}>
        Redo
      </button>
      <DocumentMenu
        menu={{ target, x: 0, y: 0, fx: 0, fy: 0 }}
        env={
          {
            state,
            dispatch,
            shownIds: (kind) => shownIds(kind, hitFigure(state)),
            ...env,
          } as MenuEnv
        }
        onClose={onClose ?? (() => {})}
        onSettle={history.commit}
      />
    </>
  );
}

/** Shows a menu without the app, beside an Undo and a Redo button. */
export const renderMenu = (props: MenuPageProps) =>
  render(<MenuPage {...props} />);
