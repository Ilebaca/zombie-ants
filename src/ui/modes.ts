/**
 * WHAT TO PLAY: the 9x9, or Infinite. The first thing Play asks.
 *
 * Both cards show the game itself, drawn by the code that draws it, as every picker here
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
}

export function buildModes(o: ModesOptions): HTMLElement {
  const root = screenEl("modes"), { species, shape } = o.choices, look = o.profile.lookFor(species);
  setFactionColor("you", species, look);
  const head = el("div", "setuptop");
  root.appendChild(head);
  screenHeader(head, { title: "Choose a mode", onBack: o.onBack, backId: "modesBack" });
  const list = el("div", "modelist");

  const board = document.createElement("canvas"), ground = groundFor(chapterOf(o.profile.get().colony));
  const drawFirst = (): void => drawBoard(board, shape, species, ground);
  list.appendChild(card("modeBoard", board, "9×9", "Take the enemy nest. Win troops and rewards.", null, o.onBoard));

  const tall = document.createElement("canvas"), best = o.profile.get().climb.best;
  const grounds = REGIONS.map((_, i) => regionArt(i + 1));
  const view = new ClimbView(tall, sample(o), { species, look, grounds });
  const drawSecond = (): void => { view.resize(360, 620, 0); view.frame(); };
  list.appendChild(card("modeInfinite", tall, "Infinite", "Outrun the lava. Just for fun.",
    best ? `Best ${exact(best)}` : null, o.onInfinite));
  root.appendChild(list);

  drawFirst();
  drawSecond();
  void groundReady(ground).then(() => { if (board.isConnected) drawFirst(); });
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

function card(id: string, art: HTMLCanvasElement, name: string, says: string, best: string | null, go: () => void): HTMLElement {
  const b = el("button", "mode-card"), face = el("span", "mode-art"), words = el("span", "mode-words");
  b.id = id;
  art.setAttribute("aria-hidden", "true");
  face.appendChild(art);
  words.append(el("b", "mode-name", name), el("span", "mode-says", says));
  if (best) {
    const line = el("span", "mode-best");
    line.append(icon("trophy", 15), el("span", undefined, best));
    words.appendChild(line);
  }
  b.append(face, words);
  b.onclick = go;
  return b;
}
