/**
 * WHAT EVERYTHING ALIVE ON HOME IS DRAWN WITH, in the paintings' own manner: flat colour and a
 * dark line round it. All of it is in the painting's units, 842 across and 1871 down, and all of
 * it is a function of the clock, so any moment can be drawn by itself.
 */
export type Ctx = CanvasRenderingContext2D;
export const INK = "#1c110b";
const TAU = Math.PI * 2;

export const clamp = (v: number): number => Math.max(0, Math.min(1, v));
export const span = (t: number, from: number, to: number): number => clamp((t - from) / (to - from));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => t * t * (3 - 2 * t);
/** There and back: 0 at both ends and 1 half way. */
export const hump = (t: number): number => Math.sin(clamp(t) * Math.PI);
/** The same number for the same question, between 0 and 1. */
export const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** A value that goes from one stop to the next, easing in and out of each. */
export function along(t: number, stops: ReadonlyArray<readonly [at: number, value: number]>): number {
  let last = stops[0] as readonly [number, number];
  if (t <= last[0]) return last[1];
  for (const stop of stops) {
    if (t < stop[0]) return mix(last[1], stop[1], smooth(span(t, last[0], stop[0])));
    last = stop;
  }
  return last[1];
}

/** Draw something with its own origin, turned and sized. */
export function put(ctx: Ctx, x: number, y: number, how: { turn?: number; size?: number; wide?: number; tall?: number }, draw: () => void): void {
  const { turn = 0, size = 1, wide = 1, tall = 1 } = how;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.scale(size * wide, size * tall);
  draw();
  ctx.restore();
}

/** See-through for the length of it. */
export function faint(ctx: Ctx, alpha: number, draw: () => void): void {
  if (alpha <= 0) return;
  const was = ctx.globalAlpha;
  ctx.globalAlpha = was * Math.min(1, alpha);
  draw();
  ctx.globalAlpha = was;
}

export function dot(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string, turn = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), turn, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** A line through these points, x and y one after the other, bending at every one between. */
export function line(ctx: Ctx, pts: readonly number[], width: number, colour: string): void {
  const p = (i: number): number => pts[i] as number;
  ctx.beginPath();
  ctx.moveTo(p(0), p(1));
  if (pts.length === 6) ctx.quadraticCurveTo(p(2), p(3), p(4), p(5));
  else for (let i = 2; i < pts.length; i += 2) ctx.lineTo(p(i), p(i + 1));
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = colour;
  ctx.stroke();
}

export interface Pen {
  dot(x: number, y: number, rx: number, ry: number, colour: string, turn?: number): void;
  line(pts: readonly number[], width: number, colour: string): void;
}
/** A figure made of dots and lines with one dark edge round the whole of it, and none inside. */
export function figure(ctx: Ctx, draw: (pen: Pen) => void, edge = 2.6): void {
  draw({
    dot: (x, y, rx, ry, _colour, turn) => dot(ctx, x, y, rx + edge, ry + edge, INK, turn),
    line: (pts, width) => line(ctx, pts, width + edge * 2, INK),
  });
  draw({
    dot: (x, y, rx, ry, colour, turn) => dot(ctx, x, y, rx, ry, colour, turn),
    line: (pts, width, colour) => line(ctx, pts, width, colour),
  });
}

