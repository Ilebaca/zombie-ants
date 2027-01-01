/**
 * The match screen: HUD, turn timer, action bar, board input.
 *
 * This layer owns *interaction*, not rules. Every legality question — can this tile act,
 * where may it go, what happens when it does — is answered by the engine. The screen only
 * decides what to show, what to say, and when to hand the turn over.
 */
import {
  actionTargets, boardCopy, canActFrom, otherPlayer, endTurn, incomeOf, armyOf, moveOrAttack,
  rally, speciesOf, tileAt, travel, distance, isConnected,
  abilityLasting, abilityReady, abilitySpendsTurn, activateAbility, sparePool, tunnelTargets,
  nestTile,
  tilesOwnedBy, allTiles, neighbours, tutorialAiMove, furthestTravel,
} from "../engine";
import type { AbilityKind, ActionContext, Coord, EngineEvent, GameOverReason, GameState, MapId, Move,
  Look, Player, PlayerMods, SpeciesId, Tile,
} from "../engine";
import { Thinker, adopt } from "../ai/thinker";
import type { LiveMatch, Verdict } from "../platform/online/live-match";
import { AiOpponent, RemoteOpponent } from "./opponent";
import type { OpponentSource } from "./opponent";
import type { Thought } from "../ai/thinker";
import type { Difficulty } from "../ai/search";
import { BoardRenderer, actGapOf, watchMs } from "../render";
// How a colony size is written, handed to the renderer rather than reached for by it: the
// board draws the figure, and the progression layer decides what it looks like.
import { compact } from "../platform";
import type { SpotRect, Tour, TourStep } from "./tour";
import { icon } from "./icons";
import type { Cue, Feedback } from "../platform";
import { el, hudMark } from "./chrome";
import { AbilityBlocks } from "./ability-blocks";
import { abilityArtFor } from "./abilityart";
import { say } from "./says";
import type { Said } from "./says";
import { PRACTICE_LEVELS, nextLevel } from "./practice";
import type { PracticeLevel } from "./practice";
import "./practice.css";

/** Seconds a player gets per move before the turn passes automatically. */
const MOVE_SECONDS = 15;
/**
 * How long the AI sits on its turn before playing, in milliseconds.
 *
 * A move that lands the instant the turn flips reads as a machine answering, not as an
 * opponent deciding — the player never gets to look at the board between the two turns.
 * The pause is rolled fresh every turn inside this range so the rhythm is never metronomic.
 *
 * It is a floor on the whole turn, not a delay on top of one: the search runs off the main
 * thread and whatever it spends comes out of the pause, so Easy deciding in a millisecond
 * and Hard searching for a third of a second still feel like the same opponent thinking.
 */
const AI_THINK_MIN_MS = 900;
const AI_THINK_MAX_MS = 7500;

/**
 * One turn's worth of thinking, the way people spread theirs: mostly two or three seconds,
 * now and then a move they had ready, now and then a long look at the board.
 */
export function thinkingTime(rand: () => number = Math.random): number {
  // A bell curve on a stretched scale. Three rolls are near enough to one.
  const bell = (rand() + rand() + rand()) / 1.5 - 1;
  return Math.min(AI_THINK_MAX_MS, Math.max(AI_THINK_MIN_MS, 2300 * Math.exp(1.15 * bell)));
}

/**
 * How long a match against a person holds on without a line to the server. Longer than the
 * server waits for this phone, so by then the match is settled one way or the other.
 */
const LINE_GIVEUP_MS = 45_000;
/** A nest that fell on the server's board and not on this one. It should never happen. */
const VERDICT_WAIT_MS = 6000;

type Mode = "go" | "rally" | "tunnel";

/**
 * One side's identity, drawn on the ground beside its own base (render/plates.ts).
 *
 * The species is not here: the board already knows what each side is fielding, and two
 * sources for it is two things to disagree.
 */
export interface Nameplate {
  name: string;
  /** Troops. Fixed for the length of the match — a colony is settled when it ends. */
  colony: number;
}

export interface MatchOptions {
  state: GameState;
  mods: Record<Player, PlayerMods>;
  ctx: ActionContext;
  /** What is different about this match, said on a card before the first turn. */
  rule?: { name: string; says: string; icon: string };
  difficulty: Difficulty;
  aiControl?: import("../engine").AdaptiveControl;
  /**
   * Who plays the enemy's turns. Defaults to the local search.
   *
   * Handed in rather than built here so a match against another player is a different
   * source rather than a different screen — the landing path, the animation and the HUD
   * are all the same either way.
   */
  opponent?: OpponentSource;
  /**
   * The match is against a person (platform/online/live-match.ts). `state` is its board.
   *
   * The server's word is final: this player's moves are sent as they land, the opponent's
   * land as they arrive, and the match is over when the server says so.
   */
  live?: LiveMatch;
  /** A match against a person that cannot be finished: no line, or no such match. */
  onLost?: (why: "offline" | "gone") => void;
  map: MapId;
  /** `played` is the wall clock: how long the match was playable, in milliseconds. */
  onExit?: (winner: Player | null, reason: GameOverReason | null, played: number) => void;
  /** Fired when the player casts, so the shell can record the stat. */
  onAbilityCast?: (kind: AbilityKind) => void;
  /**
   * Every batch of engine events, after the renderer has taken them. The shell uses this to
   * score quests. It is a read-only pass-through: the match does not care what happens to
   * them, and the engine stays unaware that anything is listening.
   */
  onEvents?: (events: readonly EngineEvent[]) => void;
  /**
   * Sound and haptics. Optional: a match with none is a silent match, not a broken one,
   * which is what every test and every platform without an audio device gets.
   */
  feedback?: Feedback;
  /**
   * Walk a new player through their first turn. The overlay belongs to the app shell, so
   * the meta tour and this one are the same tour and never appear at once.
   */
  tutorial?: boolean;
  tour?: Tour;
  /**
   * Who is playing, on both sides. The match shows them and nothing else: it does not read
   * the profile (that is the shell's job) and nothing here can change a colony.
   */
  plates?: Partial<Record<Player, Nameplate>>;
  /**
   * What each colony is WEARING (engine/skins.ts). The screen is handed it rather than
   * reading the profile, for the same reason the plates are: this file does not know the
   * progression layer exists, and an opponent always fields the basic look anyway.
   */
  looks?: Partial<Record<Player, Look>>;
  /**
   * THE GROUND THIS MATCH IS PLAYED ON, as a url (`ui/regions.ts`).
   *
   * Handed in like the plates and the looks: this screen does not read the profile, so it
   * does not know which chapter the colony is on and therefore which region it is
   * fighting through. Absent means the ground the game draws.
   */
  ground?: string | null;
  /** Steps the meta walk already showed, so this half's counter carries on from it. */
  tourFrom?: number;
  /** The last step was finished or skipped: the tutorial is over for good. */
  onTutorialDone?: () => void;
  /**
   * A MATCH BEING PICKED BACK UP, not started (platform/suspend.ts).
   *
   * `state` is already the board it left off on — replayed from the record, so this screen
   * never rebuilds anything. What it needs told is the two things a board cannot say: the
   * moves that got it here, so the record it hands back is the WHOLE match rather than the
   * second half of one, and the wall clock already spent, so the result card reports the
   * match rather than the sitting.
   *
   * It also skips the opening. `playIntro()` is a match STARTING, and playing the
   * camera down onto a board thirty turns old says the wrong thing — the same rule the
   * history replay follows.
   */
  resumed?: { moves: readonly Move[]; playedMs: number };
  /**
   * A move was accepted, or the turn changed hands. The shell writes the match down from
   * here, so an app that is closed between two turns can be opened on the same board.
   *
   * It fires from ONE place (`remember`), because a move that is played and not recorded
   * is a resume onto a board the player never reached.
   */
  onProgress?: () => void;
  /**
   * PRACTICE (`App.startPractice`): the same match against the computer, which can be stopped
   * at any moment and asked what it would do. Nothing else in the game can be paused.
   */
  practice?: { level: PracticeLevel; onLevel: (level: PracticeLevel) => void };
}

export class MatchScreen {
  private root: HTMLDivElement;
  private canvas!: HTMLCanvasElement;
  private renderer: BoardRenderer;

  private el!: {
    youArmy: HTMLElement; aiArmy: HTMLElement;
    hiveChip: HTMLElement; hiveV: HTMLElement;
    timeBand: HTMLElement; timeFill: HTMLElement; timeLabel: HTMLElement;
    bMove: HTMLButtonElement; bRally: HTMLButtonElement;
    bAbility: HTMLButtonElement; bEnd: HTMLButtonElement; bSurr: HTMLButtonElement;
  };

  private mode: Mode = "go";
  private selection: Coord | null = null;
  private valid: Coord[] = [];

