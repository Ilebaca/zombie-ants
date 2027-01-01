/**
 * INFINITE, DRAWN: seven tiles across, as many rows as the screen has room for, and lava
 * coming up from the bottom of it.
 *
 * The ground is cut out of the ten regions the 9x9 is painted on: each picture has clean
 * slabs, pits, crystals and a queen in known cells of its grid, so a board that never
 * repeats is laid from the same art, and the country changes as they climb.
 *
 * The rules have finished by the time anything here moves. `play` is handed what happened
 * in a turn and puts it on a timeline, and until each thing's moment comes the picture is
 * the one before it, exactly as on the 9x9 (PROJECT_GUIDE.md §3).
 */
import { INFINITE, canBeat, climbTile, compact, key, leaveTrail, seeded } from "../engine";
import type { AbilityKind, At, ClimbEvent, ClimbState, ClimbTile, SpeciesId } from "../engine";
import { basicLook, nestArt } from "./art";
import { countBadge, drawHiveCount, shade } from "./board";
import { boardNow } from "./clock";
import { FxLayer } from "./fx";
import { Impact } from "./impact";
import { Layout } from "./layout";
import { SPECIES_COL, hexA, ownerCol } from "./palette";
import { filletPath, rrect, rrectC } from "./shapes";
import { SPELLS, SpellLayer } from "./spells";
import type { Hit } from "./spells";
import { ART_GRID, groundArt } from "./terrain";
import { canvasFont } from "./typography";

const TAU = Math.PI * 2;
/** How long a tile takes to cross, a fight takes to settle, and the lava takes to rise. */
export const STEP_MS = 150, FIGHT_MS = 170, LAVA_MS = 340, SINK_MS = 900;
/** The most there is between the first and the last thing an ability did. */
const SPREAD_MS = 260;
/** Rows before the country changes. */
export const LAND_ROWS = 40;
/** How much of a row the lava's edge stands above the band at the foot of the screen. */
const LAVA_SHOWN = 0.55;
/** The fewest rows a screen may show before the tiles shrink to fit more in. */
const LEAST_ROWS = 10.5;

const PLAIN: readonly (readonly [number, number])[] =
  [[1, 1], [2, 1], [3, 1], [6, 1], [7, 1], [2, 2], [3, 2], [5, 2], [6, 2], [1, 6], [2, 6], [5, 6], [6, 6], [7, 6], [1, 7], [5, 7], [6, 7], [7, 7]];
const PITS: readonly (readonly [number, number])[] = [[2, 3], [6, 3], [2, 5], [6, 5]];
const SEAM = [5, 1] as const, QUEEN = [4, 4] as const;

/** Who lives in each region: whoever stands out on that ground. The second is for when the
    player has brought the first. */
const LOCALS: readonly (readonly [SpeciesId, SpeciesId])[] = [
  ["leafcutter", "carpenter"], ["bullet", "carpenter"], ["pharaoh", "ghost"], ["bullet", "leafcutter"], ["fire", "bullet"],
  ["leafcutter", "carpenter"], ["pharaoh", "fire"], ["bullet", "leafcutter"], ["carpenter", "leafcutter"], ["pharaoh", "leafcutter"],
];

const GOOD = "#4ac707", GAIN = "#b8ff8a", BAD = "#ff4a3d", GOLD = "#ffd23f", COLD = "#8fe3ff";

/** Rows count upwards here and pixels count downwards. */
class ClimbLayout extends Layout {
  /** The row at the top of the band, and how tall the band is. */
  from = 0;
  band = 0;

  constructor() { super(INFINITE.width); }

  override measure(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
    const ctx = super.measure(canvas, w, h);
    this.ts = Math.max(8, Math.min(w / this.size, (h - this.band) / LEAST_ROWS));
    this.ox = (w - this.ts * this.size) / 2;
    return ctx;
  }

  override y0(r: number): number { return this.height - this.band - (r - this.from + 1) * this.ts; }
  override cy(r: number): number { return this.y0(r) + this.ts / 2; }
  override get midY(): number { return this.height * 0.45; }
  override inBounds(c: number, _r: number): boolean { return c >= 0 && c < this.size; }
  override hit(px: number, py: number): At | null {
    const c = Math.floor((px - this.ox) / this.ts);
    const r = Math.floor((this.height - this.band - py) / this.ts + this.from);
    return this.inBounds(c, r) ? { c, r } : null;
  }
  get topRow(): number { return Math.ceil(this.from + (this.height - this.band) / this.ts); }
}

