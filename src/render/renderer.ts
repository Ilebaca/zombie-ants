/**
 * The board renderer: owns the canvas, the frame loop and all view-only state.
 *
 * It reads GameState to draw and consumes EngineEvent[] to animate. It never calls into
 * the engine's action functions and never mutates game state — the one-way dependency in
 * PROJECT_GUIDE.md §3 is enforced by this file having no writes to `state`.
 */
import { allTiles, nestTile } from "../engine";
import type { Coord, EngineEvent, GameState, Player, SpeciesId, Tile } from "../engine";
import { boardNow, slowDown } from "./clock";
import { Impact, LET_GO } from "./impact";
import { SPELLS, SpellLayer } from "./spells";
import { Toll } from "./toll";
import { Layout } from "./layout";
import { RevealTracker } from "./reveal";
import { FxLayer } from "./fx";
import { animate } from "./animate";
import { floodDuration, floodFade, planFlood, type Flood } from "./flood";
import { groundPainted } from "./terrain";
import { basicLook, type Look } from "./art";
import { loadColors, setFactionColor, sharePalette } from "./palette";
import { drawPlates, drawSockets, rowsOf, seamsHeld, type Plate } from "./plates";
import {
  drawBackground, drawFillets, drawFlood, drawLeafWalls, drawSelection, drawSurge, drawTile, drawTip, drawTileBevels,
  drawTrails, seedMotes,
  type Mote, type Scene, type Tip,
} from "./board";

export interface RendererOptions {
  /** Species per side — sets the faction colours the whole UI inherits. */
  species: Record<Player, SpeciesId>;
  /** Cosmetic look per side. Defaults to each species' basic look. */
  looks?: Partial<Record<Player, Look>>;
  /**
   * Who is playing, drawn on the ground beside each side's own base (plates.ts). Omitted
   * for a board with nobody named — a test, or a scenario preview.
   */
  plates?: Partial<Record<Player, Plate>>;
  /** How a colony size is written. Passed in: the renderer reads no progression code. */
  colonySize?: (n: number) => string;
  /**
   * THE GROUND THIS MATCH IS PLAYED ON: a url, or nothing for the ground the game draws.
   *
   * A url rather than a region or a chapter, because which picture belongs to which
   * stretch of the road is a progression decision and `render/` may not read one (§3).
   * It arrives late — an image decodes asynchronously — and until it does the drawn
   * ground is what is on screen, so a match never waits on a file.
   */
  ground?: string | null;
  /** Told where the board stands on its canvas, whenever that changes. */
  onPlaced?: (board: { top: number; bottom: number }) => void;
  /** Told when an ability has played and what it did is on the board. */
  onLanded?: () => void;
}

export class BoardRenderer {
  readonly layout: Layout;
  private ctx: CanvasRenderingContext2D | null = null;
  private reveal = new RevealTracker();
  private fx = new FxLayer();
  private spells = new SpellLayer(this.fx.reduced);
  private toll = new Toll(this.fx.reduced);
  private impact = new Impact(this.fx.reduced);
  /** An ability being shown: the board from before it, until when, and what it did. */
  private held: { board: GameState; until: number; events: readonly EngineEvent[] } | null = null;
  private motes: Mote[] = [];
  private raf = 0;
  private startedAt = performance.now();
  private observer: ResizeObserver | null = null;
  private warnedOnce = false;
  /** Set when a resize was attempted against a zero-sized container; retried each frame. */
  private needsResize = true;

  private looks: Record<Player, Look>;
  private selection: Coord | null = null;
  private valid: readonly Coord[] = [];
  private tip: Tip | null = null;

  /** Set during the win-flood finale to hide every soldier count. */
  hideCounts = false;
  /** The winner's wash over the board once the match is decided. */
  private flood: Flood | null = null;
  /** The camera coming down through the canopy at the start of a match. */
  /** True while the colonies are still growing out of their nests. */
  private opening = false;
  /**
   * Where each colony STARTED, for the finale to wash out from.
   *
   * Taken while the board is still untouched. A match is usually won by capturing the
   * loser's nest, and by then the winner owns two — so the board itself can no longer say
   * which one was theirs.
   */
  private home: Partial<Record<Player, Coord>> = {};

  constructor(
    private canvas: HTMLCanvasElement,
    private state: GameState,
    private opts: RendererOptions,
  ) {
    this.layout = new Layout(state.size);
    loadColors();
    // THE LOOKS ARE SETTLED BEFORE THE PAINT, because a skin carries its own palette
    // (engine/skins.ts) and this repaint is the LAST one before the first frame — it used
    // to run on the bare species and quietly undo the colour the app had just set, so a
    // skinned colony wore its own nest shape in the base species' colour.
    this.looks = looksOf(opts);
    this.paint();
    this.motes = seedMotes(this.reveal.reduced);
    this.rememberHomes();
  }

