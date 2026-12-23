/**
 * THE WAY INTO A NEW AREA: down the last mound, through the ground, and out the other side.
 *
 * The camera dives into the mouth of the fifth mound, where the crossed swords were
 * standing. It is a tunnel from there, cut through the old area's earth and then the new
 * one's, with ants running ahead towards the light. They and the tunnel are gone into the
 * light before it clears, so nothing is ever drawn over the new area but its name.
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
export const DIVE = 250, TUNNEL = 950, BURST = 2600, CLEAR = 2800, LISTED = 3700, LEAVE = 8200, DONE = 8600;
/** How far down the box the title ends and what the area unlocks begins. */
export const TITLE_FOOT = 0.45;

/** The mouth of the fifth mound: the same place in all fifty paintings (of 842 across). */
const MOUTH = { x: 467 / 842, y: 628 / 842, rx: 45 / 842, ry: 20 / 842 };
const INK = "#1c110b";
const RINGS = 10, GAP = 0.62;

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const span = (t: number, from: number, to: number): number => clamp((t - from) / (to - from));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => t * t * (3 - 2 * t);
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
const ANTS = Array.from({ length: 11 }, (_, i) => ({
  a: ((i + rand() * 0.7) / 11) * Math.PI * 2, z: 0.9 + rand() * 3.6, pace: 0.8 + rand() * 0.5, step: rand() * 6,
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

  const dive = span(t, DIVE, TUNNEL + 150);
  const zoom = Math.exp(3.1 * dive ** 2.2);
  const eye = {
    x: mix(mouth.x, w / 2, smooth(span(t, DIVE + 250, TUNNEL + 350))),
    y: mix(mouth.y, h / 2, smooth(span(t, DIVE + 250, TUNNEL + 350))),
  };

  if (dive < 1) {
    ctx.save();
    ctx.translate(eye.x, eye.y);
    ctx.rotate(-0.12 * dive ** 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-mouth.x, -mouth.y);
    ctx.drawImage(s.from, left, top, s.art, (s.art * 1871) / 842);
    ctx.restore();
    // The mouth of the mound, opening faster than the ground around it.
    const open = smooth(span(t, DIVE + 60, DIVE + 260)) * Math.exp(2.4 * span(t, DIVE + 350, TUNNEL + 150) ** 1.5);
    if (open <= 0) return;
    const rx = MOUTH.rx * s.art * zoom * open, ry = mix(MOUTH.ry, MOUTH.rx * 1.5, dive ** 1.5) * s.art * zoom * open;
    const edge = (RING[0] as Ring).edge.map((k, i, all) => {
      const a = (i / all.length) * Math.PI * 2, rough = mix(1, k, dive);
      return { x: eye.x + Math.cos(a) * rx * rough, y: eye.y + Math.sin(a) * ry * rough };
    });
    ctx.save();
    ctx.beginPath();
    closed(ctx, edge);
    ctx.lineJoin = "round";
    ctx.lineWidth = 3 + 9 * dive;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.clip();
    // As deep as the mouth is wide, so it is a dark hole before it is a tunnel.
    tunnel(ctx, s, t, eye, reach * mix(0.05, 1, dive ** 1.6));
    ctx.restore();
    return;
  }
  tunnel(ctx, s, t, eye, reach);
  if (t < BURST - 200) return;
  clods(ctx, s, t, reach);
  title(ctx, s, t);
}

/** The tunnel, with the new area at the end of it. */
function tunnel(ctx: Ctx, s: AreaScene, t: number, eye: Point, reach: number): void {
  const { width: w, height: h } = s;
  const go = span(t, TUNNEL - 550, BURST + 150);
  const camera = mix(-1.1, 1 + (RINGS - 1) * GAP, mix(go, go ** 2.4, 0.72));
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
    wall(ctx, s, RING[i] as Ring, i, r, eye, clamp((z - 0.5) / 4.6), t);
  }
  ants(ctx, s, t, camera, eye, reach);

  // The light falls down the walls, and what it does not reach is dark.
  const inside = 1 - span(t, BURST - 250, BURST + 100);
  if (inside <= 0) return;
  const beam = ctx.createRadialGradient(eye.x, eye.y, 0, eye.x, eye.y, reach * 1.05);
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
  const across = smooth(clamp((i - 2.5) / 3.5));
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

/** The colony, running along the walls for the light. */
function ants(ctx: Ctx, s: AreaScene, t: number, camera: number, eye: Point, reach: number): void {
  const run = span(t, TUNNEL - 300, BURST), left = 1 - span(t, BURST - 300, BURST - 50);
  if (left <= 0) return;
  for (const ant of ANTS) {
    const z = ant.z + run * 4.6 * ant.pace - camera;
    if (z < 0.42 || z > 5) continue;
    const r = ((reach * 0.62) / z) * 0.93, size = (reach * 0.075) / z;
    ctx.save();
    ctx.globalAlpha = left * clamp((5 - z) / 1.2) * clamp((z - 0.42) / 0.25);
    ctx.translate(eye.x + Math.cos(ant.a) * r, eye.y + Math.sin(ant.a) * r);
    ctx.rotate(ant.a + Math.PI / 2);
    body(ctx, size, t * 0.028 * ant.pace + ant.step, blend("#c8472b", "#1d0f0c", clamp(z / 6)));
    ctx.restore();
  }
}

/** One ant from above, head up. */
function body(ctx: Ctx, k: number, stride: number, colour: string): void {
  ctx.lineCap = "round";
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1, k * 0.13);
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (let leg = 0; leg < 3; leg++) {
      const swing = Math.sin(stride + leg * 2.1 + (side > 0 ? Math.PI : 0)) * 0.24;
      ctx.moveTo(0, (leg - 1) * k * 0.16);
      ctx.lineTo(side * k * 0.62, ((leg - 1) * 0.42 + swing) * k);
      ctx.lineTo(side * k * 0.98, ((leg - 1) * 0.72 + swing * 1.5) * k);
    }
    ctx.moveTo(side * k * 0.14, -k * 0.86);
    ctx.lineTo(side * k * 0.5, -k * 1.36);
  }
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.lineWidth = Math.max(1, k * 0.1);
  for (const [y, rx, ry] of [[0.72, 0.42, 0.56], [0, 0.26, 0.36], [-0.62, 0.36, 0.34]] as const) {
    ctx.beginPath();
    ctx.ellipse(0, y * k, rx * k, ry * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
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
