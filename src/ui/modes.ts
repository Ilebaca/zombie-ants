/**
 * WHAT TO PLAY: the 9x9, Infinite, or practice on the 9x9 against the computer. The first thing Play asks, on a slider that always
 * opens on the 9x9: the one in the middle is full size and the other waits beside it, smaller.
 *
 * Every card shows the game itself, drawn by the code that draws it, as every picker here
 * does: a formation on the board a match would open on, and the first rows of a climb.
 */
import { NEUTRAL_MODS, climb, climbMoves, idle, startClimb } from "../engine";
import type { ClimbState } from "../engine";
import { REGIONS, chapterOf, exact } from "../platform";
import type { ProfileStore } from "../platform";
import { ClimbView, groundReady, setFactionColor } from "../render";
import { el, screenEl, screenHeader } from "./chrome";
import { icon } from "./icons";
import { groundFor, regionArt } from "./regions";
import { drawBoard } from "./setup";
import type { Choices } from "./setup";

export interface ModesOptions {
  choices: Choices;
  profile: ProfileStore;
  onBack: () => void;
  onBoard: () => void;
  onInfinite: () => void;
  onPractice: () => void;
}

export function buildModes(o: ModesOptions): HTMLElement {
  const root = screenEl("modes"), { species, shape } = o.choices, look = o.profile.lookFor(species);
  setFactionColor("you", species, look);
  const head = el("div", "setuptop");
  root.appendChild(head);
  screenHeader(head, { title: "Choose a mode", onBack: o.onBack, backId: "modesBack" });

  const board = document.createElement("canvas"), ground = groundFor(chapterOf(o.profile.get().colony));
  const drawFirst = (): void => drawBoard(board, shape, species, ground);

  const tall = document.createElement("canvas"), best = o.profile.get().climb.best;
  const grounds = REGIONS.map((_, i) => regionArt(i + 1));
  const view = new ClimbView(tall, sample(o), { species, grounds });
  const drawSecond = (): void => { view.resize(360, 620, 0); view.frame(); };
  const trial = document.createElement("canvas");
  root.append(...slider([
    { card: card("modeBoard", board, "9×9", 0), go: o.onBoard },
    { card: card("modeInfinite", tall, "Infinite", best), go: o.onInfinite },
    { card: card("modePractice", trial, "Practice", 0), go: o.onPractice },
  ]));

  const drawThird = (): void => drawBoard(trial, shape, species, ground, true);

  drawFirst();
  drawSecond();
  drawThird();
  void groundReady(ground).then(() => { if (board.isConnected) { drawFirst(); drawThird(); } });
  void groundReady(regionArt(1)).then(() => { if (tall.isConnected) drawSecond(); });
  return root;
}

/** The start of a climb, always the same one: a few rows up, with the lava right behind them. */
function sample({ choices }: ModesOptions): ClimbState {
  const s = startClimb(choices.species, NEUTRAL_MODS, 12);
  for (let i = 0; i < 4; i++) {
    const [next] = climbMoves(s).filter((m) => m.left > 0).sort((a, b) => b.to.r - a.to.r || b.left - a.left);
    if (next) climb(s, next.to);
  }
  while (s.r - s.lava > 2) idle(s);
  return s;
}

function card(id: string, art: HTMLCanvasElement, name: string, best: number): HTMLElement {
  const b = el("button", "mode-card"), face = el("span", "mode-art");
  b.id = id;
  b.setAttribute("aria-label", best ? `${name}. Best score ${exact(best)}` : name);
  art.setAttribute("aria-hidden", "true");
  face.appendChild(art);
  if (best) {
    const badge = el("span", "mode-best");
    badge.append(icon("trophy", 15), el("span", undefined, exact(best)));
    face.appendChild(badge);
  }
  b.append(face, el("b", "mode-name", name));
  return b;
}

/** How far a finger may wander and still have meant a tap, and what share of a card is a swipe. */
const TAP_PX = 8, SWIPE = 0.18;

/**
 * The row, and the Next under it, which is for whichever card is in the middle.
 *
 * The row follows the finger and settles on whichever card is nearer the middle. A tap on the
 * one in the middle plays it, and a tap on the one beside it brings it there.
 */
function slider(modes: readonly { card: HTMLElement; go: () => void }[]): HTMLElement[] {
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
  const settle = (to: number): void => {
    at = Math.max(0, Math.min(modes.length - 1, to));
    for (const [i, m] of modes.entries()) {
      m.card.classList.toggle("on", i === at);
      lines.children[i]?.classList.toggle("on", i === at);
    }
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
      if (i === at) m.go(); else settle(i);
    };
  }
  // The same button in the same place as on the screens that come after this one.
  const foot = el("div", "setupfoot"), next = el("button", "cta", "Next");
  next.id = "modesNext";
  next.onclick = () => modes[at]?.go();
  foot.appendChild(next);
  settle(0);
  return [box, foot];
}
