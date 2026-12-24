/**
 * THE WAY INTO A NEW AREA: down the last mound, through the ground, and out the other side.
 *
 * The camera dives into the light in the mouth of the fifth mound, where the crossed swords
 * were standing. The light fills the screen, and it is a tunnel on the other side of it, cut through the old area's earth and then the new
 * one's, to the light at the end of it. The tunnel is gone into that light before it clears,
 * so nothing is ever drawn over the new area but its name.
 *
 * All of it is drawn here, in the paintings' own manner: flat colour, a lit edge and a
 * heavy dark outline. `draw` is a pure function of the clock, so any frame can be asked for
 * by itself and a dropped one costs nothing.
 */
import { seeded } from "../engine";
import type { AreaLook } from "./area-looks";

export interface AreaScene {
  from: HTMLImageElement;
  to: HTMLImageElement;
  old: AreaLook;
  next: AreaLook;
  name: string;
  chapters: string;
  /** The box the paintings are laid out in, and where Home puts them inside it. */
  width: number;
  height: number;
  /** Width a painting is drawn at, and how far its foot hangs below the box. */
  art: number;
  drop: number;
}

/** When each part starts, in milliseconds. The controller cues its sounds off the same numbers. */
export const DIVE = 250, TUNNEL = 1000, BURST = 2900, CLEAR = 3000, LISTED = 3900, LEAVE = 8400, DONE = 8800;
/** The light has filled the screen, and what is behind it starts to show: the dive never quite ends. */
const FULL = TUNNEL - 130;
/** How far down the box the title ends and what the area unlocks begins. */
export const TITLE_FOOT = 0.45;

/** The mouth of the fifth mound: the same place in all fifty paintings (of 842 across). */
const MOUTH = { x: 467 / 842, y: 628 / 842, rx: 45 / 842, ry: 20 / 842 };
const INK = "#1c110b";
const RINGS = 17, GAP = 0.62;
/** Where the last wall stands. */
const END = 1 + (RINGS - 1) * GAP;

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const span = (t: number, from: number, to: number): number => clamp((t - from) / (to - from));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** The easing CSS calls `cubic-bezier(x1, y1, x2, y2)`. */
function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const at = (a: number, b: number, u: number): number =>
    3 * a * u * (1 - u) ** 2 + 3 * b * u ** 2 * (1 - u) + u ** 3;
  return (x) => {
    let low = 0, high = 1;
    for (let i = 0; i < 16; i++) {
      const u = (low + high) / 2;
      if (at(x1, x2, u) < x) low = u; else high = u;
    }
    return at(y1, y2, (low + high) / 2);
  };
}
/** The run down the tunnel: at the speed the dive came in at from the first frame, and an easy arrival. */
const RUSH = bezier(0.2, 0.32, 0.55, 0.92);
/** Past the mark and back to it. */
const spring = (t: number): number => (t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(9 * t));

/** Between two `#rrggbb` colours, as another one. */
export function blend(a: string, b: string, t: number): string {
  return "#" + [1, 3, 5].map((i) => {
    const [x, y] = [parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16)];
    return Math.round(mix(x, y, clamp(t))).toString(16).padStart(2, "0");
  }).join("");
}

type Ctx = CanvasRenderingContext2D;
interface Point { x: number; y: number }

/** A closed line through these points with no corners in it. */
function closed(ctx: Ctx, pts: readonly Point[]): void {
  const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const at = (i: number): Point => pts[(i + pts.length) % pts.length] as Point;
  const start = mid(at(-1), at(0));
  ctx.moveTo(start.x, start.y);
  for (let i = 0; i < pts.length; i++) {
    const p = at(i), to = mid(p, at(i + 1));
    ctx.quadraticCurveTo(p.x, p.y, to.x, to.y);
  }
  ctx.closePath();
}

