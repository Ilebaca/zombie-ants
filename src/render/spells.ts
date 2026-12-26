/**
 * WHAT AN ABILITY LOOKS LIKE: eight of them, each its own few moments of the whole screen.
 *
 * "Then we can animate all abilities in a cool way to give more impact and screen effects."
 *
 * A cast is planned once, from the events it left and the board it left them on, and drawn
 * from the clock alone. The engine has already finished by then, so a tile it changed is held
 * back until the thing that changes it lands (`holding`): fire is not burning before the flame
 * gets there. Nothing here is a rule, and none of it plays for somebody who asked for less
 * motion.
 */
import { key, neighbours, nestTile, tileAt } from "../engine";
import type { AbilityKind, Coord, EngineEvent, GameState, Player } from "../engine";
import { boardNow } from "./clock";
import type { Layout } from "./layout";
import { ownerCol } from "./palette";

/** Somewhere it lands, when, and where it came from if that is not the nest. */
interface Hit { at: Coord; from: Coord; lands: number }
interface Spell {
  kind: AbilityKind; owner: Player; from: Coord; hits: Hit[]; t: number;
  /** Tiles it changes without anything coming down on them. */
  also: Hit[];
}

/** How long each one is on the screen, and how hard the board feels it: when, how far, how long. */
export const SPELLS: Record<AbilityKind, { ms: number; shake: { after: number; reach: number; ms: number } }> = {
  fire: { ms: 1350, shake: { after: 120, reach: 0.1, ms: 700 } },
  venom: { ms: 1500, shake: { after: 350, reach: 0.06, ms: 750 } },
  swarm: { ms: 1150, shake: { after: 330, reach: 0.09, ms: 500 } },
  fortify: { ms: 1150, shake: { after: 270, reach: 0.15, ms: 520 } },
  leaf: { ms: 1350, shake: { after: 420, reach: 0.05, ms: 600 } },
  bud: { ms: 1200, shake: { after: 430, reach: 0.06, ms: 420 } },
  flee: { ms: 1250, shake: { after: 140, reach: 0.18, ms: 720 } },
  tunnel: { ms: 1350, shake: { after: 60, reach: 0.12, ms: 900 } },
};