  private timeLeft = MOVE_SECONDS;
  /** Each side's ability, at the edge of the screen by its own base. */
  private blocks: AbilityBlocks;
  /** Puts away what is being read in the middle of the screen, if anything is. */
  private shut: (() => void) | null = null;
  /** Who has used an ability in the turn being played. */
  private used: Player | null = null;
  private soundTimer: number | null = null;
  private timerId: number | null = null;
  /** Practice only: stopped, and what came due meanwhile, to be done on carrying on. */
  private paused: { at: number; due: (() => void)[] } | null = null;
  private pausedMs = 0;
  private readonly pauseButton = el("button", "btn surr m-pause");
  /** Practice only: what works out a suggestion, once one has been asked for. */
  private adviser: Thinker | null = null;
  private advising = false;
  private aiTimer: number | null = null;
  /** Holds the result card back while the winner's wash plays. */
  private endTimer: number | null = null;
  /** Holds the turn back while the camera comes down onto the board. */
  private introTimer: number | null = null;
  /** finish() is reachable from several paths; the finale plays once. */
  /**
   * THE MATCH CLOCK. Wall time from the moment the opening hands over to the moment the
   * match is decided, latched there so a card that sits on screen does not keep counting.
   *
   * It lives here rather than in the engine, and it has to: the engine is pure and seeded,
   * so the same moves must replay identically (PROJECT_GUIDE.md §4.1) — and a real clock is the
   * one input that never does. Nothing about the game reads it; it is a fact ABOUT the
   * match, reported when it is over.
   *
   * The opening is not counted. It plays the same length every time and the player cannot
   * act during it, so charging them for it would put the same two seconds on every match.
   */
  private startedAt = 0;
  private endedAt = 0;

  private finishing = false;
  private surrenderArmed = false;
  private surrenderTimer: number | null = null;
  /** Why the match ended. Only the engine's gameOver event carries it. */
  private endReason: GameOverReason | null = null;
  /**
   * WHO IS ACROSS THE BOARD, as a source of turns rather than as the AI.
   *
   * The screen used to call the local search directly, which left no way at all for a turn
   * to arrive from another player. It asks this instead, and a remote opponent is a
   * different class handed in through the options (`ui/opponent.ts`) rather than a rewrite
   * of the turn loop.
   */
  private opponent: OpponentSource;
  /** Cancels a turn in flight when the match ends or the screen is torn down. */
  private thinking = new AbortController();

  /** The match as data, for a history entry or a server to verify. Null before it starts. */
  get record(): Move[] { return this.moves; }

  /**
   * EVERY MOVE, IN ORDER — the match as data.
   *
   * Written down beside the actions rather than derived from the events, because events
   * describe what HAPPENED and a replay needs what was ASKED FOR: one capture event could
   * have come from a move, a long send or a won fight. Only moves the engine accepted are
   * kept, so the list always replays (engine/protocol.ts).
   */
  private moves: Move[] = [];

  /**
   * Write one move down and tell the shell.
   *
   * Every action funnels through here rather than pushing for itself: the record and the
   * suspension have to agree exactly, and six push sites is six chances for one of them to
   * be the move that is never saved.
   */
  private remember(mine: boolean, ...moves: Move[]): void {
    this.moves.push(...moves);
    for (const move of moves) this.opts.live?.land(move, this.state, mine);
    this.opts.onProgress?.();
  }
  /**
   * Bumped whenever this match stops caring about an answer still in flight — torn down, or
   * already finished. The AI thinks off the main thread now, so a reply can arrive after the
   * board it was thinking about has gone.
   */
  private generation = 0;

  constructor(host: HTMLElement, private opts: MatchOptions) {
    // A resumed match keeps the moves that got the board here, so the record it hands back
    // at the end is the whole match rather than the part played after the phone rang.
    if (opts.resumed) this.moves = [...opts.resumed.moves];
    const { live } = opts;
    this.opponent = opts.opponent
      ?? (live && new RemoteOpponent("ai", async (signal) => {
        const move = await live.next(signal);
        return move ? [move] : [];
      }, opts.mods, opts.ctx))
      ?? new AiOpponent("ai", opts.difficulty, opts.ctx, opts.aiControl);
    this.root = document.createElement("div");
    this.root.className = "match";
    // `.match` is `display: contents` (skin.css) so header/timeband/main/footer are laid
    // out by #app itself, exactly as they are in the legacy build — this wrapper exists
    // only to tear them all down at the end of a match.
    //
    // In a STYLESHEET rather than as an inline style here, and that is the whole reason it
    // moved: an inline style outranks every rule, so the landscape layout — which needs
    // this wrapper to become a real grid — could not override it without `!important`.
    this.root.innerHTML = MARKUP;
    /*
     * THE ACTION BAR'S MARKS ARE DRAWN, NOT TYPESET.
     *
     * They were emoji — a crossed sword, a flag, a sparkle, a skip glyph and a white flag,
     * five pictures from five illustrators rendered differently on every platform. This is
     * the screen a player spends the whole game on, and it was the loudest remaining
     * "unconsidered" signal in the app (PROJECT_GUIDE.md §10). The markup names a mark and the
     * shell fills it in, because the shell is one HTML string and an SVG cannot be one.
     */
    for (const slot of Array.from(this.root.querySelectorAll<HTMLElement>(".ic[data-ic]"))) {
      slot.replaceChildren(icon(slot.dataset.ic as string, 20));
    }
    host.appendChild(this.root);
    this.bind();

    this.renderer = new BoardRenderer(this.canvas, opts.state, {
      species: opts.state.species,
      // Who is playing is drawn ON THE GROUND, beside each side's own base — so it is the
      // renderer's, not the screen's. Settled for the length of the match either way.
      plates: opts.plates,
      colonySize: compact,
      looks: opts.looks,
      ground: opts.ground,
      onPlaced: (board) => this.placeBlocks(board),
      onLanded: () => this.refreshHUD(),
    });
    const main = this.canvas.parentElement ?? this.root, { species } = opts.state;
    this.blocks = new AbilityBlocks(main, { you: speciesOf(species.you).ability, ai: speciesOf(species.ai).ability },
      (who) => this.readAbility(who));
  }

  start(): void {
    this.opts.live?.attach({
      onBoard: (state, moves) => this.takeBoard(state, moves),
      onOver: (verdict) => this.hearVerdict(verdict),
      onStatus: () => this.checkLine(),
    });
    this.renderer.start();
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    // THE FOOTER HAS TO BE ITS FINAL SIZE BEFORE THE FIRST FRAME. The ability button's
    // label is two lines once it names the ability and its cooldown, and one line in the
    // static markup — so filling it in at the first turn grew the footer by five pixels,
    // which shrank the canvas, which fired the ResizeObserver, which re-measured the board
    // and re-baked the scenery. A blink at the exact moment the opening handed over, with
    // different rocks and sticks on the other side of it.
    this.refreshHUD();
    // A RESUMED MATCH DOES NOT OPEN, it carries on. `playIntro()` is a match starting, and
    // flying the camera down onto a board thirty turns old says something that is not true
    // — the same reason a history replay has no opening either. It goes straight to the
    // turn, on the board it was left on.
    if (this.opts.resumed) { this.openMatch(); return; }
    // The camera comes down through the canopy first, and the colonies fill in from their
    // nests (`BoardRenderer.playIntro`). The clock does not start until it is over.
    this.introTimer = window.setTimeout(this.openMatch, this.renderer.playIntro());
  }

  /**
   * The opening is finished — because it ran its course, or because the player tapped
   * through it. Either way the turn begins exactly once.
   */
  private openMatch = (): void => {
    if (this.introTimer) { clearTimeout(this.introTimer); this.introTimer = null; }
    if (!this.startedAt) this.startedAt = performance.now();
    this.renderer.endIntro();
    const { rule } = this.opts;
    // Read first, then played: nobody's clock runs under the card.
    if (rule && !this.opts.resumed) {
      this.read({ title: rule.name, body: rule.says, over: "Wild Weekend", colour: "#ffd23f", art: hudMark(rule.icon, 72) },
        () => this.beginTurn());
      return;
    }
    this.beginTurn();
    if (this.opts.tutorial && this.opts.tour) this.startTour();
  };

  /* ----------------------------------------------------------------------- TOUR */

  /**
   * The first-turn walkthrough. It PAUSES the match: `startTimer` refuses to run while the
   * tour is up, so a player reading a step never loses the turn to the clock. The steps
   * that ask for a tap wait for the deed rather than the tap — selecting a tile and moving
   * into one are confirmed from `tap()`, so a tap that the engine refused does not count.
   */
  private startTour(): void {
    const tour = this.opts.tour;
    if (!tour) return;
    this.stopTimer();
    const done = (over: boolean) => (): void => {
      this.opts.onTutorialDone?.();
      // Taking the queen was a real action on a real turn, so the turn passes and the REAL
      // opponent takes it from here — that is the hand-over the walk has been rehearsing.
      // A skip is different: the player may not have acted at all, and taking their turn
      // away for pressing Skip would be a strange thank-you.
      if (over && !this.state.over && this.state.current === "you") this.handOver();
      else this.startTimer();
    };
    // The counter carries on from the meta walk rather than restarting: it is one
    // tutorial, and "1 / 13" right after "12 / 25" reads as a second one starting.
    tour.start(this.tourSteps(), {
      onDone: done(true),
      onSkip: done(false),
      done: this.opts.tourFrom ?? 0,
      total: (this.opts.tourFrom ?? 0) + MatchScreen.TOUR_STEPS,
    });
  }