function polygon(ctx: Ctx, pts: readonly Point[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

/* ------------------------------------------------------------------- WHAT IS IN THE TUNNEL */

interface Stud { a: number; out: number; size: number; turn: number; kind: number }
interface Ring { edge: number[]; studs: Stud[] }

const rand = seeded(0x5eed);
const RING: Ring[] = Array.from({ length: RINGS }, () => ({
  edge: Array.from({ length: 18 }, (_, i) => 1 + (i % 2 ? 0.07 : -0.05) + (rand() - 0.5) * 0.15),
  studs: Array.from({ length: 7 }, (_, i) => ({
    a: ((i + rand() * 0.8) / 7) * Math.PI * 2, out: 1.16 + rand() * 0.22,
    size: 0.035 + rand() * 0.05, turn: rand() * 6, kind: Math.floor(rand() * 2),
  })),
}));
const CLODS = Array.from({ length: 30 }, () => ({
  a: rand() * Math.PI * 2, speed: 0.55 + rand() * 0.9, size: 0.02 + rand() * 0.055,
  spin: (rand() - 0.5) * 14, late: rand() * 160, kind: Math.floor(rand() * 5),
  shape: Array.from({ length: 6 }, () => 0.72 + rand() * 0.45),
}));

/* ------------------------------------------------------------------------------- THE FRAME */

/** One frame, `t` milliseconds in. The context is already scaled to CSS pixels. */
export function draw(ctx: Ctx, s: AreaScene, t: number): void {
  const { width: w, height: h } = s;
  const reach = Math.hypot(w, h) / 2;
  ctx.clearRect(0, 0, w, h);

  // Home's own layout: the painting centred, its foot hanging below the box.
  const top = h - (s.art * 1871) / 842 + s.drop, left = (w - s.art) / 2;
  const mouth = { x: left + MOUTH.x * s.art, y: top + MOUTH.y * s.art };

  const swing = smooth(span(t, DIVE + 250, TUNNEL + 200));
  const eye = { x: mix(mouth.x, w / 2, swing), y: mix(mouth.y, h / 2, swing) };
  const dive = span(t, DIVE, TUNNEL);
  if (t < FULL) {
    const zoom = zoomAt(t);
    ctx.save();
    ctx.translate(eye.x, eye.y);
    ctx.rotate(-0.12 * dive ** 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-mouth.x, -mouth.y);
    ctx.drawImage(s.from, left, top, s.art, (s.art * 1871) / 842);
    ctx.restore();
    streak(ctx, s, eye, Math.log(zoom / zoomAt(t - SHUTTER)));
    // The light in the mound, welling up over the swords and then over everything.
    const well = smooth(span(t, DIVE, DIVE + 250)), open = Math.exp(2.4 * span(t, DIVE + 200, TUNNEL) ** 1.6);
    const size = (k: number): number => Math.min(reach * VEIL, k * s.art * zoom * open);
    const rx = size(MOUTH.rx), ry = size(mix(MOUTH.ry, MOUTH.rx, dive ** 1.3));
    ctx.save();
    ctx.translate(eye.x, eye.y);
    ctx.scale(1, ry / rx);
    light(ctx, s, 0, 0, rx, well);
    ctx.restore();
    return;
  }
  tunnel(ctx, s, t, eye, reach);
  if (t > BURST - 200) clods(ctx, s, t, reach);
  if (t < CLEAR) streak(ctx, s, eye, (cameraAt(t) - cameraAt(t - SHUTTER)) * 1.5, 0.5);
  // Through the light, and the tunnel is what was behind it.
  const veil = 1 - smooth(span(t, FULL, FULL + 260));
  if (veil > 0) light(ctx, s, eye.x, eye.y, reach * VEIL * zoomAt(TUNNEL) ** ((t - FULL) / 400), veil);
  title(ctx, s, t);
}

/** How big the light is once it is all there is to see, against half the diagonal. */
const VEIL = 1.6;

/** How near the painting is, on the way down into it. */
const zoomAt = (t: number): number => Math.exp(3.1 * span(t, DIVE, TUNNEL) ** 2.2);

/** How far along the tunnel. Aimed past the last wall, so the end of the easing is spent in the light. */
const cameraAt = (t: number): number =>
  mix(-0.4, END + 0.5, RUSH(span(t, FULL - SHUTTER, CLEAR + 200)));

/** Which way the tunnel wanders at this depth, in tunnel widths. It runs straight for the way out. */
function bend(depth: number): Point {
  const loose = 1 - smooth(span(depth, END - 7.5, END));
  return { x: 2.2 * Math.sin(depth * 0.5 - 0.2) * loose, y: 1.1 * Math.sin(depth * 0.42 + 1) * loose };
}

/** The old area's light: its own flat colour, hotter in the middle, spilling over its edge. */
function light(ctx: Ctx, s: AreaScene, x: number, y: number, r: number, strength: number): void {
  const { hole } = s.old, glow = ctx.createRadialGradient(x, y, 0, x, y, r * 1.35);
  glow.addColorStop(0, blend(hole, "#ffffff", 0.6));
  glow.addColorStop(0.4, blend(hole, "#ffffff", 0.18));
  glow.addColorStop(0.72, hole);
  glow.addColorStop(0.76, hole + "73");
  glow.addColorStop(1, hole + "00");
  ctx.globalAlpha = strength;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** How long the picture is held open for, in milliseconds. */
const SHUTTER = 40;

/**
 * Motion blur, outwards from `eye`: what is on the canvas laid over itself a little larger,
 * and again at half the distance. Each pass doubles the copies, so five are thirty-two.
 */
function streak(ctx: Ctx, s: AreaScene, eye: Point, speed: number, most = 0.2): void {
  const reach = Math.min(most, speed);
  if (reach < 0.01) return;
  ctx.save();
  ctx.globalAlpha = 0.5;
  for (let pass = 0; pass < 5; pass++) {
    const k = 1 + reach / 2 ** (pass + 1);
    ctx.drawImage(ctx.canvas, eye.x * (1 - k), eye.y * (1 - k), s.width * k, s.height * k);
  }
  ctx.restore();
}

/** The tunnel, with the new area at the end of it. */
function tunnel(ctx: Ctx, s: AreaScene, t: number, eye: Point, reach: number): void {
  const { width: w, height: h } = s;
  const camera = cameraAt(t);
  // The camera looks the way it is going, so a wall sits off centre by what the tunnel has
  // turned since: nothing beside you, and out of sight round the corner further on.
  const here = bend(camera), next = bend(camera + 0.1);
  const centre = (z: number): Point => {
    const there = bend(camera + z);
    const off = (k: "x" | "y"): number => ((there[k] - here[k]) / z - (next[k] - here[k]) / 0.1) * reach * 0.62;
    return { x: eye.x + off("x"), y: eye.y + off("y") };
  };
  const ahead = (i: number): number => 1 + i * GAP - camera;

  // The far end is only light until everything in the tunnel has gone past, and then the
  // area comes out of it, settling to its true size. Never smaller than that, even for a
  // frame, or Home shows round the edges of it.
  const glow = 1 - smooth(span(t, CLEAR, CLEAR + 550));
  if (glow < 1) {
    const zoom = 1 + 0.22 * Math.exp(-(t - CLEAR) / 260);
    ctx.save();
    ctx.translate(eye.x, eye.y);
    ctx.scale(zoom, zoom);
    ctx.translate(-w / 2, -h / 2);
    ctx.drawImage(s.to, (w - s.art) / 2, h - (s.art * 1871) / 842 + s.drop, s.art, (s.art * 1871) / 842);
    ctx.restore();
  }
  if (glow > 0) {
    ctx.globalAlpha = glow;
    ctx.fillStyle = s.next.light;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  for (let i = RINGS - 1; i >= 0; i--) {
    const z = ahead(i);
    if (z <= 0.06) continue;
    const r = (reach * 0.62) / z;
    if (r > reach * 2.6) continue;
    wall(ctx, s, RING[i] as Ring, i, r, centre(z), clamp((z - 0.5) / 4.6), t);
  }

  // The light falls down the walls, and what it does not reach is dark.
  const inside = 1 - span(t, BURST - 250, BURST + 100);
  if (inside <= 0) return;
  const lit = centre(Math.min(2, Math.max(0.1, ahead(RINGS - 1))));
  const beam = ctx.createRadialGradient(lit.x, lit.y, 0, eye.x, eye.y, reach * 1.05);
  beam.addColorStop(0, s.next.light + "4d");
  beam.addColorStop(0.3, s.next.light + "1f");
  beam.addColorStop(0.55, "#0d060300");
  beam.addColorStop(1, "#0d0603b3");
  ctx.globalAlpha = inside;
  ctx.fillStyle = beam;
  ctx.fillRect(-40, -40, w + 80, h + 80);
  ctx.globalAlpha = 1;
}

/** One slab of ground with a ragged hole through it. */
function wall(ctx: Ctx, s: AreaScene, ring: Ring, i: number, r: number, eye: Point, far: number, t: number): void {
  // The old area's earth gives way to the new one's half way along.
  const across = smooth(clamp((i - RINGS * 0.3) / (RINGS * 0.35)));
  const last = i >= RINGS - 2 ? 1 : 0;
  const dark = (hex: string): string => blend(hex, "#150b08", far * 0.82 * (last ? 0.35 : 1));
  const [lip, face, shade] = [0, 1, 2].map((k) =>
    dark(blend(s.old.rock[k] as string, s.next.rock[k] as string, across))) as [string, string, string];
  const twist = i * 1.7 + t * 0.00012 * (i % 2 ? 1 : -1);
  const pts = (k: number): Point[] => ring.edge.map((e, n, all) => {
    const a = (n / all.length) * Math.PI * 2 + twist;
    return { x: eye.x + Math.cos(a) * r * e * k, y: eye.y + Math.sin(a) * r * e * k };
  });
  const around = (k: number, colour: string): void => {
    ctx.beginPath();
    ctx.rect(-40, -40, s.width + 80, s.height + 80);
    closed(ctx, pts(k));
    ctx.fillStyle = colour;
    ctx.fill("evenodd");
  };
  around(1, last ? blend(lip, s.next.light, 0.45) : lip);
  around(1.055, face);
  around(1.42, shade);
  ctx.beginPath();
  closed(ctx, pts(1));
  ctx.lineWidth = Math.min(14, 1.5 + r * 0.022);
  ctx.strokeStyle = INK;
  ctx.stroke();

  for (const stud of ring.studs) {
    const a = stud.a + twist, at = { x: eye.x + Math.cos(a) * r * stud.out, y: eye.y + Math.sin(a) * r * stud.out };
    const pick = (across > stud.turn / 6 ? s.next : s.old).studs[stud.kind] ?? face;
    chunk(ctx, at, r * stud.size * 1.6, stud.turn, dark(pick), CLODS[(i * 7 + stud.kind) % CLODS.length]?.shape ?? [], Math.min(8, r * 0.014));
  }
}

/** A stone, a gem, a lump of earth: a flat shape, a lit top, an outline. */
function chunk(
  ctx: Ctx, at: Point, r: number, turn: number, colour: string, shape: readonly number[], line: number,
): void {
  if (r < 1) return;
  const pts = shape.map((k, i) => {
    const a = (i / shape.length) * Math.PI * 2 + turn;
    return { x: at.x + Math.cos(a) * r * k, y: at.y + Math.sin(a) * r * k };
  });
  polygon(ctx, pts);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,.28)";
  polygon(ctx, pts.map((p) => ({ x: p.x - r * 0.3, y: p.y - r * 0.62 })));
  ctx.fill();
  ctx.restore();
  polygon(ctx, pts);
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1, line);
  ctx.strokeStyle = INK;
  ctx.stroke();
}

/** The last of the ground, thrown past the player and burnt out before the light clears. */
function clods(ctx: Ctx, s: AreaScene, t: number, reach: number): void {
  const left = 1 - span(t, CLEAR - 200, CLEAR);
  if (left <= 0) return;
  ctx.save();
  ctx.globalAlpha = left;
  for (const c of CLODS) {
    const age = (t - BURST + 200 - c.late) / 1000;
    if (age <= 0) continue;
    const out = reach * (0.3 + c.speed * 2.4 * (1 - Math.exp(-3.4 * age)));
    const at = { x: s.width / 2 + Math.cos(c.a) * out, y: s.height / 2 + Math.sin(c.a) * out + reach * 1.5 * age * age };
    const colour = c.kind < 3 ? s.next.rock[c.kind % 2] : s.next.studs[c.kind - 3];
    chunk(ctx, at, reach * c.size * (0.7 + age * 0.6), c.spin * age, colour as string, c.shape, 2.5);
  }
  ctx.restore();
}

/** The name, landing a word at a time, on a ledge like every button in the game. */
function title(ctx: Ctx, s: AreaScene, t: number): void {
  const gone = span(t, LEAVE, LEAVE + 250);
  const words = s.name.split(" ");
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.globalAlpha = 1 - gone;
  const face = (px: number): string => `${px}px Poetsen, sans-serif`;
  ctx.font = face(100);
  const widest = Math.max(...words.map((word) => ctx.measureText(word).width));
  const size = Math.min(s.width * 0.19, (s.width * 0.84 * 100) / widest, s.height * 0.11);
  const line = size * 1.02;
  const pop = (at: number, y: number, paint: () => void): void => {
    const p = span(t, CLEAR + at, CLEAR + at + 620);
    if (p <= 0) return;
    ctx.save();
    ctx.translate(s.width / 2, y);
    const k = mix(2.1, 1, spring(p));
    ctx.scale(k, k);
    ctx.globalAlpha *= clamp(p * 6);
    paint();
    ctx.restore();
  };
  const slab = (text: string, px: number, fill: string, edge: number): void => {
    ctx.font = face(px);
    ctx.lineWidth = edge;
    ctx.strokeStyle = INK;
    ctx.strokeText(text, 0, edge * 0.55);
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = fill;
    ctx.fillText(text, 0, 0);
  };
  const first = s.height * TITLE_FOOT - size * 1.2 - (words.length - 1) * line;
  pop(120, first - size * 0.98, () => slab("New area", size * 0.36, "#ffd45e", size * 0.13));
  words.forEach((word, i) => pop(200 + i * 130, first + i * line, () => slab(word, size, "#fff6e4", size * 0.2)));
  pop(330 + words.length * 130, first + (words.length - 1) * line + size * 0.92,
    () => slab(s.chapters, size * 0.32, "#fff6e4", size * 0.12));
  ctx.restore();
}