export interface ClimbViewOptions {
  species: SpeciesId;
  /** The regions' painted grounds, in the order they are climbed through. */
  grounds: readonly string[];
  /** Each thing as it is seen to happen, so a sound can land with it. */
  onBeat?: (e: ClimbEvent) => void;
}

/** Where the finger is, and what going there would leave. */
export interface Aim { path: readonly At[]; left: number }

interface Beat { at: number; run: () => void }
interface Float { at: At; text: string; colour: string; t: number }

export class ClimbView {
  private readonly layout = new ClimbLayout();
  private ctx: CanvasRenderingContext2D | null = null;
  private readonly fx = new FxLayer();
  private readonly spells: SpellLayer;
  private readonly impact: Impact;
  private readonly reduced: boolean;

  /** What the picture is showing, which trails the state while a turn is played back. */
  private rows = new Map<number, ClimbTile[]>();
  private troops = 0;
  private lava = { from: 0, to: 0, t: 0 };
  private walk: { from: At; to: At; t: number } = { from: { c: 3, r: 0 }, to: { c: 3, r: 0 }, t: 0 };
  private hurt = { from: 0, t: -1e9, up: false };
  private floats: Float[] = [];
  private beats: Beat[] = [];
  private busyUntil = 0;
  private sunk = 0;
  /** The lava while it is frozen: turns left, turns it began with, and when that last changed. */
  private ice = { left: 0, of: 0, t: -1e9 };
  /** The lava's own clock, in seconds, which stands still with it. */
  private flow = { at: 0, seen: 0 };
  /** The run as the picture has it, for telling a fight they would lose. */
  private judge: ClimbState;

  /** Where they may go now, and where the finger is. */
  reach: readonly At[] = [];
  aim: Aim | null = null;

  constructor(private canvas: HTMLCanvasElement, private state: ClimbState, private opts: ClimbViewOptions) {
    this.reduced = this.fx.reduced;
    this.spells = new SpellLayer(this.reduced);
    this.impact = new Impact(this.reduced);
    this.judge = state;
    this.sync();
    this.lava = { from: state.lava, to: state.lava, t: 0 };
    this.walk = { from: { c: state.c, r: state.r }, to: { c: state.c, r: state.r }, t: 0 };
  }

  /** `band` is the height at the foot of the screen that belongs to the controls. */
  resize(w: number, h: number, band: number): void {
    this.layout.band = band;
    this.ctx = this.layout.measure(this.canvas, w, h);
  }

  get busy(): boolean { return boardNow() < this.busyUntil; }

  hit(x: number, y: number): At | null { return this.layout.hit(x, y); }
  /** The highest row of which half or more is to be seen below `y`, where whatever is over the top of the board ends. */
  highest(y: number): number {
    const { layout } = this;
    return Math.floor((layout.height - layout.band - y) / layout.ts + layout.from - 0.5);
  }

  /** Play a turn back. Returns how long it takes, in milliseconds. */
  play(events: readonly ClimbEvent[]): number {
    const start = Math.max(boardNow(), this.busyUntil);
    let t = start;
    const pace = this.reduced ? 0.25 : 1;
    const on = (at: number, e: ClimbEvent | null, run: () => void): void => {
      this.beats.push({ at, run: () => { run(); if (e) this.opts.onBeat?.(e); } });
    };
    for (const e of events) {
      if (e.type === "step" || e.type === "fight") {
        on(t, null, () => { this.walk = { from: this.walk.to, to: e.at, t: boardNow() }; });
        t += STEP_MS * pace;
        on(t, e, () => {
          if (e.type === "fight") {
            this.fx.blink(e.at, null);
            this.fx.clash(e.at);
            this.impact.shake(e.kind === "queen" ? 0.2 : 0.07, e.kind === "queen" ? 620 : 260);
            if (e.kind === "queen") { this.fx.wave(e.at, "you", 5); this.impact.push(e.at, 1.12, 700); }
          } else this.fx.pop(e.at, "you");
          leaveTrail(this.rows, this.walk.from, e.at);
          this.count(e.troops);
        });
        if (e.type === "fight") t += FIGHT_MS * pace;
      } else if (e.type === "gain") {
        on(t, e, () => { this.count(e.troops); this.float(e.at, `+${brief(e.amount)}`, GOOD); });
        t += 90 * pace;
      } else if (e.type === "hatch") {
        on(t, e, () => this.count(e.troops));
      } else if (e.type === "lava") {
        on(t, e, () => { this.lava = { from: this.lavaNow(), to: this.lava.to + e.rows, t: boardNow() }; });
        t += LAVA_MS * pace;
      } else if (e.type === "over") {
        on(t, e, () => { this.sunk = boardNow(); this.impact.shake(0.16, 700); });
        t += SINK_MS;
      } else on(t, e, () => { if (e.type === "surprise" && e.kind === "cool") this.freeze(); });
    }
    on(t, null, () => this.sync());
    this.busyUntil = t;
    return t - start;
  }

