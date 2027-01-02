/**
 * INFINITE, PLAYED: the board, the clock over it, the ability under it, and nothing else.
 *
 * The rules are `engine/infinite.ts` and the picture is `render/climb.ts`. This is the
 * finger, the clock and the words. A tap goes; holding a finger down says first what would
 * be left on arriving, because ten seconds is not long to do sums in.
 *
 * NOTHING PAUSES THE CLOCK, as in a match. It runs on the wall's time, so an app put away
 * in the middle of a run comes back to the turns it missed.
 */
import {
  CLIMB_ABILITY, INFINITE, SPECIES, canClimb, climb, climbMoves, climbReady, climbScore, climbSeconds, idle,
  startClimb, useClimbAbility,
} from "../engine";
import type { At, ClimbEvent, ClimbMove, ClimbState, PlayerMods, SpeciesId } from "../engine";
import { REGIONS, compact, exact, regionName } from "../platform";
import type { Cue } from "../platform";
import { ClimbView, LAND_ROWS } from "../render";
import { abilityArtFor } from "./abilityart";
import { el } from "./chrome";
import { icon } from "./icons";
import { redraw } from "./patch";
import { regionArt } from "./regions";
import "./infinite.css";

export interface InfiniteOptions {
  species: SpeciesId;
  mods: PlayerMods;
  seed: number;
  /** The best score so far, or 0 for somebody who has never played it. */
  best: number;
  play: (cue: Cue) => void;
  /** The run is over, and everything about it has been seen to happen. */
  onOver: (end: ClimbState) => void;
}

/** What each surprise is called as it is walked onto. */
const SURPRISE = {
  cool: { text: `The lava rests for ${INFINITE.coolTurns} turns`, good: true },
  double: { text: "Troops doubled", good: true },
  storm: { text: `Only ${INFINITE.stormSeconds} seconds a move`, good: false },
  quake: { text: "The lava climbs two rows a turn", good: false },
} as const;

/** One thing a turn, for somebody's first run. */
const LESSONS = [
  "Tap a lit tile to go there",
  "Fights cost troops. Crystals and nests give them",
  "The lava climbs every turn. Stay above it",
  "Hold a tile to see what you would have left",
  "A red number is too strong for you",
] as const;

/** Seconds left when the bar turns red. */
const LOW = 3;
const SAY_MS = 1900;

export class InfiniteScreen {
  readonly state: ClimbState;
  private readonly root = el("div", "inf");
  private readonly canvas = document.createElement("canvas");
  private readonly view: ClimbView;
  private readonly score = el("b", "inf-score", "0");
  private readonly fill = el("i");
  private readonly bar = el("div", "inf-time");
  private readonly chips = el("div", "inf-chips");
  private readonly words = el("div", "inf-say");
  private readonly lesson = el("div", "inf-lesson");
  private readonly ability = el("button", "inf-ability");
  private readonly abilitySays = el("small");

  private moves: ClimbMove[] = [];
  private deadline = 0;
  private finger: number | null = null;
  private raf = 0;
  private sayTimer = 0;
  private area = 0;
  private told = false;
  private asking: HTMLElement | null = null;
  private readonly onResize = (): void => this.measure();
  private readonly onKey = (e: KeyboardEvent): void => this.key(e);

