/**
 * A ROW OF TALL CARDS THAT SLIDES SIDEWAYS, for the Shop. The one in the middle is full size and
 * the ones beside it are smaller, as on the screen a mode is chosen on.
 *
 * It is the browser's own scrolling, so a flick carries past several cards and settles on one. The
 * deck keeps its hands off anything that starts in here (deck.ts).
 */
import { el } from "./chrome";

export interface Rail {
  el: HTMLElement;
  /** Bring a card to the middle. */
  to(card: number, smooth?: boolean): void;
  at(): number;
}

const TAP_PX = 8;

export function buildRail(cards: readonly HTMLElement[], start = 0): Rail {
  const box = el("div", "shopslide"), rail = el("div", "shoprail"), lines = el("div", "shoplines");
  rail.append(...cards);
  lines.setAttribute("aria-hidden", "true");
  lines.append(...cards.map(() => el("i")));
  box.append(rail, lines);

  const last = cards.length - 1;
  let at = Math.max(0, Math.min(last, start)), width = 0;
  const step = (): number => (cards[1]?.offsetLeft ?? 0) - (cards[0]?.offsetLeft ?? 0);

  const paint = (place: number): void => {
    at = Math.max(0, Math.min(last, Math.round(place)));
    for (const [i, card] of cards.entries()) {
      card.style.setProperty("--away", Math.min(1, Math.abs(place - i)).toFixed(3));
      lines.children[i]?.classList.toggle("on", i === at);
    }
  };
  const to = (card: number, smooth = false): void => {
    const want = Math.max(0, Math.min(last, card)), left = want * step();
    if (smooth && rail.scrollTo) { rail.scrollTo({ left, behavior: "smooth" }); return; }
    rail.scrollLeft = left;
    paint(want);
  };

  rail.addEventListener("scroll", () => {
    // Turning the phone moves the cards under it, which is not anybody scrolling.
    if (step() > 0 && rail.clientWidth === width) paint(rail.scrollLeft / step());
  }, { passive: true });
  // It has no size until it is on the glass, and another one when the phone is turned.
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => { width = rail.clientWidth; if (width) to(at); }).observe(rail);
  }

  let from: { x: number; left: number } | null = null, dragged = false, turned = 0;
  // What is half off the edge is brought in by a tap, and not bought by it.
  rail.addEventListener("click", (e) => {
    if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); return; }
    const card = cards.findIndex((c) => c.contains(e.target as Node));
    const edge = rail.getBoundingClientRect(), spot = cards[card]?.getBoundingClientRect();
    if (!spot || (spot.left >= edge.left - 1 && spot.right <= edge.right + 1)) return;
    e.preventDefault();
    e.stopPropagation();
    to(card, true);
  }, true);

  // A mouse has no finger to flick with: it drags the row, and its wheel goes along it.
  rail.addEventListener("pointerdown", (e) => {
    dragged = false;
    if (e.pointerType === "mouse" && e.button === 0) from = { x: e.clientX, left: rail.scrollLeft };
  });
  rail.addEventListener("pointermove", (e) => {
    if (!from) return;
    if (!dragged && Math.abs(e.clientX - from.x) <= TAP_PX) return;
    if (!dragged) { dragged = true; rail.classList.add("held"); rail.setPointerCapture?.(e.pointerId); }
    rail.scrollLeft = from.left + from.x - e.clientX;
  });
  const lift = (e: PointerEvent): void => {
    if (!from) return;
    const by = from.x - e.clientX, first = Math.round(from.left / (step() || 1));
    from = null;
    if (!dragged) return;
    rail.classList.remove("held");
    to(at === first && Math.abs(by) > step() * 0.18 ? first + Math.sign(by) : at, true);
  };
  rail.addEventListener("pointerup", lift);
  rail.addEventListener("pointercancel", lift);
  rail.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    if (e.timeStamp - turned < 220) return;
    turned = e.timeStamp;
    to(at + Math.sign(e.deltaY), true);
  }, { passive: false });

  paint(at);
  return { el: box, to, at: () => at };
}