  /** An ability, over the board it was used on, and then what it did. Returns when that has been seen. */
  cast(kind: AbilityKind, events: readonly ClimbEvent[]): number {
    const from = { c: this.state.c, r: this.state.r }, now = boardNow();
    const struck = events.filter((e) => e.type === "hurt" || e.type === "razed");
    const hits: Hit[] = struck.map((e, i) => ({
      at: e.at, from,
      // What comes down at random comes down in no order, all over the place.
      lands: this.reduced ? 0 : 260 + (e.type === "razed" ? (620 * i) / struck.length : Math.min(620, 70 * i + 60 * Math.abs(e.at.r - from.r))),
    }));
    // The ones that hurt nobody still land on somebody: on the ants themselves.
    if (!hits.length) hits.push({ at: from, from, lands: this.reduced ? 0 : 300 });
    this.spells.begin({ kind, owner: "you", from, hits, t: now });
    const { shake, ms } = SPELLS[kind];
    this.impact.shake(shake.reach, shake.ms, shake.after);
    // All of it once the ability has played, near enough together to be one thing.
    const over = this.reduced ? 0 : ms, after = (i: number): number => over + (this.reduced ? 0 : Math.min(SPREAD_MS, i * 22));
    for (const [i, e] of struck.entries()) {
      this.beats.push({ at: now + after(i), run: () => {
        const row = this.rows.get(e.at.r), t = row?.[e.at.c];
        if (e.type === "razed") { if (row) row[e.at.c] = { kind: "open", troops: 0, gain: 0 }; } else if (t) t.troops = e.left;
        if (e.lost) this.float(e.at, `-${brief(e.lost)}`, BAD);
      } });
    }
    for (const e of events) {
      if (e.type !== "gain" && e.type !== "surprise") continue;
      // What a tile gave, where it was and as it goes. Anything else comes to the ants, once it is over.
      const of = struck.findIndex((x) => x.type === "razed" && x.at.c === e.at.c && x.at.r === e.at.r);
      this.beats.push({ at: now + after(of < 0 ? struck.length : of), run: () => {
        if (e.type === "gain") { this.count(e.troops); this.float(e.at, `+${brief(e.amount)}`, GOOD); } else if (e.kind === "cool") this.freeze();
        if (of >= 0) this.opts.onBeat?.(e);
      } });
    }
    this.busyUntil = now + (this.reduced ? 0 : after(struck.length) + 60);
    this.beats.push({ at: this.busyUntil, run: () => this.sync() });
    return this.busyUntil - now;
  }

  frame(): void {
    const now = boardNow();
    // Whatever has come due, in order, and nothing twice.
    const due = this.beats.filter((b) => b.at <= now);
    this.beats = this.beats.filter((b) => b.at > now);
    for (const b of due) b.run();
    const { ctx, layout } = this;
    if (!ctx || layout.ts <= 0) return;
    this.judge = { ...this.state, troops: this.troops };

    layout.from = this.lavaNow() - LAVA_SHOWN + 1;
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    ctx.fillStyle = "#120d0c";
    ctx.fillRect(0, 0, layout.width, layout.height);
    ctx.save();
    const moved = this.impact.frame(layout);
    if (moved) { ctx.translate(moved.x, moved.y); ctx.scale(moved.zoom, moved.zoom); }
    const lo = Math.floor(layout.from) - 1, hi = layout.topRow;
    for (let r = lo; r <= hi; r++) this.ground(ctx, r);
    for (let r = lo; r <= hi; r++) this.trail(ctx, r);
    // Every edge first and then every face, or a tile would be drawn over by its neighbour's side.
    const drop = Math.max(3, layout.ts * 0.13);
    for (let r = hi; r >= lo; r--) this.colony(ctx, r, drop, 0.42);
    for (let r = hi; r >= lo; r--) this.colony(ctx, r, 0, 0);
    for (let r = lo; r <= hi; r++) this.standing(ctx, r);
    this.targets(ctx, now);
    this.fx.draw(ctx, layout);
    // They stand in front of the lava until it has them.
    if (this.sunk) this.ants(ctx, now);
    this.molten(ctx, now);
    if (!this.sunk) this.ants(ctx, now);
    this.spells.draw(ctx, layout);
    this.drawFloats(ctx, now);
    ctx.restore();
  }