const TAU = Math.PI * 2;
const unit = (n: number): number => Math.max(0, Math.min(1, n));
const easeOut = (n: number): number => 1 - (1 - unit(n)) ** 3;
/** Up quickly and away slowly, over the whole of something. */
const swell = (n: number): number => (n <= 0 || n >= 1 ? 0 : Math.sin(Math.PI * n ** 0.6));
/** The same scatter every time, so a frame never depends on the one before it. */
const chance = (i: number, salt: number): number => {
  const n = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
const apart = (a: Coord, b: Coord): number => Math.abs(a.c - b.c) + Math.abs(a.r - b.r);

/** When a cast reaches each tile it touches, in milliseconds from the cast. */
function plan(events: readonly EngineEvent[], state: GameState): Spell | null {
  const cast = events.find((e) => e.type === "abilityCast");
  if (cast?.type !== "abilityCast") return null;
  const { kind, owner } = cast;
  const nest = nestTile(state, owner), from = nest ? { c: nest.c, r: nest.r } : { c: 4, r: 4 };
  const hits: Hit[] = [];
  /** Further from home, later: it spreads. */
  const spreading = (at: Coord, first: number, step: number, most: number): number =>
    first + Math.min(most, apart(at, from) * step);

  for (const e of events) {
    if (kind === "fire" && e.type === "effectApplied") hits.push({ at: e.at, from, lands: spreading(e.at, 90, 42, 460) });
    if (kind === "venom" && e.type === "effectApplied") hits.push({ at: e.at, from, lands: 330 + chance(hits.length, 5) * 560 });
    if (kind === "leaf" && e.type === "effectApplied") hits.push({ at: e.at, from, lands: spreading(e.at, 330, 40, 420) });
    if (kind === "swarm" && e.type === "devoured") hits.push({ at: e.at, from: e.into, lands: 350 });
    if (kind === "fortify" && e.type === "fortified") hits.push({ at: e.at, from, lands: spreading(e.at, 240, 26, 260) });
    if (kind === "flee" && e.type === "fled") hits.push({ at: e.from, from, lands: 380 });
    if (kind === "tunnel" && e.type === "tunnelDug") hits.push({ at: e.at, from, lands: 640 });
    if (kind === "bud" && e.type === "budded") {
      const spot = tileAt(state, e.at.c, e.at.r);
      const parent = spot && neighbours(state, spot).filter((n) => n.owner === owner)
        .reduce<Coord & { soldiers: number }>((a, b) => (b.soldiers > a.soldiers ? b : a), { ...from, soldiers: -1 });
      hits.push({ at: e.at, from: parent ? { c: parent.c, r: parent.r } : from, lands: 460 + Math.min(4, hits.length) * 70 });
    }
  }
  // The whole colony is braced, not only the border the plates come down on.
  const also: Hit[] = kind !== "fortify" ? [] : state.grid.flat()
    .filter((t) => t.owner === owner && !hits.some((h) => h.at.c === t.c && h.at.r === t.r))
    .map((t) => ({ at: { c: t.c, r: t.r }, from, lands: spreading(t, 240, 26, 260) }));
  return { kind, owner, from, hits, also, t: boardNow() };
}

/** What every one of them is drawn with. */
interface Brush { ctx: CanvasRenderingContext2D; layout: Layout; ts: number; w: number; h: number; t: number; k: number }

export class SpellLayer {
  private spell: Spell | null = null;
  private landing = new Map<string, number>();
  private losses = new Map<string, number>();

  constructor(private reduced: boolean) {}

  clear(): void { this.spell = null; this.landing.clear(); this.losses.clear(); }

  /** Put a cast on the screen, if there is one in these events. */
  cast(events: readonly EngineEvent[], state: GameState): void {
    const next = this.reduced ? null : plan(events, state);
    if (!next) return;
    this.spell = next;
    this.landing = new Map([...next.hits, ...next.also].map((h) => [key(h.at.c, h.at.r), next.t + h.lands]));
    this.losses = new Map(events.flatMap((e) => (e.type === "effectDamage" ? [[key(e.at.c, e.at.r), e.lost]] : [])));
  }

  /** How long from now until the cast reaches this tile. */
  after(at: Coord): number {
    return Math.max(0, (this.landing.get(key(at.c, at.r)) ?? 0) - boardNow());
  }

  /** Whether what the cast does to this tile is still on its way. */
  holding(at: Coord): boolean {
    const lands = this.landing.get(key(at.c, at.r));
    return lands !== undefined && boardNow() < lands;
  }

  /** What it takes off this tile when it gets there, still to be counted until then. */
  owed(at: Coord): number { return this.holding(at) ? this.losses.get(key(at.c, at.r)) ?? 0 : 0; }

  draw(ctx: CanvasRenderingContext2D, layout: Layout): void {
    const s = this.spell;
    if (!s) return;
    const t = boardNow() - s.t, k = t / SPELLS[s.kind].ms;
    if (k >= 1) { this.clear(); return; }
    ctx.save();
    DRAWN[s.kind](s, { ctx, layout, ts: layout.ts, w: layout.width, h: layout.height, t, k });
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ SHARED STROKES */

/** The edges of the screen take a colour, and the middle keeps the board readable. */
function mood({ ctx, w, h }: Brush, rgb: string, strength: number, middle = 0.15): void {
  if (strength <= 0) return;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.hypot(w, h) / 2);
  g.addColorStop(0, `rgba(${rgb},${(strength * middle).toFixed(3)})`);
  g.addColorStop(1, `rgba(${rgb},${strength.toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  if (r <= 0) return;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, width: number, colour: string, alpha: number): void {
  if (alpha <= 0 || r <= 0) return;
  ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = Math.max(1, width);
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  ctx.globalAlpha = 1;
}

/** A soft light, for anything that glows. */
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, alpha: number): void {
  if (alpha <= 0 || r <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha.toFixed(3)})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  disc(ctx, x, y, r);
}

function flame(ctx: CanvasRenderingContext2D, x: number, y: number, wide: number, tall: number, colour: string): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x, y - tall);
  ctx.bezierCurveTo(x + wide * 0.35, y - tall * 0.55, x + wide, y - tall * 0.35, x + wide * 0.55, y);
  ctx.quadraticCurveTo(x, y + wide * 0.35, x - wide * 0.55, y);
  ctx.bezierCurveTo(x - wide, y - tall * 0.35, x - wide * 0.35, y - tall * 0.55, x, y - tall);
  ctx.fill();
}

function leafShape(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, turn: number, colour: string): void {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(turn);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(0, -size); ctx.quadraticCurveTo(size * 0.85, -size * 0.1, 0, size);
  ctx.quadraticCurveTo(-size * 0.85, -size * 0.1, 0, -size);
  ctx.fill();
  ctx.strokeStyle = "rgba(10,50,15,.55)"; ctx.lineWidth = Math.max(1, size * 0.12);
  ctx.beginPath(); ctx.moveTo(0, -size * 0.8); ctx.lineTo(0, size * 0.85); ctx.stroke();
  ctx.restore();
}

/** One jaw, its tip towards the middle of the screen: `open` swings it out from the hinge below. */
function mandible(ctx: CanvasRenderingContext2D, size: number, open: number): void {
  ctx.translate(size * 0.35, size * 0.62); ctx.rotate(open); ctx.translate(-size * 0.35, -size * 0.62);
  const face = ctx.createLinearGradient(-size * 0.2, 0, size * 0.6, 0);
  face.addColorStop(0, "#fff0a8"); face.addColorStop(0.35, "#ffbf2e"); face.addColorStop(1, "#a3470c");
  ctx.beginPath();
  ctx.moveTo(-size * 0.3, -size * 0.3);                                    // the tip
  ctx.bezierCurveTo(-size * 0.02, -size * 0.56, size * 0.36, -size * 0.5, size * 0.52, -size * 0.12);
  ctx.bezierCurveTo(size * 0.66, size * 0.22, size * 0.58, size * 0.5, size * 0.4, size * 0.72);
  ctx.quadraticCurveTo(size * 0.26, size * 0.76, size * 0.24, size * 0.6);
  ctx.bezierCurveTo(size * 0.36, size * 0.36, size * 0.38, size * 0.16, size * 0.31, size * 0.02);
  ctx.lineTo(size * 0.2, size * 0.08); ctx.lineTo(size * 0.25, -size * 0.07);   // two teeth on the inside
  ctx.lineTo(size * 0.1, -size * 0.05); ctx.lineTo(size * 0.14, -size * 0.18);
  ctx.quadraticCurveTo(-size * 0.04, -size * 0.3, -size * 0.3, -size * 0.3);
  ctx.closePath();
  ctx.fillStyle = face; ctx.fill();
  ctx.strokeStyle = "#3a1505"; ctx.lineWidth = Math.max(3, size * 0.022); ctx.lineJoin = "round"; ctx.stroke();
}

function plate(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, face: string, edge: string): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + r * 0.5, y - r * 0.72, x + r * 0.9, y - r * 0.7);
  ctx.quadraticCurveTo(x + r * 0.95, y + r * 0.45, x, y + r);
  ctx.quadraticCurveTo(x - r * 0.95, y + r * 0.45, x - r * 0.9, y - r * 0.7);
  ctx.quadraticCurveTo(x - r * 0.5, y - r * 0.72, x, y - r);
  ctx.closePath();
  ctx.fillStyle = face; ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = Math.max(2, r * 0.16); ctx.stroke();
}

/** Bits thrown out of a point and pulled back down. `age` is 0 to 1. */
function debris(
  b: Brush, x: number, y: number, age: number, count: number, salt: number, throwBy: number, colours: readonly string[],
): void {
  if (age <= 0 || age >= 1) return;
  const { ctx, ts } = b;
  for (let i = 0; i < count; i++) {
    const a = chance(i, salt) * TAU, far = ts * throwBy * (0.35 + 0.65 * chance(i, salt + 1));
    const up = ts * (0.5 + chance(i, salt + 2) * 1.1) * Math.sin(Math.PI * Math.min(1, age * 1.15));
    ctx.globalAlpha = 1 - age ** 3;
    ctx.fillStyle = colours[i % colours.length] ?? "#fff";
    disc(ctx, x + Math.cos(a) * far * easeOut(age), y + Math.sin(a) * far * 0.6 * easeOut(age) - up, ts * (0.05 + 0.07 * chance(i, salt + 3)) * (1 - age * 0.6));
  }
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------------------ THE EIGHT */

const DRAWN: Record<AbilityKind, (s: Spell, b: Brush) => void> = {
  /** The border goes up in flames, outwards from home, and embers climb the whole screen. */
  fire(s, b) {
    const { ctx, layout, ts, t, k, h } = b;
    mood(b, "255,84,16", 0.62 * swell(k));
    ctx.globalCompositeOperation = "lighter";
    for (const [n, hit] of s.hits.entries()) {
      const age = (t - hit.lands) / 680, x = layout.cx(hit.at.c), y = layout.cy(hit.at.r) + ts * 0.42;
      if (age <= 0 || age >= 1) continue;
      const tall = swell(age);
      glow(ctx, x, y - ts * 0.4, ts * 1.25, "255,120,30", 0.55 * tall);
      for (let i = 0; i < 4; i++) {
        const lick = 0.75 + 0.25 * Math.sin(t / 55 + i * 2.1 + n);
        const fx = x + ts * (i - 1.5) * 0.23, size = ts * (0.75 + 0.55 * chance(i + n * 7, 1)) * tall * lick;
        flame(ctx, fx, y, ts * 0.21, size * 1.35, "rgba(255,70,16,.6)");
        flame(ctx, fx, y, ts * 0.13, size * 0.9, "rgba(255,170,40,.75)");
        flame(ctx, fx, y, ts * 0.06, size * 0.5, "rgba(255,244,190,.9)");
      }
    }
    for (let i = 0; s.hits.length && i < 54; i++) {
      const hit = s.hits[i % s.hits.length] as Hit;
      const age = (t - hit.lands - chance(i, 2) * 260) / (520 + chance(i, 3) * 420);
      if (age <= 0 || age >= 1) continue;
      const x = layout.cx(hit.at.c) + (chance(i, 4) - 0.5) * ts + Math.sin(age * 7 + i) * ts * 0.35;
      const y = layout.cy(hit.at.r) - easeOut(age) * h * (0.14 + 0.3 * chance(i, 6));
      ctx.fillStyle = `rgba(255,${150 + Math.round(90 * chance(i, 7))},60,${(1 - age).toFixed(3)})`;
      disc(ctx, x, y, ts * (0.03 + 0.05 * chance(i, 8)) * (1 - age * 0.5));
    }
  },

  /** The sky goes dark, it rains, and the drops that count come down hard and splash. */
  venom(s, b) {
    const { ctx, layout, ts, t, k, w, h } = b;
    const dark = Math.min(1, k / 0.18, (1 - k) / 0.3);
    mood(b, "12,40,6", 0.82 * dark, 0.45);
    ctx.lineCap = "round";
    for (let i = 0; i < 80; i++) {
      const fall = (t / (330 + 170 * chance(i, 1)) + chance(i, 2)) % 1;
      const x = chance(i, 3) * w * 1.3 - fall * h * 0.16, y = fall * (h + ts * 2) - ts;
      const long = ts * (0.5 + 0.7 * chance(i, 4));
      ctx.strokeStyle = `rgba(196,255,90,${(0.42 * dark * (0.4 + 0.6 * chance(i, 5))).toFixed(3)})`;
      ctx.lineWidth = 1 + chance(i, 6) * 1.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + long * 0.16, y - long); ctx.stroke();
    }
    for (const [n, hit] of s.hits.entries()) {
      const x = layout.cx(hit.at.c), y = layout.cy(hit.at.r), falling = (t - hit.lands + 250) / 250;
      if (falling > 0 && falling < 1) {
        const at = falling ** 1.7, dx = x + (1 - at) * h * 0.1, dy = y - (1 - at) * h * 0.62;
        const tail = ctx.createLinearGradient(dx, dy, dx + ts * 0.4, dy - ts * 2.4);
        tail.addColorStop(0, "rgba(220,255,110,.95)"); tail.addColorStop(1, "rgba(120,220,20,0)");
        ctx.strokeStyle = tail; ctx.lineWidth = ts * 0.2;
        ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(dx + ts * 0.4, dy - ts * 2.4); ctx.stroke();
        ctx.fillStyle = "#f6ffd6"; disc(ctx, dx, dy, ts * 0.13);
      }
      const splash = (t - hit.lands) / 520;
      if (splash <= 0 || splash >= 1) continue;
      glow(ctx, x, y, ts * 1.1, "160,240,30", 0.75 * (1 - splash));
      ring(ctx, x, y, ts * (0.2 + 0.75 * easeOut(splash)), ts * 0.12 * (1 - splash), "#d4ff6a", 1 - splash);
      debris(b, x, y, splash, 9, n * 5 + 20, 0.95, ["#b8f02a", "#eaffb0", "#6fae12"]);
    }
  },

  /** The column pours out over the border, bites, and carries what it took home. */
  swarm(s, b) {
    const { ctx, layout, ts, t, k, w } = b;
    mood(b, "56,10,4", 0.72 * swell(k), 0.2);
    const bright = ownerCol(s.owner, "glow");
    for (const [n, hit] of s.hits.entries()) {
      const ax = layout.cx(hit.from.c), ay = layout.cy(hit.from.r), bx = layout.cx(hit.at.c), by = layout.cy(hit.at.r);
      const turn = Math.atan2(by - ay, bx - ax);
      for (let i = 0; i < 11; i++) {
        const go = (t - i * 22) / (hit.lands - 20), back = (t - hit.lands - 90 - i * 26) / 400;
        if (go <= 0 || back >= 1) continue;
        const home = back > 0, along = home ? 1 - easeOut(back) : easeOut(go);
        const side = (chance(i + n * 11, 1) - 0.5) * ts * 0.72 + Math.sin(t / 60 + i * 1.7) * ts * 0.05;
        const x = ax + (bx - ax) * along - Math.sin(turn) * side, y = ay + (by - ay) * along + Math.cos(turn) * side;
        ctx.save();
        ctx.translate(x, y); ctx.rotate(turn + (home ? Math.PI : 0)); ctx.scale(1.45, 1.45);
        ctx.globalAlpha = Math.min(1, go * 4, home ? (1 - back) * 3 : 1);
        ctx.strokeStyle = "#1c0b06"; ctx.lineWidth = Math.max(1, ts * 0.022);
        for (let leg = -1; leg <= 1; leg++) {
          const kick = Math.sin(t / 28 + i + leg * 2) * ts * 0.03;
          ctx.beginPath(); ctx.moveTo(leg * ts * 0.04 + kick, -ts * 0.09); ctx.lineTo(leg * ts * 0.04 - kick, ts * 0.09); ctx.stroke();
        }
        ctx.fillStyle = "#2a100a";
        disc(ctx, -ts * 0.075, 0, ts * 0.052); disc(ctx, 0, 0, ts * 0.034); disc(ctx, ts * 0.062, 0, ts * 0.042);
        if (home) { ctx.fillStyle = bright; disc(ctx, ts * 0.12, 0, ts * 0.05); }
        ctx.restore();
      }
      const bite = (t - hit.lands + 130) / 330;
      if (bite <= 0 || bite >= 1) continue;
      const open = bite < 0.4 ? 1 - bite / 0.4 : 0, fade = 1 - Math.max(0, bite - 0.5) / 0.5;
      ctx.globalAlpha = fade; ctx.strokeStyle = "#fff4e6"; ctx.lineWidth = ts * 0.11; ctx.lineCap = "round";
      for (const jaw of [-1, 1]) {
        ctx.save(); ctx.translate(bx, by); ctx.rotate(turn + jaw * (0.25 + open * 0.75));
        ctx.beginPath(); ctx.arc(0, 0, ts * 0.4, jaw > 0 ? 0.1 : -1.5, jaw > 0 ? 1.5 : -0.1); ctx.stroke(); ctx.restore();
      }
      ctx.globalAlpha = 1;
      debris(b, bx, by, (t - hit.lands) / 420, 6, n * 3 + 40, 0.7, ["#e0503a", "#7a1d10"]);
    }
    // And the jaws of it, as wide as the screen: open, shut on the bite, and gone.
    const shut = unit((t - 60) / 290) ** 2.6, gone = unit((t - 430) / 330);
    if (gone < 1) for (const side of [-1, 1]) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, t / 120) * (1 - gone);
      ctx.translate(w / 2 + side * (w * (0.62 - 0.44 * shut) + gone * ts * 2), layout.cy(4));
      ctx.scale(side, 1);
      mandible(ctx, w * 0.62, 0.5 * (1 - shut));
      ctx.restore();
    }
    const snap = (t - 345) / 260;
    if (snap > 0 && snap < 1) glow(ctx, w / 2, layout.cy(4), w * 0.6, "255,226,150", 0.5 * (1 - snap) ** 2);
  },

  /** Plates come down on the border, one after another, and the ground takes the weight. */
  fortify(s, b) {
    const { ctx, layout, ts, t, k, w, h } = b;
    mood(b, "255,196,90", 0.34 * swell(k), 0);
    for (const [n, hit] of s.hits.entries()) {
      const x = layout.cx(hit.at.c), y = layout.cy(hit.at.r), drop = (t - hit.lands + 200) / 200, after = (t - hit.lands) / 620;
      if (drop <= 0 || after >= 1) continue;
      const at = Math.min(1, drop) ** 2.4;
      if (after > 0) {
        glow(ctx, x, y, ts * 0.95, "255,240,200", 0.85 * (1 - after) ** 3);
        ring(ctx, x, y + ts * 0.1, ts * (0.4 + 0.65 * easeOut(after)), ts * 0.13 * (1 - after), "#ffe2a3", 0.9 * (1 - after));
        debris(b, x, y + ts * 0.3, after, 7, n * 4 + 60, 0.85, ["#c9a26a", "#8d6a3e", "#ffe2a3"]);
      }
      ctx.globalAlpha = Math.min(1, drop * 2) * (after > 0.45 ? 1 - (after - 0.45) / 0.55 : 1);
      const size = ts * (0.42 + 1.05 * (1 - at)), sy = y - (1 - at) * ts * 1.6;
      plate(ctx, x, sy, size, "#6e4a22", ownerCol(s.owner, "glow"));
      plate(ctx, x, sy, size * 0.62, "#b98545", "#ffe2a3");
      ctx.globalAlpha = 1;
    }
    // One gleam goes over all of it.
    const gleam = unit((t - 480) / 460);
    if (gleam > 0 && gleam < 1) {
      ctx.globalCompositeOperation = "lighter";
      const x = gleam * (w + h) - h * 0.5, g = ctx.createLinearGradient(x, 0, x + ts * 3, ts * 3);
      g.addColorStop(0, "rgba(255,240,200,0)"); g.addColorStop(0.5, `rgba(255,240,200,${(0.3 * swell(gleam)).toFixed(3)})`); g.addColorStop(1, "rgba(255,240,200,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
  },

  /** A wind full of leaves crosses the screen, and the ones that matter settle on the border. */
  leaf(s, b) {
    const { ctx, layout, ts, t, k, w, h } = b;
    const way = s.owner === "you" ? 1 : -1, greens = ["#5fcf4a", "#3fa33a", "#8ee06a", "#2f7d33"];
    mood(b, "46,150,50", 0.5 * swell(k));
    for (let i = 0; i < 46; i++) {
      const age = (t - chance(i, 1) * 420) / (720 + 260 * chance(i, 2));
      if (age <= 0 || age >= 1) continue;
      const across = age * (w + ts * 4) - ts * 2, x = way > 0 ? across : w - across;
      const y = chance(i, 3) * h + Math.sin(age * 6 + i) * ts * 0.7 - way * (age - 0.5) * h * 0.18;
      ctx.globalAlpha = 0.85 * swell(age);
      leafShape(ctx, x, y, ts * (0.24 + 0.3 * chance(i, 4)), age * 9 * way + i, greens[i % 4] as string);
    }
    ctx.globalAlpha = 1;
    for (const [n, hit] of s.hits.entries()) {
      const x = layout.cx(hit.at.c), y = layout.cy(hit.at.r), sx = layout.cx(s.from.c), sy = layout.cy(s.from.r);
      for (let i = 0; i < 2; i++) {
        const fly = (t - hit.lands + 330 - i * 50) / 330;
        if (fly <= 0 || fly >= 1) continue;
        const at = easeOut(fly), lift = Math.sin(Math.PI * at) * ts * (1 + chance(n + i, 6));
        leafShape(ctx, sx + (x - sx) * at, sy + (y - sy) * at - lift, ts * 0.3, fly * 10 + n, greens[(n + i) % 4] as string);
      }
      const grown = (t - hit.lands) / 460;
      if (grown <= 0 || grown >= 1) continue;
      glow(ctx, x, y, ts, "120,230,90", 0.6 * (1 - grown));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + n, out = ts * 0.62 * easeOut(grown);
        ctx.globalAlpha = 1 - grown;
        leafShape(ctx, x + Math.cos(a) * out, y + Math.sin(a) * out, ts * 0.17, a + Math.PI / 2 + grown * 2, greens[i % 4] as string);
      }
      ctx.globalAlpha = 1;
    }
  },

  /** The parent swells, throws a pod over, and it opens into a colony and a cloud of spores. */
  bud(s, b) {
    const { ctx, layout, ts, t, k, h } = b;
    const bright = ownerCol(s.owner, "glow");
    mood(b, "255,205,90", 0.36 * swell(k), 0.05);
    for (const [n, hit] of s.hits.entries()) {
      const ax = layout.cx(hit.from.c), ay = layout.cy(hit.from.r), bx = layout.cx(hit.at.c), by = layout.cy(hit.at.r);
      const fill = t / (hit.lands - 260), fly = (t - hit.lands + 260) / 260, open = (t - hit.lands) / 620;
      if (fill < 1) {
        glow(ctx, ax, ay, ts * (0.5 + 0.5 * fill), "255,226,140", 0.8 * fill);
        ring(ctx, ax, ay, ts * (1 - 0.6 * fill), ts * 0.09, bright, fill);
      } else if (fly < 1) {
        const x = ax + (bx - ax) * fly, y = ay + (by - ay) * fly - Math.sin(Math.PI * fly) * ts * 0.95;
        ctx.fillStyle = bright; disc(ctx, x, y, ts * (0.2 + 0.06 * Math.sin(t / 30)));
        ctx.fillStyle = "#fff6d8"; disc(ctx, x - ts * 0.05, y - ts * 0.06, ts * 0.08);
      } else if (open < 1) {
        glow(ctx, bx, by, ts * 1.2, "255,232,160", 0.9 * (1 - open) ** 2);
        ring(ctx, bx, by, ts * (0.25 + 0.95 * easeOut(open)), ts * 0.15 * (1 - open), bright, 1 - open);
        debris(b, bx, by, open, 9, n * 6 + 80, 0.95, ["#fff1b8", "#ffd25e", bright]);
      }
    }
    for (let i = 0; s.hits.length && i < 40; i++) {
      const hit = s.hits[i % s.hits.length] as Hit, age = (t - hit.lands - chance(i, 1) * 120) / (420 + chance(i, 2) * 260);
      if (age <= 0 || age >= 1) continue;
      ctx.fillStyle = `rgba(255,236,170,${(0.9 * (1 - age)).toFixed(3)})`;
      disc(ctx, layout.cx(hit.at.c) + (chance(i, 3) - 0.5) * ts * 3 * easeOut(age) + Math.sin(age * 8 + i) * ts * 0.2,
        layout.cy(hit.at.r) - easeOut(age) * h * 0.16 * (0.3 + chance(i, 4)), ts * (0.03 + 0.04 * chance(i, 5)));
    }
  },

  /** The light goes, something looks back out of the dark, and the fear rolls over the board. */
  flee(s, b) {
    const { ctx, layout, ts, t, w, h } = b;
    const beat = Math.max(swell(unit(t / 420)), 0.75 * swell(unit((t - 380) / 700)));
    mood(b, "24,0,14", 0.92 * beat, 0.55);
    const look = swell(unit((t - 40) / 820));
    if (look > 0) {
      const cy = layout.cy(4) - ts * 0.4, open = Math.min(1, look * 1.6);
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      for (const side of [-1, 1]) {
        const x = w / 2 + side * ts * 2.05;
        glow(ctx, x, cy, ts * 1.9, "255,30,50", 0.6 * look);
        ctx.save(); ctx.translate(x, cy); ctx.rotate(side * -0.24); ctx.scale(1.35, 1.35 * open);
        ctx.fillStyle = `rgba(255,60,60,${(0.9 * look).toFixed(3)})`;
        ctx.beginPath(); ctx.moveTo(-ts * 1.05, 0); ctx.quadraticCurveTo(0, -ts * 0.72, ts * 1.05, 0); ctx.quadraticCurveTo(0, ts * 0.5, -ts * 1.05, 0); ctx.fill();
        ctx.fillStyle = `rgba(255,220,150,${look.toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(0, -ts * 0.05, ts * 0.1, ts * 0.3, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    const x = layout.cx(s.from.c), y = layout.cy(s.from.r);
    for (let i = 0; i < 3; i++) {
      const roll = (t - 60 - i * 130) / 760;
      if (roll > 0 && roll < 1) ring(ctx, x, y, easeOut(roll) * Math.hypot(w, h) * 0.85, ts * 0.42 * (1 - roll), i % 2 ? "#ff2d4a" : "#7a0f3a", 0.85 * (1 - roll));
    }
    for (const [n, hit] of s.hits.entries()) {
      const age = (t - 130) / 420;
      if (age <= 0 || age >= 1) continue;
      const jump = Math.sin(t / 18 + n) * ts * 0.05, fx = layout.cx(hit.at.c) + jump, fy = layout.cy(hit.at.r) - ts * (0.25 + 0.3 * easeOut(age * 2));
      ctx.globalAlpha = Math.min(1, (1 - age) * 3);
      ctx.fillStyle = "#fff"; ctx.strokeStyle = "#2a0010"; ctx.lineWidth = ts * 0.07; ctx.lineJoin = "round";
      ctx.beginPath(); ctx.moveTo(fx - ts * 0.09, fy - ts * 0.34); ctx.lineTo(fx + ts * 0.09, fy - ts * 0.34); ctx.lineTo(fx + ts * 0.045, fy); ctx.lineTo(fx - ts * 0.045, fy); ctx.closePath(); ctx.stroke(); ctx.fill();
      ctx.beginPath(); ctx.arc(fx, fy + ts * 0.12, ts * 0.065, 0, TAU); ctx.stroke(); ctx.fill();
      ctx.globalAlpha = 1;
    }
  },

  /** Something goes by under the board, humping the ground up, and breaks out at the far end. */
  tunnel(s, b) {
    const { ctx, layout, ts, t, k } = b;
    const hit = s.hits[0];
    if (!hit) return;
    mood(b, "60,34,12", 0.5 * swell(k));
    const ax = layout.cx(s.from.c), ay = layout.cy(s.from.r), bx = layout.cx(hit.at.c), by = layout.cy(hit.at.r);
    const long = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / (long || 1), ny = (bx - ax) / (long || 1);
    const head = unit(t / hit.lands), steps = Math.max(4, Math.round(long / (ts * 0.22)));
    const sink = 1 - unit((t - hit.lands - 120) / 480);
    for (let i = 0; i <= steps; i++) {
      const at = i / steps;
      if (at > head) break;
      const wave = Math.sin(at * 9) * ts * 0.22, x = ax + (bx - ax) * at + nx * wave, y = ay + (by - ay) * at + ny * wave;
      const fresh = unit(1 - (head - at) * 5), hump = ts * (0.15 + 0.17 * fresh) * sink;
      ctx.fillStyle = "#4a2f16"; disc(ctx, x, y + ts * 0.05, hump * 1.15);
      ctx.fillStyle = "#8a5f33"; disc(ctx, x, y, hump);
      ctx.fillStyle = "#b98a54"; disc(ctx, x - hump * 0.25, y - hump * 0.3, hump * 0.45);
      if (fresh > 0.2) debris(b, x, y, 1 - fresh, 3, i * 3 + 100, 0.55, ["#8a5f33", "#5c3c1c"]);
    }
    const out = (t - hit.lands) / 660;
    if (out > 0 && out < 1) {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU, far = ts * (0.3 + 0.95 * easeOut(out));
        ctx.fillStyle = `rgba(196,158,110,${(0.42 * (1 - out)).toFixed(3)})`;
        disc(ctx, bx + Math.cos(a) * far, by + Math.sin(a) * far * 0.7, ts * (0.3 + 0.35 * out));
      }
      ring(ctx, bx, by, ts * (0.3 + 1.5 * easeOut(out)), ts * 0.16 * (1 - out), ownerCol(s.owner, "glow"), 1 - out);
      debris(b, bx, by, out, 22, 200, 1.9, ["#8a5f33", "#5c3c1c", "#b98a54", "#3a2410"]);
    }
  },
};