  /** True while the walkthrough is playing the enemy's turn for it. */
  private scripted = false;
  /** The beat between two tutorial lessons, while the board plays in the clear. */
  private watchTimer: number | null = null;

  private get touring(): boolean {
    return this.opts.tour?.running === true;
  }

  /** A board cell as a viewport rectangle, for the tour's spotlight. */
  private cellRect(at: Coord | null): SpotRect | null {
    if (!at) return null;
    const box = this.canvas.getBoundingClientRect();
    const layout = this.renderer.layout;
    if (!box.width || layout.ts <= 0) return null;
    return {
      left: box.left + layout.x0(at.c), top: box.top + layout.y0(at.r),
      width: layout.ts, height: layout.ts,
    };
  }

  /* ------------------------------------------------------ THE WALKTHROUGH'S TILES

     Every one of these reads the board as it stands rather than remembering a coordinate.
     A step opens turns after the list was written, with the enemy having moved in between,
     so a captured coordinate would be pointing at history. */

  /** Home, and the camp the arrangement puts beside the enemy tile (engine/tutorial.ts). */
  private home(): Tile | null { return nestTile(this.state, "you"); }

  /** The enemy tile: an AI colony standing on the Hive guard in front of the queen. */
  private foeCell(): Tile | null {
    return allTiles(this.state).find((t) => t.owner === "ai" && t.terrain === "hiveG") ?? null;
  }

  private camp(): Tile | null {
    const foe = this.foeCell();
    if (foe) {
      const beside = neighbours(this.state, foe).find((n) => n.owner === "you");
      if (beside) return beside;
    }
    // Once the enemy tile is taken the camp IS that tile: the fist moved onto it.
    const queen = this.queenCell();
    const q = queen ? tileAt(this.state, queen.c, queen.r) : null;
    return q ? neighbours(this.state, q).find((n) => n.owner === "you") ?? null : null;
  }

  /**
   * A tile to teach with — never the nest and never the camp.
   *
   * The nest is the army the rally is going to gather, and the camp is where it gathers;
   * spending either on a demonstration takes the last two steps away.
   */
  private spare(t: Tile): boolean {
    return t !== this.home() && t !== this.camp();
  }

  private moveSource(): Tile | null {
    return tilesOwnedBy(this.state, "you").find(
      (t) => this.spare(t) && canActFrom(this.state, t) && this.freeNeighbour(t) !== null,
    ) ?? null;
  }

  /** Empty ground beside a tile: what a move CLAIMS, rather than shuffling troops around. */
  private freeNeighbour(from: Tile | null): Coord | null {
    if (!from) return null;
    for (const at of actionTargets(this.state, from)) {
      if (distance(from, at) !== 1) continue;
      const t = tileAt(this.state, at.c, at.r);
      if (t && !t.owner && t.guard === 0 && t.terrain === "ground") return at;
    }
    return null;
  }

  private travelSource(): Tile | null {
    return tilesOwnedBy(this.state, "you").find(
      (t) => this.spare(t) && canActFrom(this.state, t) && this.travelTarget(t) !== null,
    ) ?? null;
  }

  /** The furthest a long send reaches — the engine owns the rule (engine/tutorial.ts). */
  private travelTarget(from: Tile | null): Coord | null {
    return from ? furthestTravel(this.state, from) : null;
  }

  private queenCell(): Coord | null {
    const t = allTiles(this.state).find((x) => x.terrain === "hiveQ");
    return t ? { c: t.c, r: t.r } : null;
  }

  /** A hive tile the player has taken — the doorstep the queen is attacked from. */
  private doorstep(): Tile | null {
    const queen = this.queenCell();
    if (!queen) return null;
    const q = tileAt(this.state, queen.c, queen.r);
    return q ? neighbours(this.state, q).find((n) => n.owner === "you" && canActFrom(this.state, n)) ?? null : null;
  }

  private at(t: Tile | null): Coord | null {
    return t ? { c: t.c, r: t.r } : null;
  }

  /**
   * THE ENEMY ANSWERS, between one lesson and the next.
   *
   * A turn handed over is half of how this game works, and a walkthrough where the enemy
   * never moves teaches a solitaire. It is NOT the real AI: the reply is decided in the
   * engine (`tutorialAiMove`) so the board the next step is about is the board the step was
   * written for. The real opponent takes over the moment the walk ends.
   *
   * It is run from the WATCH between two lessons (`tourWatch`) rather than from the next
   * step's `enter`. Under `enter` the reply animated beneath the next instruction and
   * four black panels — the player was told the enemy had moved and never saw it happen.
   *
   * Returns how long its events want to be watched, so the watch can hold the dark off
   * for exactly that and no longer.
   */
  private enemyReplies(): number {
    if (!this.touring || this.state.over || this.state.current !== "you") return 0;
    this.clearSelection();
    // Everything in here is the enemy's doing, and none of it answers the step the player
    // is looking at — a scripted capture would otherwise complete a "take ground" step
    // that the player had not taken.
    this.scripted = true;
    let played: readonly EngineEvent[] = [];
    try {
      this.consume(endTurn(this.state, this.opts.mods));
      if (this.state.over) return 0;
      played = tutorialAiMove(this.state, this.opts.ctx);
      this.consume(played);
      if (this.state.over) return 0;
      this.consume(endTurn(this.state, this.opts.mods));
    } finally {
      this.scripted = false;
    }
    this.refreshHUD();
    return watchMs(played);
  }

  /**
   * Turn a batch of events into the deed a step is waiting for.
   *
   * The steps wait for what actually RESOLVED rather than for the tap that started it, so
   * a move the engine refused leaves the step standing.
   *
   * The deeds are read off the whole BATCH, not one event at a time, because the events do
   * not map one-to-one onto lessons. Walking onto empty ground is a `capture` and not a
   * `move` — `move` is reinforcing a tile you already hold — and a capture is also what a
   * won fight and the end of a long send produce. So "took ground" is a capture with no
   * fight and no march anywhere in the batch.
   *
   * The signal is deferred to a microtask, and that is not decoration: it opens the next
   * step, whose `enter` may hand the turn over — and the caller we are inside is not
   * finished. A step opened DURING the batch had the board changed under it.
   */
  private tourSignals(events: readonly EngineEvent[]): void {
    const tour = this.opts.tour;
    // The enemy's scripted reply is not an answer to the step on screen.
    if (!tour || this.scripted) return;

    const kinds = new Set(events.map((e) => e.type));
    const deeds: string[] = [];
    if (kinds.has("hiveCaptured")) deeds.push("queen");
    if (kinds.has("travel")) deeds.push("travel");
    if (kinds.has("rally")) deeds.push("rally");
    if (kinds.has("abilityCast")) deeds.push("ability");
    for (const e of events) {
      if (e.type !== "combat") continue;
      // The queen's own capture is announced by hiveCaptured; anything else fought for is
      // an attack, wherever it was standing.
      if (tileAt(this.state, e.at.c, e.at.r)?.terrain !== "hiveQ") deeds.push("attack");
    }
    if (!kinds.has("travel") && !kinds.has("combat")
      && (kinds.has("move") || kinds.has("capture"))) deeds.push("move");

    if (!deeds.length) return;
    this.tourWatch(tour, deeds, events);
  }

  /**
   * THE BEAT BETWEEN TWO LESSONS: the dark stands back, the board plays, the enemy
   * answers, and only then does the next instruction arrive.
   *
   * Everything a lesson teaches happens AFTER the tap it asks for, and all of it used to
   * happen behind the overlay — the player's own move resolved between four black panels
   * and the enemy's reply animated under the next instruction. Reported directly: "when
   * we play steps of attack and move and all those similar we need to see what happens...
   * tell the player what to do like now, and when he does, just delay the animation a bit
   * so the whole screen can get visible again, then the action is played, the enemy plays
   * their move, and then we get the next step."
   *
   * THE LENGTHS ARE THE BATCH'S OWN, never a number written here. `watchMs` is the same
   * arithmetic `playAI` already holds the hand-over open for, so a long send waits for its
   * trail and a cast-then-march waits for both halves — the one place that decides how
   * long a batch takes to play is `render/animate.ts` (§7).
   *
   * AND THE QUEEN IS NOT ANSWERED. She is the last lesson; what follows is the hand-over
   * the whole walk has been rehearsing, so a reply there would be the enemy taking a turn
   * in front of a step that is asking the player to give them one.
   */
  private tourWatch(tour: Tour, deeds: readonly string[], events: readonly EngineEvent[]): void {
    const go = (): void => { for (const deed of deeds) tour.signal(deed); };
    // Outside the walkthrough there is nothing to stand back from, and the signal still
    // has to be deferred: it opens the next step, and the caller we are inside of has
    // not finished — a step opened DURING the batch has the board changed under it.
    if (!this.touring) { queueMicrotask(go); return; }

    this.clearWatch();
    tour.standBack(true);
    const answered = deeds.some((d) => ANSWERED.has(d));
    this.watchTimer = window.setTimeout(() => {
      const reply = answered ? this.enemyReplies() : 0;
      this.watchTimer = window.setTimeout(() => {
        this.watchTimer = null;
        tour.standBack(false);
        go();
      }, reply);
    }, watchMs(events));
  }

