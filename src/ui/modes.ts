/**
 * WHAT TO PLAY: the 9x9, Infinite, Ranked once it is built, or practice on the 9x9 against the computer. The first thing Play asks, on a slider that always
 * opens on the 9x9: the one in the middle is full size and the other waits beside it, smaller.
 *
 * A card is a painting and nothing else, with its name as a sticker over the top edge. Both are
 * files in modes-art/, called after the mode. Infinite has the best score at its foot.
 */
import { exact } from "../platform";
import type { ProfileStore } from "../platform";
import { el, screenEl, screenHeader } from "./chrome";
import { icon } from "./icons";

export interface ModesOptions {
  profile: ProfileStore;
  onBack: () => void;
  onBoard: () => void;
  onInfinite: () => void;
  onPractice: () => void;
}

const ART = import.meta.glob<string>("./modes-art/*.{webp,svg}", { eager: true, query: "?url", import: "default" });
const art = (file: string): string => ART[`./modes-art/${file}`] ?? "";

/** Fetch the paintings ahead of time, so that the first Play does not open on empty cards. */
export function warmModes(): void { for (const url of Object.values(ART)) new Image().src = url; }

export function buildModes(o: ModesOptions): HTMLElement {
  const root = screenEl("modes"), { best } = o.profile.get().climb;
  const head = el("div", "setuptop");
  root.appendChild(head);
  screenHeader(head, { title: "Choose a mode", onBack: o.onBack, backId: "modesBack" });
  const infinite = card("modeInfinite", "infinite", best ? `Infinite. Best score ${exact(best)}` : "Infinite");
  if (best) {
    const badge = el("span", "mode-best");
    badge.append(icon("trophy", 18), el("span", undefined, exact(best)));
    infinite.appendChild(badge);
  }
  root.append(...slider([
    { card: card("modeBoard", "board", "9x9"), go: o.onBoard },
    { card: infinite, go: o.onInfinite },
    // Shown, and nothing else until there is a ranked game behind it.
    { card: card("modeRanked", "ranked", "Ranked. Coming soon"), go: null },
    { card: card("modePractice", "practice", "9x9 practice"), go: o.onPractice },
  ]));
  return root;
}

function card(id: string, mode: "board" | "infinite" | "ranked" | "practice", says: string): HTMLElement {
  const b = el("button", "mode-card");
  b.id = id;
  b.setAttribute("aria-label", says);
  const picture = (cls: string, file: string): HTMLImageElement => {
    const img = el("img", cls) as HTMLImageElement;
    img.src = art(file);
    img.alt = "";
    img.draggable = false;
    return img;
  };
  b.append(picture("mode-art", `${mode}.webp`), picture(`mode-sticker is-${mode}`, `${mode}.svg`));
  return b;
}

/** How far a finger may wander and still have meant a tap, and what share of a card is a swipe. */
const TAP_PX = 8, SWIPE = 0.18;

/**
 * The row, and the Next under it, which is for whichever card is in the middle.
 *
 * The row follows the finger and settles on whichever card is nearer the middle. A tap on the
 * one in the middle plays it, and a tap on the one beside it brings it there. One with nowhere
 * to go can be looked at and not played, and Next says so.
 */
function slider(modes: readonly { card: HTMLElement; go: (() => void) | null }[]): HTMLElement[] {
  const box = el("div", "modeslide"), rail = el("div", "moderail");
  rail.append(...modes.map((m) => m.card));
  // How many there are to swipe through, and which one this is.
  const lines = el("div", "modelines");
  lines.setAttribute("aria-hidden", "true");
  lines.append(...modes.map(() => el("i")));
  box.append(rail, lines);
  let at = 0, dragged = false;
  let from: { id: number; x: number; y: number } | null = null;

  /** Put a place in the row, whole or between two cards, in the middle of the screen. */
  const show = (place: number): void => {
    rail.style.setProperty("--at", place.toFixed(3));
    for (const [i, m] of modes.entries()) {
      m.card.style.setProperty("--away", Math.min(1, Math.abs(place - i)).toFixed(3));
      m.card.style.setProperty("--side", (i - place).toFixed(3));
    }
  };
  // The same button in the same place as on the screens that come after this one.
  const next = el("button", "cta") as HTMLButtonElement;
  next.id = "modesNext";
  next.onclick = () => modes[at]?.go?.();
  const settle = (to: number): void => {
    at = Math.max(0, Math.min(modes.length - 1, to));
    for (const [i, m] of modes.entries()) {
      m.card.classList.toggle("on", i === at);
      lines.children[i]?.classList.toggle("on", i === at);
    }
    const ready = !!modes[at]?.go;
    next.textContent = ready ? "Next" : "Coming soon";
    next.disabled = !ready;
    box.classList.remove("held");
    show(at);
  };
  const moved = (e: PointerEvent): number => {
    const step = (modes[0]?.card.offsetWidth ?? 0) || 280;
    return from ? (from.x - e.clientX) / step : 0;
  };
  box.addEventListener("pointerdown", (e) => { from = { id: e.pointerId, x: e.clientX, y: e.clientY }; dragged = false; });
  box.addEventListener("pointermove", (e) => {
    if (!from || e.pointerId !== from.id) return;
    if (!dragged && Math.abs(e.clientX - from.x) <= TAP_PX) return;
    if (!dragged) {
      dragged = true;
      box.classList.add("held");
      // From here it is a swipe wherever the finger goes, past the edge of the row included.
      if (box.hasPointerCapture?.(e.pointerId) === false) box.setPointerCapture(e.pointerId);
    }
    // Past either end it gives a little, so the end is felt rather than hit.
    const place = at + moved(e), last = modes.length - 1;
    show(place < 0 ? place * 0.25 : place > last ? last + (place - last) * 0.25 : place);
  });
  const lift = (e: PointerEvent): void => {
    if (!from || e.pointerId !== from.id) return;
    const by = moved(e);
    from = null;
    if (dragged) settle(e.type === "pointercancel" || Math.abs(by) < SWIPE ? at : at + Math.sign(by));
  };
  box.addEventListener("pointerup", lift);
  box.addEventListener("pointercancel", lift);
  for (const [i, m] of modes.entries()) {
    m.card.onclick = () => {
      if (dragged) { dragged = false; return; }
      if (i === at) m.go?.(); else settle(i);
    };
  }
  const foot = el("div", "setupfoot");
  foot.appendChild(next);
  settle(0);
  return [box, foot];
}
