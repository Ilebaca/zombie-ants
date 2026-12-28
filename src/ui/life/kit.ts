/** What the air on Home is drawn with. All of it is a function of the clock, so any moment can be drawn by itself. */
export type Ctx = CanvasRenderingContext2D;
/** How much room there is, in units of which a phone's width has 842. It is the screen's, not the painting's. */
export interface Room { wide: number; high: number }
const INK = "#1c110b", TAU = Math.PI * 2;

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
  ctx.ellipse(x, y, rx, ry, turn, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** A line through these points, x and y one after the other. Three of them make a curve. */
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

/** Hanging on its thread, feeling about a little with its legs. */
export function spider(ctx: Ctx, x: number, y: number, size: number, time: number): void {
  const body = "#33222b";
  put(ctx, x, y, { size }, () => {
    // Twice: once a little fatter and dark, which is the edge round it.
    for (const [edge, colour] of [[1.6, INK], [0, body]] as const) {
      for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
        const spread = (i - 1.5) * 9, move = Math.sin(time * 2.2 + i + side * 0.6) * 2.4;
        line(ctx, [side * 8, spread * 0.45, side * (27 + move * 0.4), spread * 0.9 - 8 + move * 0.5, side * (31 + Math.abs(spread) * 0.12 + move * 0.5), spread * 1.5 + 7 + move], 2.6 + edge * 2, colour);
      }
      dot(ctx, 0, -5, 15 + edge, 14 + edge, colour);
      dot(ctx, 0, 7, 10.5 + edge, 9.5 + edge, colour);
    }
    dot(ctx, -5, -10, 5, 3.4, "rgba(255,255,255,.2)", -0.5);
    for (const side of [-4.6, 4.6]) { dot(ctx, side, 7, 4, 4, "#ffffff"); dot(ctx, side + Math.sin(time * 0.8) * 1.6, 7, 2, 2.5, INK); }
  });
}