  /** Drop a watch in flight, so a torn-down screen leaves no timer calling into it. */
  private clearWatch(): void {
    if (this.watchTimer !== null) { clearTimeout(this.watchTimer); this.watchTimer = null; }
  }

  /**
   * How many steps the match half of the tutorial has.
   *
   * The same for every colony, so the meta half can put the whole tutorial's length on its
   * counter before this screen exists. `onboarding.test.ts` holds the two in step.
   */
  static readonly TOUR_STEPS = 12;

  private tourSteps(): TourStep[] {
    /* FIVE THINGS, EACH ON ITS OWN TURN, EACH IN TWO TAPS.
     *
     * Move, long send, rally, attack, queen — and every one of them is "pick the tile up,
     * then say where it goes", because that is how the player will do it for the rest of
     * their life in this game. Teaching the second tap without the first would leave them
     * with a board they cannot start. The enemy answers between them (`enemyReplies`), and
     * the dark does the rest: the only tap that can land is the one being asked for, so
     * nothing here is real free play until the walk is over. */
    return [
      {
        id: "nest",
        title: "Your nest",
        text: "The corner tile is your queen, and your whole army is sitting in her. Every "
          + "tile you hold has to trace a path back to her; if she falls the match is over.",
        rect: () => this.cellRect(this.at(this.home())),
        pad: 4,
      },
      {
        id: "pickMove",
        title: "Pick a tile up",
        text: "Every move is two taps: the tile you are moving FROM, then where it goes. "
          + "Tap this one. A tile can act with two or more soldiers — one always stays "
          + "behind to hold the ground.",
        rect: () => this.cellRect(this.at(this.moveSource())),
        pad: 4,
        advance: "signal",
        awaits: "select",
      },
      {
        id: "move",
        title: "Take ground",
        text: "The lit tiles are where those soldiers can go. Tap this one — empty ground "
          + "is claimed just by walking onto it.",
        rect: () => this.cellRect(this.freeNeighbour(this.moveSource())),
        pad: 4,
        advance: "signal",
        awaits: "move",
      },
      {
        id: "pickSend",
        title: "The long send",
        text: "That was your turn, and the enemy has just taken theirs. Now something "
          + "further away: tap this tile.",
        rect: () => this.cellRect(this.at(this.travelSource())),
        pad: 4,
        advance: "signal",
        awaits: "select",
      },
      {
        id: "send",
        title: "March, and lay a vein",
        text: "Tap the far tile. Beyond a neighbour your soldiers march instead, laying a "
          + "vein behind them — it carries supply and can be cut, but it produces nothing.",
        rect: () => this.cellRect(this.travelTarget(this.travelSource())),
        pad: 4,
        advance: "signal",
        awaits: "travel",
      },
      {
        id: "rallybtn",
        title: "Make a fist",
        text: "The Hive is in the middle of the board, and there is an enemy colony sitting "
          + "on the guard in front of her. Time to gather. Tap Rally.",
        find: () => this.root.querySelector("#bRally"),
        advance: "signal",
        awaits: "mode:rally",
      },
      {
        id: "rally",
        title: "All of it, onto one tile",
        text: "Tap your camp beside the Hive. Every spare soldier in the colony marches to "
          + "it, and everywhere else is left holding one — so this is a commitment.",
        rect: () => this.cellRect(this.at(this.camp())),
        pad: 4,
        advance: "signal",
        awaits: "rally",
      },
      {
        id: "pickAttack",
        title: "Pick the fist up",
        text: "Same two taps as before. Tap the tile your army is standing on.",
        rect: () => this.cellRect(this.at(this.camp())),
        pad: 4,
        advance: "signal",
        awaits: "select",
      },
      {
        id: "attack",
        title: "Attack",
        text: "Tap the enemy tile. Attack and defence are pure arithmetic — no dice — so "
          + "you can count it out first. Win and their garrison is destroyed and the tile "
          + "is yours; lose and your attackers are the ones who are gone.",
        rect: () => this.cellRect(this.at(this.foeCell())),
        pad: 4,
        advance: "signal",
        awaits: "attack",
      },
      {
        id: "pickQueen",
        title: "One tile from her",
        text: "Your army moved onto the ground it took, and that ground was the queen's "
          + "guard — so she is next door now. Pick the tile up.",
        rect: () => this.cellRect(this.at(this.doorstep())),
        pad: 4,
        advance: "signal",
        awaits: "select",
      },
      {
        id: "queen",
        title: "Take the queen",
        text: "Tap her. Taking the QUEEN — not just her guards — hands your whole colony a "
          + "growth surge for a few turns.",
        rect: () => this.cellRect(this.queenCell()),
        pad: 4,
        advance: "signal",
        awaits: "queen",
      },
      {
        id: "done",
        title: "The rest is yours",
        text: "That is the whole game: spread, surround, consume. Take the enemy nest in "
          + "the far corner and the match is yours. Off you go.",
        find: () => this.root.querySelector("header"),
        pad: 2,
      },
    ];
  }