  /* ------------------------------------------------------------------- STATE */

  private sync(): void {
    this.rows = new Map([...this.state.rows].map(([r, row]) => [r, row.map((t) => ({ ...t, sides: { ...t.sides } }))]));
    this.troops = this.state.troops;
    this.freeze();
  }

  /** Frozen for as long as the run says, counted from the turn it froze. */
  private freeze(): void {
    const left = this.state.cool, { ice } = this;
    if (left === ice.left) return;
    this.ice = { left, of: left > ice.left ? left : ice.of, t: boardNow() };
  }

  /** How broken the ice is, from 0 as it freezes to 1 on its last turn. */
  get cracked(): number {
    const { left, of } = this.ice;
    return left > 0 && of > 1 ? (of - left) / (of - 1) : 0;
  }

  private count(to: number): void {
    if (to === this.troops) return;
    this.hurt = { from: this.troops, t: boardNow(), up: to > this.troops };
    this.troops = to;
  }

  private float(at: At, text: string, colour: string): void {
    this.floats.push({ at, text, colour, t: boardNow() });
  }

  private lavaNow(): number {
    const p = Math.min(1, (boardNow() - this.lava.t) / (this.reduced ? 1 : LAVA_MS));
    return this.lava.from + (this.lava.to - this.lava.from) * (1 - (1 - p) ** 2);
  }

  /* ----------------------------------------------------------------- DRAWING */

  private land(r: number): number { return Math.floor(Math.max(0, r) / LAND_ROWS); }

  /** One painted slab, from whichever region this row is in. */
  private slab(ctx: CanvasRenderingContext2D, r: number, c: number, cell: readonly [number, number]): boolean {
    const { grounds } = this.opts;
    const src = grounds[this.land(r) % Math.max(1, grounds.length)];
    const art = src ? groundArt(src) : null;
    if (!art?.naturalWidth) return false;
    const w = art.naturalWidth, h = art.naturalHeight, cw = ART_GRID.w * w / 9, ch = ART_GRID.h * h / 9;
    const { ts } = this.layout;
    ctx.drawImage(art, ART_GRID.x * w + cell[0] * cw, ART_GRID.y * h + cell[1] * ch, cw, ch,
      this.layout.x0(c), this.layout.y0(r), ts + 0.6, ts + 0.6);
    return true;
  }

  private ground(ctx: CanvasRenderingContext2D, r: number): void {
    const { layout } = this, { ts } = layout, row = this.rows.get(r);
    const roll = seeded(r * 131 + 7);
    for (let c = 0; c < INFINITE.width; c++) {
      const kind = row?.[c]?.kind, plain = PLAIN[Math.floor(roll() * PLAIN.length)] ?? PLAIN[0];
      const pit = PITS[Math.floor(roll() * PITS.length)] ?? PITS[0];
      const cell = kind === "rock" ? pit : kind === "queen" ? QUEEN : kind === "food" ? SEAM : plain;
      if (cell && this.slab(ctx, r, c, cell)) continue;
      // The picture is a file and lands a beat late; until it does the ground is drawn.
      ctx.fillStyle = kind === "rock" ? "#2a211a" : (c + r) % 2 ? "#5c4a33" : "#51402c";
      ctx.fillRect(layout.x0(c), layout.y0(r), ts + 0.6, ts + 0.6);
    }
  }

  /** Where they have been: the same trail a colony leaves on the 9x9, and the ground as it was. */
  private trail(ctx: CanvasRenderingContext2D, r: number): void {
    const { layout } = this, { ts } = layout, thick = ts * 0.2, half = thick / 2;
    ctx.fillStyle = ownerCol("you");
    for (const [c, t] of (this.rows.get(r) ?? []).entries()) {
      if (t.kind !== "mine") continue;
      const x = layout.cx(c), y = layout.cy(r), { up, down, left, right } = t.sides ?? {};
      ctx.fillRect(x - half, y - half, thick, thick);
      if (up) ctx.fillRect(x - half, y - ts / 2, thick, ts / 2);
      if (down) ctx.fillRect(x - half, y, thick, ts / 2 + 0.6);
      if (left) ctx.fillRect(x - ts / 2, y - half, ts / 2, thick);
      if (right) ctx.fillRect(x, y - half, ts / 2 + 0.6, thick);
    }
  }