  constructor(host: HTMLElement, private opts: InfiniteOptions) {
    this.state = startClimb(opts.species, opts.mods, opts.seed);
    this.root.id = "infinite";
    this.canvas.className = "inf-board";
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", "The climb. The arrow keys move.");
    this.root.append(this.canvas, this.top(), this.words, this.foot());
    host.appendChild(this.root);

    this.view = new ClimbView(this.canvas, this.state, {
      species: opts.species,
      grounds: REGIONS.map((_, i) => regionArt(i + 1)),
      onBeat: (e) => this.beat(e),
    });
    this.canvas.onpointerdown = (e) => { this.finger = e.pointerId; this.point(e); };
    this.canvas.onpointermove = (e) => { if (e.pointerId === this.finger) this.point(e); };
    this.canvas.onpointerup = (e) => this.lift(e);
    this.canvas.onpointercancel = () => { this.finger = null; this.view.aim = null; };
    window.addEventListener("resize", this.onResize);
    window.addEventListener("keydown", this.onKey);
    this.measure();
    this.turn(0);
    this.say(regionName(1), "area");
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.sayTimer);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKey);
    this.root.remove();
  }

  /** The way out, which ends the run: asked first, with the clock still going. */
  askToLeave(): void {
    if (this.asking || this.state.over) return;
    const wrap = el("div", "buyask"), card = el("div", "buyask-card"), row = el("div", "buyask-row");
    const stay = el("button", "btn buyask-no", "Keep going"), leave = el("button", "cta buyask-yes", "End run");
    const close = (): void => { wrap.remove(); this.asking = null; };
    wrap.id = "infLeave";
    wrap.onclick = (e) => { if (e.target === wrap) close(); };
    stay.onclick = close;
    leave.onclick = () => { close(); this.finish(); };
    row.append(stay, leave);
    card.append(el("h2", "buyask-h", "End this run?"), el("p", "buyask-p", "Your score so far still counts."), row);
    wrap.appendChild(card);
    this.root.appendChild(wrap);
    this.asking = wrap;
  }

  /* -------------------------------------------------------------------- PARTS */

  private top(): HTMLElement {
    const top = el("div", "inf-top"), row = el("div", "inf-row");
    const leave = el("button", "inf-leave");
    leave.id = "infQuit";
    leave.setAttribute("aria-label", "End run");
    leave.appendChild(icon("flag", 18));
    leave.onclick = () => this.askToLeave();
    const middle = el("div", "inf-count");
    middle.setAttribute("role", "status");
    middle.append(this.score);
    const best = el("div", "inf-best");
    best.append(icon("trophy", 15), el("span", undefined, exact(this.opts.best)));
    best.setAttribute("aria-label", `Best score ${exact(this.opts.best)}`);
    row.append(leave, middle, best);
    this.bar.appendChild(this.fill);
    this.bar.setAttribute("aria-hidden", "true");
    top.append(row, this.bar, this.chips);
    return top;
  }

  private foot(): HTMLElement {
    const foot = el("div", "inf-foot"), { ability } = SPECIES[this.opts.species], art = abilityArtFor(ability);
    const face = el("span", "inf-art");
    if (art) {
      const img = el("img");
      img.src = art; img.alt = ""; img.draggable = false;
      face.appendChild(img);
    } else face.appendChild(icon("spark", 24));
    const words = el("span", "inf-name");
    words.append(el("b", undefined, ability.name), this.abilitySays);
    this.ability.type = "button";
    this.ability.id = "infAbility";
    this.ability.append(face, words);
    this.ability.onclick = () => this.cast();
    foot.append(this.lesson, this.ability);
    return foot;
  }

  private measure(): void {
    const w = this.root.clientWidth || window.innerWidth, h = this.root.clientHeight || window.innerHeight;
    const button = this.ability.offsetHeight || 60, below = this.root.getBoundingClientRect().bottom;
    const base = this.ability.getBoundingClientRect().bottom;
    this.view.resize(w, h, button + Math.max(10, below - base));
  }

  /* --------------------------------------------------------------------- PLAY */

  private loop = (): void => { this.frame(); this.raf = requestAnimationFrame(this.loop); };

  /** One picture, and the clock looked at. */
  frame(): void {
    this.view.frame();
    if (this.view.busy) return;
    if (this.state.over) {
      if (!this.told) this.finish();
      return;
    }
    const left = this.deadline - Date.now(), all = climbSeconds(this.state) * 1000;
    this.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, left / all)).toFixed(4)})`;
    this.bar.classList.toggle("low", left <= LOW * 1000);
    if (left <= 0) this.after(idle(this.state), this.deadline);
  }

  /** Give the next turn its time, starting once `ms` of this one have been watched. */
  private turn(ms: number, from = Date.now()): void {
    const { state } = this;
    this.deadline = from + ms + climbSeconds(state) * 1000;
    this.moves = climbMoves(state);
    const live = canClimb(state);
    this.view.reach = this.moves.filter((m) => m.left > 0 || !live).map((m) => m.to);
    this.view.aim = null;
    this.score.textContent = exact(climbScore(state));
    const lesson = this.opts.best ? undefined : LESSONS[state.turn - 1];
    this.lesson.textContent = lesson ?? "";
    this.lesson.hidden = !lesson;
    this.status();
  }

  private after(events: readonly ClimbEvent[], from = Date.now()): void {
    this.turn(this.view.play(events), from);
  }

  private status(): void {
    const { state } = this;
    const chip = (name: string, text: string, good: boolean): HTMLElement => {
      const c = el("span", `inf-chip ${good ? "good" : "bad"}`);
      c.append(icon(name, 13), el("span", undefined, text));
      return c;
    };
    redraw(this.chips, (page) => page.append(
      ...(state.cool ? [chip("clock", `Lava rests ${state.cool}`, true)] : []),
      ...(state.shield ? [chip("defence", `Shield ${state.shield}`, true)] : []),
      ...(!state.cool && state.quake ? [chip("arrow-up", `Lava x2 for ${state.quake}`, false)] : []),
      ...(state.storm ? [chip("clock", `${INFINITE.stormSeconds}s moves ${state.storm}`, false)] : []),
    ));
    const ready = climbReady(state);
    this.ability.classList.toggle("ready", ready);
    this.ability.classList.toggle("on", state.dug || state.shield > 0);
    this.abilitySays.textContent = state.dug ? "Pick where to come up"
      : !state.cooldown ? "Ready" : `Ready in ${state.cooldown} ${state.cooldown === 1 ? "turn" : "turns"}`;
  }

  private cast(): void {
    if (this.view.busy || this.state.over) return;
    // What comes down anywhere on the screen has to know how much of the board that is.
    const under = this.bar.getBoundingClientRect().bottom - this.root.getBoundingClientRect().top;
    const events = useClimbAbility(this.state, this.view.highest(under));
    if (!events) { this.opts.play("deny"); return; }
    const { kind } = SPECIES[this.opts.species].ability;
    this.opts.play(`cast-${kind}`);
    this.view.cast(kind, events);
    // It costs no turn and gives no time back: the clock it was used under is still running.
    const { deadline } = this;
    this.turn(0);
    this.deadline = deadline;
  }

  private go(to: At): void {
    if (this.view.busy || this.state.over) return;
    const move = this.moves.find((m) => m.to.c === to.c && m.to.r === to.r);
    const events = move && climb(this.state, to);
    if (!events) {
      this.opts.play("deny");
      if (move) this.say("Too strong", "bad");
      return;
    }
    this.after(events);
  }

  private at(e: PointerEvent): ClimbMove | undefined {
    const box = this.canvas.getBoundingClientRect(), at = this.view.hit(e.clientX - box.left, e.clientY - box.top);
    return at ? this.moves.find((m) => m.to.c === at.c && m.to.r === at.r) : undefined;
  }

  private point(e: PointerEvent): void {
    const move = this.view.busy ? undefined : this.at(e);
    this.view.aim = move ? { path: move.path, left: move.left } : null;
  }

  private lift(e: PointerEvent): void {
    if (e.pointerId !== this.finger) return;
    this.finger = null;
    this.view.aim = null;
    const move = this.at(e);
    if (move) this.go(move.to);
  }

  private key(e: KeyboardEvent): void {
    const step = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key];
    if (!step || this.asking) return;
    e.preventDefault();
    this.go({ c: this.state.c + step[0], r: this.state.r + step[1] });
  }

  /* -------------------------------------------------------------------- WORDS */

  /** Each thing as it is seen to happen. */
  private beat(e: ClimbEvent): void {
    const { play } = this.opts;
    if (e.type === "step") play("move");
    if (e.type === "fight") play(e.kind === "queen" ? "hive" : "fight");
    if (e.type === "gain" && e.kind !== "mine") play("claim");
    // Said of what she leaves, which is there whether she was fought or rained on.
    if (e.type === "gain" && e.kind === "queen") this.say(`Queen beaten  +${INFINITE.queenPoints}`, "good");
    if (e.type === "over") play("lose");
    if (e.type === "surprise") {
      const said = SURPRISE[e.kind];
      this.say(said.text, said.good ? "good" : "bad");
      play(said.good ? "claim" : "deny");
    }
    if (e.type === "step" || e.type === "fight") {
      const area = Math.floor(e.at.r / LAND_ROWS);
      if (area > this.area) { this.area = area; this.say(regionName(area % REGIONS.length + 1), "area"); }
    }
  }

  private say(text: string, how: "good" | "bad" | "area"): void {
    this.words.className = "inf-say";
    void this.words.offsetWidth;                 // twice running is seen twice
    this.words.textContent = text;
    this.words.className = `inf-say on ${how}`;
    clearTimeout(this.sayTimer);
    this.sayTimer = window.setTimeout(() => { this.words.className = "inf-say"; }, SAY_MS);
  }

  private finish(): void {
    if (this.told) return;
    this.told = true;
    this.state.over = true;
    cancelAnimationFrame(this.raf);
    this.opts.onOver(this.state);
  }
}

/** What the ant's ability does in this mode, for the screen that picks one. */
export const climbAbilityOf = (id: SpeciesId): string => CLIMB_ABILITY[SPECIES[id].ability.kind];

/* ------------------------------------------------------------------- THE CARD */

export interface ClimbResultActions { onAgain: () => void; onChange: () => void; onHome: () => void }

/** How it ended. No rewards on it, because the mode does not pay any. */
export function buildClimbResult(end: ClimbState, before: number, act: ClimbResultActions): HTMLElement {
  const score = climbScore(end), record = score > before;
  const over = el("div", "overlay"), wrap = el("div", "overModalWrap"), card = el("div", "card result inf-result");
  over.id = "over";
  card.id = "overCard";
  const title = el("h1", undefined, exact(score));
  title.id = "overTitle";
  const tag = el("div", record ? "tag inf-record" : "tag", record ? "New best score" : `Best ${exact(before)}`);
  tag.id = "overSub";

  const cells = el("div", "payouts");
  const cell = (mark: Node, value: string, note: string): void => {
    const c = el("div", "payout"), head = el("div", "payv");
    head.append(mark, el("b", undefined, value));
    c.append(head, el("small", undefined, note));
    cells.appendChild(c);
  };
  cell(icon("arrow-up", 17), exact(end.best), end.best === 1 ? "row" : "rows");
  cell(icon("board", 17), exact(end.tiles), end.tiles === 1 ? "tile" : "tiles");
  cell(icon("crown", 17), exact(end.queens), end.queens === 1 ? "queen" : "queens");

  const facts = el("div", "facts");
  const fact = (k: string, v: string): void => {
    const d = el("div", "fact");
    d.append(el("span", "fk", k), el("span", "fv", v));
    facts.appendChild(d);
  };
  fact("Most troops", end.most < 1e6 ? exact(end.most) : compact(end.most));
  fact("Turns", exact(end.turn - 1));

  const acts = el("div", "resultacts"), minor = el("div", "resultminor");
  const again = el("button", "cta begin", "Play again"), change = el("button", "ghostbtn", "Change colony"), home = el("button", "ghostbtn", "Home");
  again.id = "again"; change.id = "reSpecies"; home.id = "overHome";
  again.onclick = act.onAgain; change.onclick = act.onChange; home.onclick = act.onHome;
  minor.append(change, home);
  acts.append(again, minor);
  card.append(title, tag, cells, facts, acts);
  wrap.appendChild(card);
  over.appendChild(wrap);
  return over;
}