  destroy(): void {
    if (this.touring) this.opts.tour?.stop();
    this.generation++;
    this.thinking.abort();
    this.opponent.dispose();
    this.adviser?.dispose();
    this.renderer.stop();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.clearTimers();
    this.clearWatch();
    if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null; }
    if (this.soundTimer) { clearTimeout(this.soundTimer); this.soundTimer = null; }
    this.shut?.();
    this.blocks.destroy();
    if (this.introTimer) { clearTimeout(this.introTimer); this.introTimer = null; }
    if (this.lineTimer) { clearTimeout(this.lineTimer); this.lineTimer = null; }
    if (this.verdictTimer) { clearTimeout(this.verdictTimer); this.verdictTimer = null; }
    this.opts.live?.dispose();
    this.root.remove();
  }

  /* ------------------------------------------------------------------ DOM WIRING */

  private bind(): void {
    const pick = <T extends HTMLElement>(id: string): T => {
      const el = this.root.querySelector<T>("#" + id);
      if (!el) throw new Error(`match screen is missing #${id}`);
      return el;
    };
    this.canvas = pick<HTMLCanvasElement>("cv");
    this.el = {
      youArmy: pick("youArmy"), aiArmy: pick("aiArmy"),
      hiveChip: pick("hiveChip"), hiveV: pick("hiveV"),
      timeBand: pick("timeBand"), timeFill: pick("timeFill"), timeLabel: pick("timeLabel"),
      bMove: pick<HTMLButtonElement>("bMove"), bRally: pick<HTMLButtonElement>("bRally"),
      bAbility: pick<HTMLButtonElement>("bAbility"), bEnd: pick<HTMLButtonElement>("bEnd"),
      bSurr: pick<HTMLButtonElement>("bSurr"),
    };

    // Every control skips the opening rather than acting through it. The footer is DOM, so
    // it is live while the colonies are still growing in — and End turn during the opening
    // would hand the first turn over before the match had visibly started.
    const acting = (): boolean => {
      if (!this.introTimer) return true;
      this.openMatch();
      return false;
    };
    this.el.bMove.onclick = () => { if (acting() && this.settling === null) this.setMode("go"); };
    this.el.bRally.onclick = () => { if (acting() && this.settling === null) this.setMode("rally"); };
    this.el.bEnd.onclick = () => {
      if (!acting()) return;
      if (this.mine) this.passTurn();
    };
    this.el.bSurr.onclick = () => { if (acting()) this.onSurrender(); };

    this.el.bAbility.onclick = () => { if (acting()) this.onAbility(); };
    if (this.opts.practice) this.bindPractice();
  }

  /* -------------------------------------------------------------------- PRACTICE */

  /** A pause beside the white flag, and at the top left who is being played and a tip. */
  private bindPractice(): void {
    const { practice } = this.opts;
    if (!practice) return;
    this.pauseButton.id = "bPause";
    this.pauseButton.onclick = () => { if (this.paused) this.unpause(); else this.pause(); };
    this.markPause();
    this.el.bSurr.before(this.pauseButton);

    const corner = el("div", "m-corner"), tip = el("button", "btn m-ask");
    tip.id = "bTip";
    tip.append(icon("bulb", 18), el("span", undefined, "Tip"));
    tip.onclick = () => void this.advise();
    // A press makes it harder, and after the hardest it is easy again.
    const who = el("button", "btn m-level");
    who.id = "practiceLevel";
    let { level } = practice;
    const name = (): void => {
      who.textContent = PRACTICE_LEVELS[level];
      who.setAttribute("aria-label", `Computer plays ${PRACTICE_LEVELS[level]}. Press to change`);
    };
    name();
    who.onclick = () => {
      level = nextLevel(level);
      if (this.opponent instanceof AiOpponent) this.opponent.difficulty = level;
      practice.onLevel(level);
      name();
    };
    const says = el("div", "m-tip");
    says.id = "tipSays";
    says.setAttribute("role", "status");
    says.hidden = true;
    corner.append(who, tip, says);
    this.el.timeBand.appendChild(corner);
  }

  /** It shows what pressing it does: two bars while the game runs, an arrow while it stands. */
  private markPause(): void {
    const name = this.paused ? "Resume" : "Pause", face = el("span", "ic");
    face.appendChild(icon(this.paused ? "play" : "pause", 20));
    this.pauseButton.replaceChildren(face);
    this.pauseButton.title = name;
    this.pauseButton.setAttribute("aria-label", name);
  }

  get practising(): boolean { return !!this.opts.practice; }

  /** Do it now, or on carrying on if the game is stopped. */
  private whenRunning(what: () => void): void {
    if (this.paused) this.paused.due.push(what); else what();
  }

  /**
   * STOP, whoever's turn it is: the clock, the opponent, and a turn on its way to changing
   * hands. Something already moving on the board finishes moving.
   */
  pause(): void {
    if (!this.practising || this.paused || this.state.over) return;
    this.stopTimer();
    this.paused = { at: performance.now(), due: [] };
    this.markPause();
    this.updateTimerUI();
  }

  /** Carry on from exactly there. */
  unpause(): void {
    const held = this.paused;
    if (!held) return;
    this.paused = null;
    this.markPause();
    // Only what the match clock was already counting: it may have been stopped before it began.
    if (this.startedAt) this.pausedMs += performance.now() - Math.max(held.at, this.startedAt);
    if (held.due.length) for (const what of held.due) what();
    else if (!this.introTimer) this.runClock(false);
  }

  /**
   * WHAT WOULD THE BEST PLAYER HERE DO? The coach (ai/coach.ts) works out the player's own
   * turn on a copy of the board, and its first move is pointed at. It is a suggestion:
   * nothing is played, and the clock goes on. It can be asked for while the game is paused.
   */
  private async advise(): Promise<void> {
    if (!this.yours || this.introTimer || this.advising) return;
    this.advising = true;
    const button = this.root.querySelector("#bTip"), { turn } = this.state, played = this.moves.length;
    button?.classList.add("thinking");
    this.adviser ??= new Thinker();
    const thought = await this.adviser.think(this.state, "you", "coach", this.opts.ctx);
    this.advising = false;
    button?.classList.remove("thinking");
    // Whatever has been done since, it is not advice for this board.
    if (!this.root.isConnected || !this.yours || this.state.turn !== turn || this.moves.length !== played) return;
    this.point(thought.moves[0]);
  }

  /**
   * Say it, and show it: the places marked, or the button to press. It touches nothing the
   * player has in hand and stays up while they tap around, until they have made a move.
   */
  private point(move: Move | undefined): void {
    this.clearTip();
    const says = this.root.querySelector<HTMLElement>("#tipSays");
    if (!says) return;
    let press: HTMLElement | null = null, text = "";
    if (!move || move.do === "end") { press = this.el.bEnd; text = "End your turn"; }
    else if (move.do === "ability") {
      const { name } = speciesOf(this.state.species.you).ability;
      press = this.el.bAbility;
      text = move.at ? `${name}: dig here` : `Use ${name} now`;
      if (move.at) this.renderer.setTip({ to: move.at });
    } else if (move.do === "rally") {
      press = this.el.bRally;
      text = "Rally here";
      this.renderer.setTip({ to: move.to });
    } else {
      this.renderer.setTip({ from: move.from, to: move.to });
      text = this.outcome(move);
    }
    press?.classList.add("advised");
    says.textContent = text;
    says.hidden = false;
  }

  /** What the suggested move comes to, tried on a copy. */
  private outcome(move: { do: "move" | "travel"; from: Coord; to: Coord }): string {
    if (move.do === "travel") return "Send troops here";
    const t = tileAt(this.state, move.to.c, move.to.r);
    if (t?.owner === "you") return "Move troops here";
    const fight = moveOrAttack(structuredClone(this.state), move.from, move.to, this.opts.ctx).find((e) => e.type === "combat");
    if (fight?.type !== "combat") return "Take this tile";
    return fight.won ? `Attack: you win with ${fight.survivors} left` : `Attack: it leaves them ${fight.survivors}`;
  }

  private clearTip(): void {
    if (!this.opts.practice) return;
    this.renderer.setTip(null);
    for (const b of Array.from(this.root.querySelectorAll(".advised"))) b.classList.remove("advised");
    const says = this.root.querySelector<HTMLElement>("#tipSays");
    if (says) says.hidden = true;
  }

  /**
   * Cast the species ability. It is a FREE extra action — the turn continues afterwards,
   * so the player can still move. Tunnelling is the exception: it needs a target tap and
   * deliberately ends the turn.
   */
  private onAbility(): void {
    const s = this.state;
    if (!this.mine) return;
    const ability = speciesOf(s.species.you).ability;

    if (!abilityReady(s, "you")) return;

    if (ability.kind === "tunnel") {
      if (sparePool(s, "you") < 5) {
        return;
      }
      this.setMode("tunnel");
      return;
    }

    const before = boardCopy(s), events = activateAbility(s, "you", this.opts.mods.you, { foe: this.opts.mods.ai });
    if (events.length) this.remember(true, { do: "ability" });
    if (!events.length) {
      return;
    }
    this.opts.onAbilityCast?.(ability.kind);
    this.act(events, before);
    this.clearSelection();
    this.refreshHUD();
    if (s.over) this.finish();
  }

  /** What an ability does, for a tap on either side's block. */
  private readAbility(who: Player): void {
    const ability = speciesOf(this.state.species[who]).ability, painted = abilityArtFor(ability);
    const art = painted ? el("img") : null;
    if (art && painted) { art.src = painted; art.alt = ""; }
    this.read({
      title: ability.name, body: ability.desc, art,
      over: this.opts.plates?.[who]?.name ?? (who === "you" ? "You" : "Enemy"),
      colour: who === "you" ? "var(--you-glow)" : "var(--ai-glow)",
    });
  }

  /**
   * Something to read, in the middle of the screen, until it is put away. The match goes on
   * under it: nothing that is opened may stop either side's clock.
   */
  private read(said: Said, then: () => void = () => {}): void {
    this.shut?.();
    const shut = say(this.root, said, () => { this.shut = null; then(); });
    this.shut = () => { this.shut = null; shut(); };
  }

  /** Where the free ground is, on each side of the board, for the blocks to stand on. */
  private placeBlocks(board: { top: number; bottom: number }): void {
    const box = (at: string): DOMRect | undefined => this.root.querySelector(at)?.getBoundingClientRect();
    const main = box("main"), clock = box("#timeBand"), row = box(".brow4");
    if (!main || !clock || !row || row.height <= 0) return;
    this.blocks.place({
      ai: { top: clock.bottom - main.top, bottom: board.top },
      you: { top: board.bottom, bottom: row.top - main.top },
    });
  }

  private get state(): GameState { return this.opts.state; }

  /* ------------------------------------------------------------------- TURN FLOW */

  private beginTurn(): void {
    this.used = null;
    this.keepBlocks();
    this.selection = null;
    this.valid = [];
    this.clearTip();
    this.mode = "go";
    this.syncModeButtons();
    this.disarmSurrender();
    this.refreshHUD();
    this.renderer.setSelection(null, []);

    if (this.state.over) { this.clearTimers(); this.finish(); return; }

    // Put down between acting and the turn passing: it was spent, and is not to be had again.
    if (this.state.current === "you" && this.spent && !this.touring) { this.handOver(); return; }

    this.startTimer();
    // Thinking starts at once and happens off the main thread, so it overlaps the fill the
    // player's own move is still playing out. The beat before the AI MOVES is kept below.
    if (this.state.current === "ai") void this.runAI();
  }

  /** When the player last did something, and how long it takes to be seen. */
  private seen = { at: 0, ms: 0 };
  private settling: number | null = null;

  /** It is the player's turn, and they have not already spent it. */
  private get yours(): boolean {
    return !this.state.over && this.state.current === "you" && this.settling === null;
  }

  /** The player may act: that, and the game is running. */
  private get mine(): boolean { return this.yours && !this.paused; }

  /** Something the player did, on their own turn. */
  private act(events: readonly EngineEvent[], before?: GameState): void {
    this.seen = { at: Date.now(), ms: watchMs(events) };
    this.clearTip();
    this.consume(events, before);
  }

  /**
   * THE PLAYER'S TURN ENDS ONCE WHAT THEY DID HAS BEEN SEEN, and not in the same instant.
   *
   * "The calculation is in my turn and during my turn when I'm attacking, and then after the
   * calculation, then it switches to his turn." The fight was always worked out at the tap,
   * but the turn passed with it: the numbers fell under "Enemy turn", with the troops the
   * enemy grows at the start of one already added on top. It is what the enemy's own turn has
   * always done (`playAI`). The clock goes on running; it just has nothing left to end.
   */
  private passTurn(): void {
    if (this.settling !== null) return;
    const { at, ms } = this.seen, wait = Math.min(ms, at + ms - Date.now());
    if (wait <= 0 || this.state.over) { this.handOver(); return; }
    this.settling = window.setTimeout(() => this.whenRunning(() => this.handOver()), wait);
  }

  /** Has the turn being played already had its one action? Only a record can say, after a restart. */
  private get spent(): boolean {
    const last = this.moves[this.moves.length - 1];
    return !!last && (last.do === "move" || last.do === "travel" || last.do === "rally" || (last.do === "ability" && !!last.at));
  }

  private handOver(): void {
    if (this.state.over) { this.finish(); return; }
    this.clearTimers();
    const mine = this.state.current === "you";
    const events = endTurn(this.state, this.opts.mods);
    // Recorded like any other move: a replay has no other way to know the turn changed
    // hands, and whose move each one is comes from the board it is replayed onto.
    this.remember(mine, { do: "end" });
    this.consume(events);
    this.beginTurn();
  }

  private async runAI(): Promise<void> {
    this.aiTimer = null;
    if (this.state.over) { this.finish(); return; }
    const gen = this.generation;
    const started = performance.now();
    const thinkFor = thinkingTime();

    const thought = await this.opponent.takeTurn(this.state, this.thinking.signal);
    // The match may have ended — surrendered, or torn down — while it was thinking. Adopting
    // the searched board then would undo that, so the answer is simply dropped. A remote
    // opponent that never answered arrives here as a null, and is dropped the same way.
    if (!thought || gen !== this.generation || this.state.over) return;
    if (this.opts.live) {
      // A person has already done their thinking, and a move this board cannot take means
      // it is not the board they are playing on.
      if (thought.moves.length) this.playAI(thought, gen); else this.opts.live.sync();
      return;
    }

    // However fast the answer came back, the AI sits on the move for the rest of its think
    // time. The searched board is NOT adopted yet: it lands with the animation that shows
    // it (see `playAI`).
    const beat = Math.max(0, thinkFor - (performance.now() - started));
    this.aiTimer = window.setTimeout(() => this.whenRunning(() => this.playAI(thought, gen)), beat);
  }

  /**
   * The AI's move lands, and is animated, in the same tick.
   *
   * The board must not change before the animation that dramatises it. Adopting the searched
   * board as soon as the answer arrived showed the finished move — troops already on the far
   * tile, in the enemy's colour — and only then played the reveal that was supposed to be
   * showing it happening. It read as the destination flashing and then being animated into.
   */
  private playAI(thought: Thought, gen: number): void {
    this.aiTimer = null;
    if (gen !== this.generation) return;
    // Whatever was left on their clock is not this player's: once the board says it is their
    // turn, a tick from it would hand the new turn straight back.
    this.stopTimer();
    const before = boardCopy(this.state);
    adopt(this.state, thought.next);
    this.remember(false, ...thought.moves);
    const events = thought.events;
    this.consume(events, before);
    this.refreshHUD();
    // Let the reveal finish before handing over — flipping the turn mid-sweep cuts the
    // animation off. A turn that CAST and then marched plays for a beat longer, because the
    // march waits for the cast to be seen (render/animate.ts), and the hand-over has to
    // wait with it or the second half is cut off exactly where it matters.
    const play = events.length ? watchMs(events) : 200;
    this.aiTimer = window.setTimeout(() => this.whenRunning(this.closeEnemyTurn), play);
  }

  /**
   * The enemy's turn is finished with.
   *
   * THE OPPONENT MAY HAVE ENDED IT ITSELF. The local search hands back a board with its
   * move played and the turn still its own, leaving the hand-over to the screen — but a
   * REMOTE opponent sends a whole turn as data (`ui/opponent.ts`), and a move list that
   * carries its own `end` lands a board where it is already the player's move. Ending it
   * again took the player's turn away the instant it began, which is the sort of fault
   * that only shows up the day there is a second person on the other side.
   */
  private closeEnemyTurn = (): void => {
    if (this.state.over) { this.finish(); return; }
    if (this.state.current === "ai") {
      if (!this.opts.live) { this.handOver(); return; }
      // A person sends their turn a move at a time and ends it themselves.
      this.runClock(false);
      void this.runAI();
      return;
    }
    this.beginTurn();
  };

  /**
   * The match is over.
   *
   * The winner takes the whole board before the card comes up (render/flood.ts). A popup
   * over a board frozen mid-fight told the player it was over without ever showing it; the
   * wash is the showing, and the card waits for it.
   *
   * Reachable from several paths — a queen falling, a surrender, the server — and
   * more than once from some of them, so it latches. Without that a second call would start
   * a second wash and queue a second card.
   */
  /** How long the match has been playable, in milliseconds. Latched once it is over. */
  get playedMs(): number {
    // Time already spent on this match before it was put down carries over, or a match
    // resumed for one turn would report itself as a thirty-second game (platform/suspend.ts).
    const before = this.opts.resumed?.playedMs ?? 0;
    if (!this.startedAt) return before;
    return before + (this.endedAt || performance.now()) - this.startedAt - this.pausedMs;
  }

  private finish(): void {
    if (this.finishing) return;
    // One that an ability ended is not over until it has been seen to end it.
    const { casting } = this.renderer;
    if (casting) {
      this.endTimer ??= window.setTimeout(() => { this.endTimer = null; this.renderer.land(); this.finish(); }, casting);
      return;
    }
    if (this.opts.live && !this.opts.live.verdict && !this.conceded) {
      // This board says it is over; the server says so too in a moment, or puts it right.
      this.clearTimers();
      return;
    }
    this.finishing = true;
    this.paused = null;
    this.pauseButton.remove();
    this.root.querySelector(".m-corner")?.remove();
    this.shut?.();
    this.endedAt = performance.now();
    this.clearTimers();
    this.renderer.setSelection(null, []);
    const winner = this.state.winner;
    this.updateTimerUI();

    // THE BED STOPS WHERE THE MATCH DOES, and it has to stop BEFORE the cue. The war bed
    // is a drum kit and an ostinato; a fanfare played over it is two pieces of music at
    // once and neither of them wins. What comes next is decided by the app — the menu bed
    // on the way home, the war bed again on the next match.
    this.opts.feedback?.setMusic(null);
    // `destroy()` cancels either, so a screen torn down on the way never hands out a card.
    const take = (): void => {
      this.cue(winner === "you" ? "win" : "lose");
      this.endTimer = window.setTimeout(() => {
        this.endTimer = null;
        this.opts.onExit?.(winner, this.endReason, this.playedMs);
      }, winner ? this.renderer.floodWin(winner) : 0);
    };
    // A nest that fell is watched falling. Nobody struck a blow in a surrender.
    const blow = winner && this.endReason === "nest" ? this.renderer.finalBlow(otherPlayer(winner)) : 0;
    if (!blow) { take(); return; }
    this.cue("blow");
    this.endTimer = window.setTimeout(take, blow);
  }

  /* ------------------------------------------------------------- AGAINST A PERSON */

  /** Given up on this phone, which needs nobody's agreement. */
  private conceded = false;
  private lineTimer: number | null = null;
  private verdictTimer: number | null = null;

  /** The server's board, because this one was not it. */
  private takeBoard(state: GameState, moves: readonly Move[]): void {
    if (this.finishing) return;
    this.generation++;
    this.thinking.abort();
    this.thinking = new AbortController();
    this.clearTimers();
    this.renderer.land();
    adopt(this.state, state);
    this.moves = [...moves];
    this.opts.onProgress?.();
    if (!this.introTimer) this.beginTurn();
  }

  private hearVerdict(verdict: Verdict): void {
    if (this.finishing) return;
    if (this.state.over) { this.settleBy(verdict); return; }
    // The move that won it is still on its way to this board, and is worth seeing.
    if (verdict.why === "nest" || verdict.why === "wipe") {
      this.verdictTimer = window.setTimeout(() => this.settleBy(verdict), VERDICT_WAIT_MS);
      return;
    }
    this.settleBy(verdict);
  }

  private settleBy({ won, why }: Verdict): void { this.conclude(won ? "you" : "ai", why); }

  /** Either end of the line may have moved. */
  private checkLine(): void {
    const { live } = this.opts;
    if (!live || this.finishing) return;
    this.updateTimerUI();
    if (live.gone) { this.opts.onLost?.("gone"); return; }
    if (!live.reconnecting) {
      if (this.lineTimer) clearTimeout(this.lineTimer);
      this.lineTimer = null;
    } else this.lineTimer ??= window.setTimeout(() => this.opts.onLost?.("offline"), LINE_GIVEUP_MS);
  }

  /**
   * The match is decided by something other than the board: somebody left, gave up, or
   * stopped playing. The board is told so everything downstream reads one answer.
   */
  conclude(winner: Player, reason: GameOverReason): void {
    if (this.finishing) return;
    this.conceded = true;
    this.disarmSurrender();
    if (this.introTimer) { clearTimeout(this.introTimer); this.introTimer = null; this.renderer.endIntro(); }
    const settled = this.state.over && this.state.winner === winner;
    this.state.over = true;
    this.state.winner = winner;
    if (!settled) this.consume([{ type: "gameOver", winner, reason }]);
    this.finish();
  }

  /** An ability is heard as it is seen, then what it did, or the march behind it when its turn comes. */
  private hear(events: readonly EngineEvent[]): void {
    const wait = actGapOf(events) || this.renderer.casting;
    for (const e of events) {
      if (e.type !== "abilityCast") continue;
      this.used = e.owner;
      this.blocks.show(e.owner);
      this.cue(`cast-${e.kind}`);
    }
    if (!wait) { this.cue(loudestOf(events)); return; }
    this.soundTimer = window.setTimeout(() => { this.soundTimer = null; this.cue(loudestOf(events)); }, wait);
  }

  /** A block stays in while its ability is going on, or for the turn it was used in. */
  private keepBlocks(): void {
    const going = (who: Player): boolean => this.used === who || abilityLasting(this.state, who);
    this.blocks.keep({ you: going("you"), ai: going("ai") });
  }

  /** Mark a moment, if there is anything to mark it with. */
  private cue(c: Cue | null): void {
    if (c) this.opts.feedback?.play(c);
  }

  /* ----------------------------------------------------------------------- INPUT */

  private onPointerDown = (e: PointerEvent): void => {
    // A tap during the opening skips it. Sitting through the same opening every match is
    // the fastest way to make an animation hated.
    if (this.introTimer) { this.openMatch(); return; }
    // While an ability plays the board on the screen is not the one a tap would land on.
    if (!this.mine || this.renderer.casting) return;
    const at = this.renderer.hit(e.clientX, e.clientY);
    if (!at) return;
    this.tap(at);
  };

  private tap(at: Coord): void {
    const t = tileAt(this.state, at.c, at.r);
    if (!t) return;

    if (this.mode === "tunnel") {
      if (!this.valid.some((v) => v.c === at.c && v.r === at.r)) {
        return;
      }
      const before = boardCopy(this.state);
      const events = activateAbility(this.state, "you", this.opts.mods.you, { target: at, foe: this.opts.mods.ai });
      this.setMode("go");
      if (!events.length) {
        return;
      }
      this.opts.onAbilityCast?.("tunnel");
      this.remember(true, { do: "ability", at });
      this.act(events, before);
      this.refreshHUD();
      // Tunnelling spends the turn — `abilitySpendsTurn` in the engine owns that rule, and
      // the AI obeys the same one. The walkthrough keeps the turn, as everywhere else here.
      if (!this.touring && abilitySpendsTurn(speciesOf(this.state.species.you).ability.kind)) {
        this.passTurn();
      }
      return;
    }

    if (this.mode === "rally") {
      if (t.owner === "you" && isConnected(this.state, t)) {
        const events = rally(this.state, at);
        if (events.length) {
          this.remember(true, { do: "rally", to: at });
          this.act(events);
          // The walkthrough keeps the turn (see the move branch), so the mode has to come
          // back by itself — `handOver` is what normally resets it.
          if (this.touring) this.setMode("go");
          else this.passTurn();
        }
      }
      return;
    }

    // selecting a source
    if (!this.selection) {
      if (canActFrom(this.state, t)) this.select(at);
      return;
    }

    // tapping the selected cell again deselects
    if (this.selection.c === at.c && this.selection.r === at.r) {
      this.clearSelection();
      return;
    }

    if (this.valid.some((v) => v.c === at.c && v.r === at.r)) {
      const from = this.selection;
      // Distance picks the action: a neighbour is a move/attack, anything further is a travel.
      const adjacent = distance(from, at) === 1;
      const events = adjacent
        ? moveOrAttack(this.state, from, at, this.opts.ctx)
        : travel(this.state, from, at);

      this.clearSelection();
      if (events.length) {
        this.remember(true, { do: adjacent ? "move" : "travel", from, to: at });
        this.act(events);
        this.refreshHUD();
        // The step waits for the deed to RESOLVE — `tourSignals`, from the events — so a
        // tap the engine refused leaves it standing, and a long send does not answer the
        // step that asked for a move. The turn is handed over by the walkthrough itself,
        // between one lesson and the next (`enemyReplies`).
        if (!this.touring) this.passTurn();
      }
      return;
    }

    // otherwise reselect, if that tile can act
    if (canActFrom(this.state, t)) this.select(at);
    else this.clearSelection();
  }

  private select(at: Coord): void {
    const t = tileAt(this.state, at.c, at.r);
    if (!t) return;
    this.selection = at;
    this.valid = actionTargets(this.state, t);
    this.renderer.setSelection(this.selection, this.valid);
    this.opts.tour?.signal("select");
  }

  private clearSelection(): void {
    this.selection = null;
    this.valid = [];
    this.renderer.setSelection(null, []);
  }

  private setMode(m: Mode): void {
    this.mode = m;
    this.clearSelection();
    // The walkthrough's Rally step waits for the mode to actually change rather than for
    // the press — same rule as everywhere else here: a tap the app did not act on must
    // leave the step standing rather than march the tutorial on without the player.
    this.opts.tour?.signal("mode:" + m);
    if (m === "tunnel") {
      // highlight every diggable tile, since there is no source to select first
      this.valid = tunnelTargets(this.state, "you");
      this.renderer.setSelection(null, this.valid);
    }
    this.syncModeButtons();
  }

  private syncModeButtons(): void {
    this.el.bMove.classList.toggle("on", this.mode === "go");
    this.el.bRally.classList.toggle("on", this.mode === "rally");
    this.el.bAbility.classList.toggle("armed", this.mode === "tunnel");
  }

  /* ------------------------------------------------------------------- SURRENDER */

  /**
   * THE PLAYER LEFT AND DID NOT COME BACK IN TIME.
   *
   * A match left by closing the app holds for thirty seconds and is then forfeited to
   * the enemy (platform/suspend.ts). That is a SURRENDER as far as everything downstream
   * is concerned — the same engine call, the same reason on the result card, the same
   * settlement — because it is the same thing: a match conceded rather than played out.
   * Calling it anything else would be a second kind of defeat for the career, the quests
   * and the history to learn about.
   *
   * IT DOES NOT ASK, which is the whole difference from the button. The two-tap confirm
   * exists so a fat finger cannot throw a match away; there is nobody here to ask, and
   * the question was already answered by not coming back. It also does not care whose
   * turn it is — a disconnect on the enemy's turn is still a disconnect.
   */
  forfeit(): void {
    if (this.state.over) return;
    this.opts.live?.resign();
    this.conclude("ai", "surrender");
  }

  private onSurrender(): void {
    if (this.state.over || this.state.current !== "you") return;
    if (!this.surrenderArmed) {
      // Two taps to confirm — forfeiting by fat finger would be maddening.
      this.surrenderArmed = true;
      this.el.bSurr.classList.add("armed");
      this.setLabel(this.el.bSurr, "Confirm?");
      this.surrenderTimer = window.setTimeout(() => this.disarmSurrender(), 3000);
      return;
    }
    this.forfeit();
  }

  private disarmSurrender(): void {
    this.surrenderArmed = false;
    if (this.surrenderTimer) { clearTimeout(this.surrenderTimer); this.surrenderTimer = null; }
    this.el.bSurr.classList.remove("armed");
    this.setLabel(this.el.bSurr, "Surrender");
  }

  private setLabel(btn: HTMLButtonElement, text: string): void {
    const lb = btn.querySelector(".lb");
    if (lb) lb.textContent = text;
  }

  /* ----------------------------------------------------------------------- TIMER */

  /** A fresh turn: the whole length, counting down. */
  private startTimer(): void { this.runClock(true); }

  /**
   * Run the turn clock. `restart` gives the turn its full length; WITHOUT it the clock
   * picks up from whatever is left, which is what a tutorial step needs. Every reason the clock may not run is gathered here, so a pause cannot
   * resume into a state that should still be holding it.
   */
  private runClock(restart: boolean): void {
    this.stopTimer();
    if (this.state.over) { this.updateTimerUI(); return; }
    // A tutorial step holds the match still: reading one must never cost the turn.
    if (this.touring) { this.updateTimerUI(); return; }
    if (restart) this.timeLeft = MOVE_SECONDS;
    this.updateTimerUI();
    if (this.paused) return;
    this.timerId = window.setInterval(() => {
      this.timeLeft--;
      this.updateTimerUI();
      if (this.timeLeft <= 0) {
        // The clock goes on ticking under a person's empty turn, because the line above the
        // board counts down how long an absent one has left.
        if (!this.opts.live || this.state.current === "you") this.stopTimer();
        if (!this.state.over && this.state.current === "you") this.passTurn();
      }
    }, 1000);
  }

  private stopTimer(): void {
    if (this.timerId) { clearInterval(this.timerId); this.timerId = null; }
  }

  private clearTimers(): void {
    this.stopTimer();
    if (this.aiTimer) { clearTimeout(this.aiTimer); this.aiTimer = null; }
    if (this.settling !== null) { clearTimeout(this.settling); this.settling = null; }
    if (this.paused) this.paused.due = [];
    if (this.surrenderTimer) { clearTimeout(this.surrenderTimer); this.surrenderTimer = null; }
  }

  private updateTimerUI(): void {
    const isAI = this.state.current === "ai";
    const t = Math.max(0, this.timeLeft | 0);
    const frac = Math.max(0, Math.min(1, t / MOVE_SECONDS));
    const fill = this.el.timeFill;

    if (frac >= 1) {
      // A new turn snaps to full — easing back up would read as time being *added*.
      fill.style.transition = "none";
      fill.style.transform = "scaleX(1)";
      void fill.offsetWidth;                 // force the snap before easing is restored
      fill.style.transition = "";
    } else {
      fill.style.transform = `scaleX(${frac})`;
    }
    this.el.timeBand.classList.toggle("ai", isAI);
    this.el.timeBand.classList.toggle("low", !isAI && t <= 5);
    this.el.timeLabel.textContent = this.lineTrouble()
      ?? `${this.paused ? "Paused" : isAI ? "Enemy turn" : "Your turn"} · Turn ${this.state.turn}`;
  }

  /** What is wrong with the connection, if anything is, in place of whose turn it is. */
  private lineTrouble(): string | null {
    const { live } = this.opts;
    if (!live || this.state.over) return null;
    if (live.reconnecting) return "Reconnecting…";
    if (live.foeAwayUntil === null) return null;
    return `Opponent left · ${Math.max(0, Math.ceil((live.foeAwayUntil - Date.now()) / 1000))}s`;
  }

  /* ------------------------------------------------------------------------- HUD */

  private refreshHUD(): void {
    // The armies are counted as the board is showing them, and the button is always up to date.
    const { state } = this, s = this.renderer.shown;
    this.updateTimerUI();
    this.el.youArmy.textContent = `${armyOf(s, "you")} / +${incomeOf(s, "you", this.opts.mods.you)}`;
    this.el.aiArmy.textContent = `${armyOf(s, "ai")} / +${incomeOf(s, "ai", this.opts.mods.ai)}`;

    const chip = this.el.hiveChip;
    if (s.hive.phase === "buff") {
      // Whose surge it is, the way everything up here says whose it is: by its colour.
      chip.className = `hivechip awake ${s.hive.owner === "you" ? "yours" : "theirs"}`;
      this.el.hiveV.textContent = `×${s.hive.level + 1} (${s.hive.buffLeft})`;
    } else if (s.hive.phase === "cooling") {
      // She is dead and her ground is bare. Saying "Lvl 2" here reads as a queen standing
      // there to be fought, which is the opposite of what is on the board.
      chip.className = "hivechip";
      this.el.hiveV.textContent = `Back in ${s.hive.coolLeft}`;
    } else {
      chip.className = "hivechip awake";
      this.el.hiveV.textContent = "Lvl " + s.hive.level;
    }

    const ability = speciesOf(state.species.you).ability;
    const ready = abilityReady(state, "you") && state.current === "you";
    const lb = this.el.bAbility.querySelector(".lb");
    if (lb) {
      // WORDS, not an hourglass. The turns left is the number a player is counting down,
      // and "3 turns" says what "⏳ 3" only implies — in a glyph the device chose.
      const turns = state.cooldown.you;
      const status = turns > 0 ? `${turns} turn${turns === 1 ? "" : "s"}` : "ready";
      lb.replaceChildren(document.createTextNode(ability.name), el("b", undefined, status));
    }
    this.el.bAbility.classList.toggle("armed", ready || this.mode === "tunnel");
    this.el.bAbility.classList.toggle("cool", state.cooldown.you > 0);
  }

  /**
   * Hand a batch of events to the renderer, then to whoever else is listening.
   *
   * The renderer goes first: it owns the dramatisation, and a listener must never be able to
   * delay or reorder what the player sees.
   */
  private consume(events: readonly EngineEvent[], before?: GameState): void {
    for (const e of events) if (e.type === "gameOver") this.endReason = e.reason;
    this.renderer.consume(events, before);
    this.hear(events);
    this.keepBlocks();
    this.opts.onEvents?.(events);
    this.tourSignals(events);
  }
}