  /** Whose colony a tile belongs to, or null when it is nobody's. */
  private holder(c: number, r: number): SpeciesId | null {
    const kind = this.rows.get(r)?.[c]?.kind;
    if (kind !== "ants" && kind !== "nest") return null;
    return LOCALS[this.land(r) % LOCALS.length]?.find((id) => id !== this.opts.species) ?? "carpenter";
  }

  /** An enemy colony's ground, as the 9x9 draws it: one piece, rounded only where it ends. */
  private colony(ctx: CanvasRenderingContext2D, r: number, drop: number, dark: number): void {
    const { layout } = this, { ts } = layout, k = Math.max(3, ts * 0.2), y = layout.y0(r) + drop;
    for (let c = 0; c < INFINITE.width; c++) {
      const own = this.holder(c, r), x = layout.x0(c);
      const same = (dc: number, dr: number): SpeciesId | null => this.holder(c + dc, r + dr);
      if (own) {
        const [up, down, left, right] = [same(0, 1), same(0, -1), same(-1, 0), same(1, 0)].map((o) => o === own);
        ctx.fillStyle = shade(SPECIES_COL[own][0], dark);
        rrectC(ctx, x, y, ts, ts, up || left ? 0 : k, up || right ? 0 : k, down || right ? 0 : k, down || left ? 0 : k);
        ctx.fill();
        continue;
      }
      // The inside of a bend is rounded too, by filling the corner of the empty tile in it.
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        const side = same(-sx, 0);
        if (!side || side !== same(0, sy) || side !== same(-sx, sy)) continue;
        ctx.fillStyle = shade(SPECIES_COL[side][0], dark);
        filletPath(ctx, sx > 0 ? x : x + ts, sy > 0 ? y : y + ts, sx, sy, k);
        ctx.fill();
      }
    }
  }

  /** Where they may go, in the board's own mark for it. */
  private targets(ctx: CanvasRenderingContext2D, now: number): void {
    const { layout } = this, { ts } = layout;
    if (this.busy) return;
    ctx.save();
    ctx.globalAlpha = this.reduced ? 0.8 : 0.6 + 0.2 * Math.sin(now / 250);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
    ctx.setLineDash([ts * 0.12, ts * 0.10]);
    for (const at of this.reach) {
      ctx.beginPath(); ctx.arc(layout.cx(at.c), layout.cy(at.r), ts * 0.34, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  private standing(ctx: CanvasRenderingContext2D, r: number): void {
    for (const [c, t] of (this.rows.get(r) ?? []).entries()) this.tile(ctx, { c, r }, t);
  }

  private tile(ctx: CanvasRenderingContext2D, at: At, t: ClimbTile): void {
    const { layout } = this, { ts } = layout, x = layout.cx(at.c), y = layout.cy(at.r);
    const own = this.holder(at.c, at.r), h = ts * 0.9;
    // Red says it before anybody has to count: going there now would be the end of them.
    const ink = canBeat(this.judge, t) ? "#fff" : "#ff8579";
    const gain = `+${brief(Math.round(t.gain * this.state.ants.forage))}`;
    const plate = (fill: string, edge: string): void => {
      rrect(ctx, x - ts * 0.44, y - ts * 0.44, ts * 0.88, ts * 0.88, ts * 0.18);
      ctx.fillStyle = fill; ctx.fill();
      ctx.lineWidth = Math.max(2, ts * 0.06); ctx.strokeStyle = edge; ctx.stroke();
    };
    if (own) {
      const nest = t.kind === "nest", glow = SPECIES_COL[own][1];
      if (nest) nestArt(ctx, x, y - h * 0.14, h * 0.44, basicLook(own).hill, glow);
      countBadge({ ctx, layout }, { text: brief(t.troops), cx: x, cy: nest ? y + h * 0.14 + ts * 0.21 : y, stroke: glow, ink });
      if (nest) this.label(ctx, gain, x, y - ts * 0.36, ts * 0.25, GAIN);
    } else if (t.kind === "guard") {
      countBadge({ ctx, layout }, { text: brief(t.troops), shield: true, cx: x, cy: y, stroke: "rgba(190,205,225,0.7)", ink, scale: 0.9 });
    } else if (t.kind === "queen") {
      drawHiveCount({ ctx, layout }, at, { queen: true, awake: true, text: brief(t.troops), ink });
      this.label(ctx, gain, x, y - ts * 0.38, ts * 0.25, GAIN);
    } else if (t.kind === "food") {
      this.label(ctx, gain, x, y + ts * 0.3, ts * 0.27, GAIN);
    } else if (t.kind === "double") {
      plate("#7a5200", GOLD);
      this.label(ctx, "x2", x, y + 1, ts * 0.44, GOLD);
    } else if (t.kind === "cool") {
      plate("#12465e", COLD);
      snowflake(ctx, x, y, ts * 0.27);
    } else if (t.kind === "storm") {
      plate("#4a1512", BAD);
      clockFace(ctx, x, y, ts * 0.23);
    } else if (t.kind === "quake") {
      plate("#4a1512", BAD);
      risers(ctx, x, y, ts * 0.22);
    }
  }

  private label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, ink: string): void {
    ctx.font = canvasFont(size);
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.28; ctx.strokeStyle = "rgba(12,16,12,.9)";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y);
  }

  /** The ants: their tile, and how many there are of them. */
  private ants(ctx: CanvasRenderingContext2D, now: number): void {
    const { layout, walk } = this, { ts } = layout;
    const p = Math.min(1, (now - walk.t) / (this.reduced ? 1 : STEP_MS)), k = p * p * (3 - 2 * p);
    const x = layout.cx(walk.from.c) + (layout.cx(walk.to.c) - layout.cx(walk.from.c)) * k;
    let y = layout.cy(walk.from.r) + (layout.cy(walk.to.r) - layout.cy(walk.from.r)) * k;
    if (this.sunk) y += ts * 1.6 * Math.min(1, (now - this.sunk) / SINK_MS) ** 2;
    const age = (now - this.hurt.t) / 620, red = this.hurt.up || age >= 1 ? 0 : 1 - age;
    const swell = this.hurt.up && age < 0.5 ? Math.sin(age * TAU) * 0.08 : 0;
    const half = ts * (0.5 + swell);
    ctx.save();
    if (this.state.shield > 0) {
      ctx.strokeStyle = GOLD; ctx.lineWidth = ts * 0.09;
      rrect(ctx, x - half - ts * 0.09, y - half - ts * 0.09, 2 * half + ts * 0.18, 2 * half + ts * 0.18, ts * 0.26);
      ctx.stroke();
    }
    // One of their tiles, with the ring the 9x9 puts round the one that is picked.
    const drop = Math.max(3, ts * 0.13), round = Math.max(3, ts * 0.2);
    rrect(ctx, x - half, y - half + drop, half * 2, half * 2, round);
    ctx.fillStyle = shade(ownerCol("you"), 0.42); ctx.fill();
    rrect(ctx, x - half, y - half, half * 2, half * 2, round);
    ctx.fillStyle = ownerCol("you"); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
    ctx.shadowColor = "#fff"; ctx.shadowBlur = 10;
    rrect(ctx, x - half + 2, y - half + 2, half * 2 - 4, half * 2 - 4, round); ctx.stroke();
    ctx.restore();
    const fall = Math.min(1, Math.max(0, age * 1.4));
    const shown = Math.round(this.hurt.from + (this.troops - this.hurt.from) * (this.hurt.t < 0 ? 1 : fall));
    countBadge({ ctx, layout }, {
      text: brief(shown), cx: x, cy: y, hurt: red, stroke: ownerCol("you", "glow"), ink: "#fff",
    });
    const { aim } = this;
    if (aim && !this.busy) this.aimed(ctx, aim, x, y);
  }

  /** Where the finger is: the way there, and what would be left on arriving. */
  private aimed(ctx: CanvasRenderingContext2D, aim: Aim, x: number, y: number): void {
    const { layout } = this, { ts } = layout, end = aim.path[aim.path.length - 1];
    if (!end) return;
    const colour = aim.left > 0 ? "#fff" : BAD, ex = layout.cx(end.c), ey = layout.cy(end.r);
    ctx.save();
    ctx.strokeStyle = colour; ctx.lineWidth = ts * 0.1; ctx.lineCap = "round"; ctx.setLineDash([ts * 0.02, ts * 0.2]);
    ctx.beginPath(); ctx.moveTo(x, y);
    for (const at of aim.path) ctx.lineTo(layout.cx(at.c), layout.cy(at.r));
    ctx.stroke();
    ctx.setLineDash([]);
    rrect(ctx, layout.x0(end.c), layout.y0(end.r), ts, ts, ts * 0.2);
    ctx.lineWidth = ts * 0.08; ctx.stroke();
    ctx.restore();
    // Above the finger, or it would be under it.
    this.label(ctx, aim.left > 0 ? `${brief(aim.left)} left` : "Too strong",
      Math.max(ts * 1.1, Math.min(layout.width - ts * 1.1, ex)), ey - ts * 0.95, ts * 0.42, colour);
  }

  /** The lava, from its edge down to the foot of the screen, controls and all. */
  private molten(ctx: CanvasRenderingContext2D, now: number): void {
    const { layout, flow, ice } = this, { ts, width: w, height: h } = layout, top = layout.y0(this.lavaNow());
    const cold = ice.left > 0;
    // Frozen is frozen: it stops where it was, and goes on from there when it melts.
    if (!cold && !this.reduced) flow.at += Math.min(0.1, Math.max(0, (now - flow.seen) / 1000));
    flow.seen = now;
    const time = flow.at;
    const edge = (lift: number, phase: number): void => {
      ctx.beginPath(); ctx.moveTo(-ts, h + ts);
      for (let x = -ts; x <= w + ts; x += ts / 4) ctx.lineTo(x, top + lift + this.wave(x, phase));
      ctx.lineTo(w + ts, h + ts); ctx.closePath();
    };
    const heat = ctx.createLinearGradient(0, top - ts * 1.5, 0, top);
    heat.addColorStop(0, cold ? "rgba(120,200,235,0)" : "rgba(255,110,20,0)");
    heat.addColorStop(1, cold ? "rgba(120,200,235,.4)" : "rgba(255,110,20,.55)");
    ctx.fillStyle = heat; ctx.fillRect(-ts, top - ts * 1.5, w + 2 * ts, ts * 1.6);
    const [rim, body, deep] = cold ? ["#ffffff", "#c4e8f6", "#5b9fc2"] : ["#ffe27a", "#ff7a1c", "#8f1d08"];
    edge(0, 0); ctx.fillStyle = rim ?? ""; ctx.fill();
    const down = ctx.createLinearGradient(0, top, 0, Math.max(top + ts, h));
    down.addColorStop(0, body ?? ""); down.addColorStop(1, deep ?? "");
    edge(ts * 0.11, 0.25); ctx.fillStyle = down; ctx.fill();
    if (cold) {
      // Inside the ice and nowhere else.
      ctx.save(); ctx.clip(); this.cracks(ctx, now, top); ctx.restore();
    }
    else {
      for (let i = 0; i < 12; i++) {
        const roll = seeded(i * 97 + 3), life = (time * (0.25 + roll() * 0.3) + roll()) % 1;
        const bx = roll() * w, by = top + ts * (0.35 + roll() * 2.2), size = ts * (0.07 + 0.12 * roll()) * Math.sin(life * Math.PI);
        ctx.fillStyle = hexA("#ffd257", 0.75);
        ctx.beginPath(); ctx.ellipse(bx, by, size * 1.5, size * 0.8, 0, 0, TAU); ctx.fill();
      }
    }
    // The moment it freezes, or gives way.
    const flash = 1 - (now - ice.t) / 420;
    if (!this.reduced && flash > 0 && (!cold || ice.left === ice.of)) {
      edge(0, 0); ctx.fillStyle = `rgba(255,255,255,${(flash * 0.8).toFixed(3)})`; ctx.fill();
    }
  }

  /** How far the lava's edge stands off its row at one place along it. */
  private wave(x: number, phase: number): number {
    const { ts } = this.layout, time = this.flow.at;
    return Math.sin(x / ts * 1.9 + time * 1.7 + phase) * ts * 0.09 + Math.sin(x / ts * 0.7 - time + phase) * ts * 0.08;
  }

  /** Light caught in the ice, and the cracks in it: hairlines, and more of them every turn. */
  private cracks(ctx: CanvasRenderingContext2D, now: number, top: number): void {
    const { layout } = this, { ts, width: w } = layout, { left, of, t } = this.ice, broken = this.cracked;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // Plates of ice, some catching the light and some not.
    for (let i = 0; i < 12; i++) {
      const roll = seeded(i * 61 + 5), x = (i + roll() - 0.5) * w / 11, y = top + ts * (0.1 + roll() * 1.5), size = ts * (0.35 + roll() * 0.5);
      ctx.fillStyle = i % 2 ? "rgba(255,255,255,.3)" : "rgba(40,110,150,.14)";
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + size * (0.7 + roll() * 0.5), y - size * roll() * 0.5);
      ctx.lineTo(x + size * (0.9 + roll() * 0.4), y + size * (0.4 + roll() * 0.4));
      ctx.lineTo(x + size * roll() * 0.4, y + size * (0.6 + roll() * 0.5));
      ctx.closePath(); ctx.fill();
    }
    const most = 14, before = of > 1 ? Math.max(0, of - left - 1) / (of - 1) : 0;
    const old = Math.round(most * before), count = Math.round(most * broken);
    const grown = this.reduced ? 1 : Math.min(1, (now - t) / 450);
    for (let i = 0; i < count; i++) {
      const roll = seeded(i * 41 + 11), long = i < old ? 1 : grown;
      // Spread over the whole width in an order that never looks like one. Each runs its own
      // way through the ice, nearly straight, and splits as it goes.
      const lines: [number, number, number, number, number][] = [];
      const run = (x: number, y: number, way: number, joints: number, thin: number): void => {
        for (let n = 0; n < joints; n++) {
          const step = ts * (0.16 + roll() * 0.34) * long, nx = x + Math.cos(way) * step, ny = y + Math.sin(way) * step;
          lines.push([x, y, nx, ny, thin * (1 - 0.6 * n / joints)]);
          x = nx; y = ny; way += (roll() - 0.5) * 0.8;
          if (thin > 0.6 && roll() < 0.45) run(x, y, way + (roll() < 0.5 ? -1 : 1) * (0.5 + roll() * 0.6), 2 + Math.floor(roll() * 2), thin * 0.6);
        }
      };
      run(((i * 5) % most + roll()) * w / most, top + ts * (0.1 + roll() * 1.1), (roll() - 0.5) * 2.4 + (roll() < 0.5 ? 0 : Math.PI), 4 + Math.floor(roll() * 3), 1);
      const draw = (ink: string, off: number): void => {
        ctx.strokeStyle = ink;
        for (const [ax, ay, bx, by, thin] of lines) {
          ctx.lineWidth = Math.max(0.6, ts * 0.022 * thin);
          ctx.beginPath(); ctx.moveTo(ax, ay + off); ctx.lineTo(bx, by + off); ctx.stroke();
        }
      };
      draw("rgba(70,130,165,.2)", Math.max(0.7, ts * 0.018));   // the edge that is in shadow
      draw("rgba(255,255,255,.6)", 0);
    }
  }

  private drawFloats(ctx: CanvasRenderingContext2D, now: number): void {
    const { layout } = this, { ts } = layout;
    this.floats = this.floats.filter((f) => now - f.t < 900);
    for (const [i, f] of this.floats.entries()) {
      const k = (now - f.t) / 900;
      ctx.globalAlpha = Math.min(1, (1 - k) * 2);
      this.label(ctx, f.text, layout.cx(f.at.c) + (i % 2 ? ts * 0.12 : 0), layout.cy(f.at.r) - ts * (0.45 + 0.8 * (1 - (1 - k) ** 2)), ts * 0.42, f.colour);
    }
    ctx.globalAlpha = 1;
  }

  /** How many are being shown on the ants now, for a test and for nothing else. */
  get showing(): { troops: number; at: string } {
    return { troops: this.troops, at: key(this.walk.to.c, this.walk.to.r) };
  }

  tileShown(at: At): ClimbTile | undefined { return climbTile({ ...this.state, rows: this.rows }, at); }
}