  /**
   * One repaint for both factions, taking each one's look with it.
   *
   * ...AND THE MIRROR RULE (§ the same colony on both sides of the board). When the two
   * colonies would be painted in the same colours, the OPPONENT drops a shade: "for each
   * player's perspective they will be the one with main color." It is decided here
   * because this is the last word on the board's palette — the shell colours the HUD
   * before a renderer exists, and whatever it set is overwritten by this.
   */
  private paint(): void {
    setFactionColor("you", this.opts.species.you, this.looks.you);
    setFactionColor("ai", this.opts.species.ai, this.looks.ai,
      sharePalette(this.opts.species.you, this.opts.species.ai, this.looks.you, this.looks.ai));
  }

  /** Point the renderer at a new match without rebuilding the canvas. */
  reset(state: GameState, opts: RendererOptions): void {
    this.state = state;
    this.opts = opts;
    this.layout.size = state.size;
    this.looks = looksOf(opts);
    this.paint();
    this.reveal.clear();
    this.fx.clear();
    this.impact.clear();
    this.spells.clear();
    this.toll.clear();
    this.held = null;
    this.hideCounts = false;
    this.flood = null;
    this.opening = false;
    this.selection = null;
    this.valid = [];
    this.rememberHomes();
    this.resize();
  }

  /** Snapshot both nests while the board is still the one the match started on. */
  private rememberHomes(): void {
    this.home = {};
    for (const p of ["you", "ai"] as const) {
      const nest = nestTile(this.state, p);
      if (nest) this.home[p] = { c: nest.c, r: nest.r };
    }
  }