/** A light with no edge to it. */
export function glow(ctx: Ctx, x: number, y: number, r: number, rgb: string, alpha: number): void {
  if (alpha <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${Math.min(1, alpha)})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/**
 * A crowd of the same small thing coming and going for ever. Each has its own pace and its own
 * place in the round, and `seed` is another number every time it comes round again.
 */
export function crowd(t: number, count: number, seconds: number, draw: (round: number, seed: number, i: number) => void): void {
  for (let i = 0; i < count; i++) {
    const turns = t / (seconds * (0.75 + 0.5 * hash(i + 0.5))) + hash(i * 3.3 + 7);
    const lap = Math.floor(turns);
    draw(turns - lap, i * 57.3 + lap * 13.7, i);
  }
}

/** In at the start and out at the end of something that comes round. */
export const inOut = (round: number, edge = 0.12): number => Math.min(1, round / edge, (1 - round) / edge);

/* -------------------------------------------------------------- SMALL THINGS THAT HAPPEN */

/** Dust, snow or spores knocked up from the ground at this point, `t` seconds ago. */
export function puff(ctx: Ctx, x: number, y: number, t: number, colour: string, size = 1): void {
  if (t < 0 || t > 0.7) return;
  const k = t / 0.7, open = 1 - (1 - k) ** 3;
  faint(ctx, 0.85 * (1 - k), () => {
    for (let i = 0; i < 6; i++) {
      const a = Math.PI + (i / 5) * Math.PI;
      dot(ctx, x + Math.cos(a) * 38 * open * size, y + Math.sin(a) * 15 * open * size - 4, 8 * size * (1 - k * 0.5), 7 * size * (1 - k * 0.5), colour);
    }
  });
}

/** Rings going out over water, and what jumped out of it. */
export function splash(ctx: Ctx, x: number, y: number, t: number, colour: string, size = 1): void {
  if (t < 0 || t > 1.4) return;
  for (const late of [0, 0.25]) {
    const k = span(t, late, 1.4);
    if (k > 0 && k < 1) faint(ctx, 0.8 * (1 - k), () => {
      ctx.beginPath();
      ctx.ellipse(x, y, (8 + 44 * k) * size, (3 + 13 * k) * size, 0, 0, TAU);
      ctx.lineWidth = 3 * (1 - k * 0.6);
      ctx.strokeStyle = colour;
      ctx.stroke();
    });
  }
  const up = t / 0.6;
  if (up < 1) for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 1.9 + (hash(i + 3) - 0.5) * 0.3, high = 0.55 + 0.75 * hash(i + 9);
    dot(ctx, x + Math.sin(a) * 40 * up * size, y - (62 * up - 62 * up * up) * Math.cos(a) * 1.6 * high * size, 3.4 * size * (1 - up * 0.5), 4.4 * size * (1 - up * 0.5), colour);
  }
}

export function bubble(ctx: Ctx, x: number, y: number, r: number): void {
  faint(ctx, 0.32, () => dot(ctx, x, y, r, r, "#e8fbff"));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(240,253,255,.9)";
  ctx.stroke();
  dot(ctx, x - r * 0.35, y - r * 0.35, r * 0.2, r * 0.26, "#ffffff", 0.7);
}

/** What is left of one, for an instant. */
export function popped(ctx: Ctx, x: number, y: number, r: number, t: number, colour = "#f0fdff"): void {
  if (t < 0 || t > 0.22) return;
  const k = t / 0.22;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3, near = r * (0.8 + k * 0.6), far = r * (1.1 + k * 0.9);
    line(ctx, [x + Math.cos(a) * near, y + Math.sin(a) * near, x + Math.cos(a) * far, y + Math.sin(a) * far], 2.4 * (1 - k) + 0.4, colour);
  }
}

/** A leaf, or anything as flat: `roll` turns it over in the air. */
export function leaf(ctx: Ctx, x: number, y: number, size: number, turn: number, roll: number, colour: string, rib: string): void {
  const flat = Math.cos(roll);
  put(ctx, x, y, { turn, size, tall: Math.abs(flat) < 0.3 ? 0.3 : flat }, () => {
    ctx.beginPath();
    ctx.moveTo(-15, 0);
    ctx.quadraticCurveTo(-4, -13, 15, 0);
    ctx.quadraticCurveTo(-4, 13, -15, 0);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    line(ctx, [-20, 0, 9, 0], 1.6, rib);
  });
}

/** Two eyes, looking somewhere. `shut` closes them. */
export function eyes(ctx: Ctx, x: number, y: number, apart: number, r: number, look: number, shut: number, white = "#fff6d8"): void {
  for (const side of [-1, 1]) {
    const at = x + side * apart;
    if (shut > 0.85) { line(ctx, [at - r * 0.6, y + 1, at, y - r * 0.4, at + r * 0.6, y + 1], 1.9, white); continue; }
    dot(ctx, at, y, r, r * (1 - shut), white);
    dot(ctx, at + look * r * 0.45, y, r * 0.5, r * 0.62 * (1 - shut), INK);
  }
}