/** The lessons the enemy answers — every one but the last (see `tourWatch`). */
const ANSWERED = new Set(["move", "travel", "rally", "attack"]);

/**
 * ONE cue per batch, and it is the loudest thing that happened.
 *
 * A single action produces a whole batch — a long send is a dozen `veinLaid` and a
 * `capture`; an attack is a `combat` and then a `capture` — and playing a sound for each
 * would be a rattle. The batch gets the sound of the biggest thing in it, in the order a
 * player would rank them.
 *
 * Returns null for a batch with nothing worth marking, which is most of them: production
 * ticking over is not an event a player needs to hear.
 */
export function loudestOf(events: readonly EngineEvent[]): Cue | null {
  let best: Cue | null = null;
  const rank: Cue[] = ["move", "travel", "fight", "destroy", "hive"];
  const take = (c: Cue): void => {
    if (best === null || rank.indexOf(c) > rank.indexOf(best)) best = c;
  };
  for (const e of events) {
    if (e.type === "hiveCaptured") take("hive");
    // A queen growing back onto a colony that camped on her grave is a fight, and a tile
    // she takes off them is ground coming apart. A respawn onto empty ground stays quiet.
    else if (e.type === "hiveRespawn") for (const h of e.stormed) take(h.taken ? "destroy" : "fight");
    // Ground coming apart outranks a fight: a trail collapsing or a garrison burned off
    // the map is the bigger thing that happened, even when a fight caused it.
    else if (e.type === "veinPruned") take("destroy");
    else if (e.type === "effectDamage" && e.wiped) take("destroy");
    else if (e.type === "combat") take("fight");
    // A long send is the same movement going much further, and gets the longer scurry.
    else if (e.type === "travel") take("travel");
    // A plain `move` is reinforcing ground already held — no capture event, and for a long
    // time no sound either, so half of what a player does was silent.
    else if (e.type === "capture" || e.type === "move" || e.type === "rally") take("move");
  }
  return best;
}