  start(): void {
    if (this.raf) return;
    this.resize();
    const host = this.canvas.parentElement;
    if (host && typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(host);
    }
    const loop = (): void => {
      this.frame();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.observer?.disconnect();
    this.observer = null;
  }

  /**
   * Match the canvas to its container.
   *
   * A zero-sized container is ignored rather than measured. `measure` writes the size to
   * `canvas.style`, and an inline `width: 0px` outranks the stylesheet's `100%` — so
   * measuring too early (before first layout, or while the tab is not being composited)
   * would pin the board at zero and never recover, since the container's size never
   * changes afterwards and the observer never fires again. Instead we flag it and retry
   * on the next frame.
   */
  resize(): void {
    const host = this.canvas.parentElement;
    const w = host?.clientWidth ?? this.canvas.clientWidth;
    const h = host?.clientHeight ?? this.canvas.clientHeight;
    if (w < 1 || h < 1) { this.needsResize = true; return; }
    this.needsResize = false;
    this.ctx = this.layout.measure(this.canvas, w, h);
    this.opts.onPlaced?.({ top: this.layout.oy, bottom: this.layout.oy + this.layout.ts * this.layout.size });
  }

  /**
   * Dramatise one action's events.
   *
   * AN ABILITY IS SEEN FIRST AND FELT AFTER: "it should first show the animation and then it
   * should deal damage, break veins, destroy tiles, etc whatever it hits." So with a board from
   * `before` it, that one is what is shown until the ability has played, and then all of what it
   * did happens at once.
   */
  consume(events: readonly EngineEvent[], before?: GameState): void {
    // That it is over is nothing to draw, and no reason to cut an ability short.
    if (events.every((e) => e.type === "gameOver")) return;
    this.land();
    const over = this.spells.cast(events, this.state);
    for (const e of events) {
      if (e.type !== "abilityCast") continue;
      const { shake } = SPELLS[e.kind];
      this.impact.shake(shake.reach, shake.ms, shake.after);
    }
    if (before && over !== null) this.held = { board: before, until: over, events }; else this.show(events);
  }

  private show(events: readonly EngineEvent[]): void {
    animate(events, { reveal: this.reveal, fx: this.fx, toll: this.toll });
    this.toll.settle(this.state);
    if (events.some((e) => e.type === "hiveCaptured")) this.impact.shake(0.17, 650);
  }

  /** What the ability did, now, whether or not it has finished playing. */
  land(): void {
    const { held } = this;
    if (!held) return;
    this.held = null;
    this.show(held.events);
    this.opts.onLanded?.();
  }

  /** How much longer the ability on the screen goes on for, in milliseconds. */
  get casting(): number { return this.held ? Math.max(0, this.held.until - boardNow()) : 0; }

  /** The board as it is being shown, which is behind the match while an ability plays. */
  get shown(): GameState { return this.held?.board ?? this.state; }

  /**
   * THE OPENING: the colonies grow out of their nests.
   *
   * It used to be a CAMERA as well — the clearing small in a frame of undergrowth, the
   * floor growing up to the lens and locking, bushes sliding out of shot, and a supply
   * line running in from off the frame to each nest. All of that is gone, asked for
   * directly: the board is a FIXED frame now and the region's picture is painted to fit
   * that frame exactly (`ART_GRID`), so a camera that pulls back is a camera pulling back
   * off the edge of somebody's artwork.
   *
   * Returns how long the caller should hold the turn for.
   */
  playIntro(): number {
    this.opening = true;
    const span = this.growColonies(boardNow());
    // THE HOLD IS THE FILL'S OWN LENGTH, NEVER A NUMBER WRITTEN DOWN BESIDE IT. It was a
    // flat 820ms, which is the time a THREE-tile front takes — right for the wedge and
    // the hook, and short for the other ten formations, whose far corner is four or five
    // tiles from the nest. So the hold ran out while the colonies were still arriving,
    // and `endIntro` (below) started them over: the opening visibly played twice. Two
    // places spelling out one rule (§7); the reveal is the one that knows.
    return this.reveal.reduced ? 1 : this.reveal.runMs(span);
  }

  /** True while the opening is still running, so a tap can cut it short. */
  get introducing(): boolean { return this.opening; }

  /**
   * Cut the opening short: whatever is still filling lands at once.
   *
   * It used to CLEAR the reveal and grow the colonies again, which made sense while the
   * fill was scheduled for the moment the camera landed — a tap arriving before that had
   * nothing running to settle. The fill starts in `playIntro` now, so starting it here is
   * starting it a second time, and that is exactly what it did at the end of every match
   * opening whose hold expired first. A skip settles; it never replays.
   */
  endIntro(): void {
    if (!this.opening) return;
    this.opening = false;
    this.reveal.clear();
  }

  /** Where the nameplates are written, for the scenery to leave clear. */
  private plateBoxes(ctx: CanvasRenderingContext2D): { x: number; y: number; w: number; h: number }[] {
    if (!this.opts.plates) return [];
    return rowsOf(ctx, this.layout, this.opts.plates, this.opts.colonySize ?? String)
      .map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
  }

  /**
   * The two colonies grow out of their nests rather than being there already — the reveal
   * machinery is exactly the one a capture uses, run over the starting formation with each
   * tile's slot set by how far it sits from the nest.
   *
   * Returns how many tiles the widest of the two fronts has to cross, which is what the
   * hold is worked out from.
   */
  private growColonies(at: number): number {
    let widest = 1;
    for (const p of ["you", "ai"] as const) {
      const nest = nestTile(this.state, p);
      if (!nest) continue;
      const held = allTiles(this.state).filter((t) => t.owner === p);
      const slot = (t: Tile): number => Math.abs(t.c - nest.c) + Math.abs(t.r - nest.r);
      held.sort((a, b) => slot(a) - slot(b));
      this.reveal.begin(held.map((t) => ({
        at: { c: t.c, r: t.r },
        // Grow from the side facing the nest, so the colony unfolds outward from her.
        edge: Math.abs(t.c - nest.c) >= Math.abs(t.r - nest.r)
          ? (t.c >= nest.c ? "L" : "R")
          : (t.r >= nest.r ? "U" : "D"),
        prev: null,
        slot: slot(t),
      })), at);
      // The front has to cross the WHOLE formation, and the two colonies grow together —
      // so the hold is the wider of the two, not the first one measured.
      for (const t of held) widest = Math.max(widest, slot(t) + 1);
    }
    return widest;
  }

  /**
   * THE BLOW THAT ENDS IT, watched slowly: the picture leans in on the nest as it falls,
   * then lets go. Returns how long before the winner may take the board, which is as the
   * picture starts to pull back out: none when there was no nest to fall or when less motion
   * was asked for.
   */
  finalBlow(loser: Player): number {
    this.land();
    const at = this.home[loser];
    if (!at || this.reveal.reduced) return 0;
    slowDown(BLOW_RATE, BLOW_MS * LET_GO);
    this.impact.push(at, 1.7, BLOW_MS);
    this.impact.shake(0.12, BLOW_MS * 0.7);
    this.fx.wave(at, loser === "you" ? "ai" : "you", 3);
    return BLOW_MS * LET_GO;
  }

  /**
   * THE FINALE: the winner consumes the whole board (flood.ts).
   *
   * Returns how long the caller should wait before showing the result card. Nothing here
   * touches the game state — the card still reports the position the match ended in.
   */
  floodWin(winner: Player): number {
    this.land();
    this.hideCounts = true;
    this.selection = null;
    this.valid = [];
    this.flood = planFlood(
      this.state, winner, boardNow(), this.reveal.reduced, this.home[winner] ?? null,
    );
    return floodDuration(this.flood);
  }

  setSelection(selection: Coord | null, valid: readonly Coord[] = []): void {
    this.selection = selection;
    this.valid = valid;
  }

  /** Point at a move, or stop pointing. */
  setTip(tip: Tip | null): void { this.tip = tip; }

  /** True while a reveal is still sweeping — the match screen waits before handing over. */
  get animating(): boolean {
    return this.reveal.animating;
  }

  /** Client (viewport) coordinates → board cell. */
  hit(clientX: number, clientY: number): Coord | null {
    const rect = this.canvas.getBoundingClientRect();
    return this.layout.hit(clientX - rect.left, clientY - rect.top);
  }

  private frame(): void {
    if (this.held && !this.casting) this.land();
    if (this.needsResize) this.resize();
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const now = boardNow();
      this.reveal.step(now);
      ctx.clearRect(0, 0, this.layout.width, this.layout.height);
      const moved = this.impact.frame(this.layout);
      ctx.save();
      if (moved) { ctx.translate(moved.x, moved.y); ctx.scale(moved.zoom, moved.zoom); }

      // The opening is over once the last colony tile has landed.
      if (this.opening && !this.reveal.animating) this.opening = false;

      // The scenery is baked around the names as well as around the board: a fern grown
      // where a name is written reads as clutter over the text. Measured here rather than
      // guessed, so only the props that actually overlap are dropped.
      drawBackground(ctx, this.layout, this.motes, this.startedAt, this.plateBoxes(ctx),
        this.opts.ground);

      const state = this.shown;
      const scene: Scene = {
        ctx,
        layout: this.layout,
        state,
        reveal: this.reveal,
        looks: this.looks,
        hideCounts: this.hideCounts,
        flood: this.flood,
        selection: this.selection,
        valid: this.valid,
        tip: this.tip,
        current: state.current,
        painted: groundPainted(this.opts.ground),
        toll: (t) => this.toll.shown(t),
      };

      // Two passes: every tile's solid under-band first, then every tile face on top, so a
      // colony reads as one slab instead of a grid of separately-shadowed squares.
      drawLeafWalls(scene);
      drawTileBevels(scene);
      for (const row of state.grid) for (const t of row) drawTile(scene, t);
      this.toll.remember(state);
      drawFillets(scene);
      // The colonies' own markings dissolve as the wash starts — a dashed border stroked
      // half outside a flooded cell would otherwise be left showing at its edge.
      const fade = this.flood ? floodFade(this.flood, boardNow()) : 1;
      if (fade > 0) {
        ctx.save();
        ctx.globalAlpha = fade;
        drawSurge(scene);
        drawTrails(scene);
        drawSelection(scene);
        drawTip(scene);
        ctx.restore();
      }
      // On the ground beside each base, and BEFORE the wash: "consumed" takes the whole
      // board, and a name left standing on flooded ground would be the one thing the
      // winner's colour did not reach.
      if (this.opts.plates) {
        const dim = this.flood ? fade : 1;
        drawPlates(ctx, this.layout, this.opts.plates, this.opts.colonySize ?? String, dim);
        // ...and the seams each side holds, lit into the sockets the ground already has.
        drawSockets(ctx, this.layout, {
          you: seamsHeld(state, "you"), ai: seamsHeld(state, "ai"),
        }, scene.painted, dim);
      }

      // Last, and over everything: "consumed" means the veins, the garrisons, the Hive, the
      // gem seams and the rocks all go under it.
      drawFlood(scene);

      this.fx.draw(ctx, this.layout);
      this.spells.draw(ctx, this.layout);
      ctx.restore();
    } catch (err) {
      // A bad frame must never kill the loop — recover on the next tick (e.g. mid-resize).
      if (!this.warnedOnce) {
        this.warnedOnce = true;
        console.warn("render skipped:", err instanceof Error ? err.message : err);
      }
    }
  }
}

/** How the last blow is watched: this long, at this share of the usual speed. */
const BLOW_MS = 1050, BLOW_RATE = 0.35;

/** Both sides' looks, defaulting to the basic one — which is what an opponent always is. */
function looksOf(opts: RendererOptions): Record<Player, Look> {
  return {
    you: opts.looks?.you ?? basicLook(opts.species.you),
    ai: opts.looks?.ai ?? basicLook(opts.species.ai),
  };
}