/** A count as it fits on a tile: to the last ant for as long as there is room for that. */
export const brief = (n: number): string => (n < 10_000 ? String(n) : compact(n));

/* ------------------------------------------------------------------- THE MARKS */

function snowflake(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.strokeStyle = "#e8faff"; ctx.lineWidth = Math.max(2, s * 0.17); ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6, cos = Math.cos(a), sin = Math.sin(a);
    ctx.moveTo(x, y); ctx.lineTo(x + cos * s, y + sin * s);
    for (const side of [-1, 1]) {
      ctx.moveTo(x + cos * s * 0.6, y + sin * s * 0.6);
      ctx.lineTo(x + cos * s * 0.6 + Math.cos(a + side * 0.9) * s * 0.35, y + sin * s * 0.6 + Math.sin(a + side * 0.9) * s * 0.35);
    }
  }
  ctx.stroke();
}

/** Less time to think. */
function clockFace(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); ctx.fill();
  ctx.fillStyle = BAD; ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, s * 0.82, -TAU / 4, TAU / 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#4a1512"; ctx.lineWidth = Math.max(2, s * 0.2); ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(x, y - s * 0.6); ctx.lineTo(x, y); ctx.lineTo(x + s * 0.4, y); ctx.stroke();
}

/** The lava coming two at a time. */
function risers(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.strokeStyle = BAD; ctx.lineWidth = Math.max(3, s * 0.36); ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const dy of [-0.55, 0.35]) {
    ctx.beginPath(); ctx.moveTo(x - s, y + s * (dy + 0.5)); ctx.lineTo(x, y + s * (dy - 0.4)); ctx.lineTo(x + s, y + s * (dy + 0.5)); ctx.stroke();
  }
}