const MARKUP = `
  <header>
    <div class="stat you" role="group" aria-label="Your army"><span class="v" id="youArmy">0 / +0</span></div>
    <div class="stat ai" role="group" aria-label="Enemy army"><span class="v" id="aiArmy">0 / +0</span></div>
    <div class="hivechip" id="hiveChip" role="group" aria-label="The Hive"><span class="v" id="hiveV">—</span></div>
  </header>
  <div class="timeband" id="timeBand">
    <div class="timebar"><i id="timeFill"></i></div>
    <div class="timelabel" id="timeLabel">Your turn · Turn 1</div>
  </div>
  <main>
    <canvas id="cv" role="img" aria-label="The board. Both armies and the turn are read out above it."></canvas>
    <div class="hint" id="hint">Tap one of your cells, then tap where to act.</div>
  </main>
  <footer>
    <div class="brow brow4">
      <button class="btn on" id="bMove"><span class="ic" data-ic="attack"></span><span class="lb">Move / Attack</span></button>
      <button class="btn" id="bRally"><span class="ic" data-ic="flag"></span><span class="lb">Rally</span></button>
      <button class="btn ability" id="bAbility"><span class="ic" data-ic="spark"></span><span class="lb">Ability</span></button>
      <button class="btn end" id="bEnd"><span class="ic" data-ic="skip"></span><span class="lb">End turn</span></button>
    </div>
    <div class="brow surrow">
      <button class="btn surr" id="bSurr" title="Surrender" aria-label="Surrender"><span class="ic" data-ic="surrender"></span><span class="lb">Surrender</span></button>
    </div>
  </footer>
`;

export type { SpeciesId };
