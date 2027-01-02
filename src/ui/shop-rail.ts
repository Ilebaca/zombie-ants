/**
 * A ROW OF TALL CARDS THAT SLIDES SIDEWAYS, for the Shop: "just sliding as much as a player moves
 * it". It is the browser's own scrolling, all the cards are one size and it stops wherever it is
 * left. The deck keeps its hands off anything that starts in here (deck.ts).
 */
import { el } from "./chrome";

export interface Rail {
  el: HTMLElement;
  /** Put a card at the left end. The row has to be on the glass by then. */
  to(card: number): void;
}

const TAP_PX = 8;

export function buildRail(): Rail {
  const rail = el("div", "shoprail");

  // A mouse has no finger to pull with: it drags the row, and its wheel goes along it.
  let from: { x: number; left: number } | null = null, dragged = false;
  rail.addEventListener("pointerdown", (e) => {
    dragged = false;
    if (e.pointerType === "mouse" && e.button === 0) from = { x: e.clientX, left: rail.scrollLeft };
  });
  rail.addEventListener("pointermove", (e) => {
    if (!from) return;
    if (!dragged && Math.abs(e.clientX - from.x) <= TAP_PX) return;
    if (!dragged) { dragged = true; rail.setPointerCapture?.(e.pointerId); }
    rail.scrollLeft = from.left + from.x - e.clientX;
  });
  const lift = (): void => { from = null; };
  rail.addEventListener("pointerup", lift);
  rail.addEventListener("pointercancel", lift);
  // Letting go of a drag over a price is not buying it.
  rail.addEventListener("click", (e) => {
    if (!dragged) return;
    dragged = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  rail.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    rail.scrollLeft += e.deltaY;
  }, { passive: false });

  const left = (card: number): number => (rail.children[card] as HTMLElement | undefined)?.offsetLeft ?? 0;
  return { el: rail, to: (card) => { rail.scrollLeft = left(card) - left(0); } };
}
