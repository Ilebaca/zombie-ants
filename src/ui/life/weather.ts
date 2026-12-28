/**
 * WHAT THE AIR IS DOING. Smoke, rain, snow and wind come over for a while and go again, so there
 * is always a stretch with none of them. All of it is a function of the clock (kit.ts).
 */
import { bubble, clamp, crowd, dot, faint, glow, hash, hump, inOut, leaf, line, mix, popped, put, smooth, span } from "./kit";
import type { Ctx } from "./kit";

/** How much of something there is, 0 to 1: `lasts` seconds of it in every `every`, first at `first`. */
export function spell(t: number, first: number, every: number, lasts: number, edge = 2.5): number {
  const at = (t - first) % every;
  return clamp(Math.min(at / edge, (lasts - at) / edge));
}
export const RAIN = [7, 44, 17] as const;
const SNOW = [3, 36, 19] as const, WIND = [4, 21, 8] as const, SMOKE = [5, 40, 20] as const;
export const raining = (t: number): number => spell(t, ...RAIN);
export const blowing = (t: number): number => spell(t, ...WIND, 2);

/** Leaves letting go, one here and one there, and rocking all the way down. */
export function falling(ctx: Ctx, t: number, count: number, seconds: number, colours: ReadonlyArray<readonly [string, string]>, size = 1): void {
  crowd(t, count, seconds, (k, seed, i) => {
    if (hash(seed + 9) < 0.25) return;       // Not every time.
    const s = k * seconds, rock = Math.sin(s * 1.9 + i), [colour, rib] = colours[Math.floor(hash(seed + 4) * colours.length)] as readonly [string, string];
    faint(ctx, inOut(k, 0.06), () => leaf(
      ctx, 60 + hash(seed) * 700 + rock * 46 + k * 60 * (hash(seed + 1) - 0.5), mix(180, 1480, k) - Math.abs(rock) * 22,
      size * (1 + 0.45 * hash(seed + 2)), rock * 0.75 + hash(seed + 3) * 6, s * 1.3 + i * 2, colour, rib,
    ));
  });
}

/** It comes in from one side, thins out, and is gone by the other. The next lot comes back. */
export function smoke(ctx: Ctx, t: number): void {
  const [first, every, lasts] = SMOKE;
  if (t < first) return;
  const at = (t - first) % every, way = Math.floor((t - first) / every) % 2 ? -1 : 1;
  if (at > lasts) return;
  for (let i = 0; i < 16; i++) {
    const k = (at / lasts) * 1.5 - hash(i + 2) * 0.5;
    if (k <= 0 || k >= 1) continue;
    const x = mix(-230, 1070, k), y = 400 + hash(i * 3.1) * 560 - k * 130 + Math.sin(at * 0.5 + i) * 22, r = mix(110, 210, k) * (0.75 + hash(i + 8) * 0.5);
    put(ctx, way > 0 ? x : 842 - x, y, { wide: 1.5 }, () => {
      glow(ctx, 0, 0, r, "150,138,142", 0.31 * hump(k));
      glow(ctx, -r * 0.2, -r * 0.24, r * 0.6, "205,192,190", 0.17 * hump(k));
    });
  }
}

export function embers(ctx: Ctx, t: number): void {
  crowd(t, 9, 6.5, (k, seed) => {
    const x = hash(seed) * 842 + Math.sin(k * 9 + seed) * 18 + k * 40, y = mix(1420, 350, 0.55 * k + hash(seed + 1) * 0.45), r = 2 + hash(seed + 2) * 2.4;
    const lit = inOut(k, 0.2) * (0.7 + 0.3 * Math.sin(k * 60 + seed));
    glow(ctx, x, y, r * 5, "255,140,30", 0.5 * lit);
    faint(ctx, lit, () => dot(ctx, x, y, r, r, "#ffd257"));
  });
}
/** Something coming up from below, at each of these. */
export function boiling(ctx: Ctx, t: number, spots: ReadonlyArray<readonly [number, number]>): void {
  for (const [i, [x, y]] of spots.entries()) {
    const every = 3.4 + hash(i) * 2.6, at = (t + hash(i + 4) * 9) % every, r = 5 + hash(i + 1) * 5;
    if (at < 1.1) { const k = smooth(at / 1.1); dot(ctx, x, y, r * k, r * 0.8 * k, "#ffd257"); dot(ctx, x - r * 0.3 * k, y - r * 0.3 * k, r * 0.3 * k, r * 0.25 * k, "#fff3b0"); }
    popped(ctx, x, y, r, at - 1.1, "#ffd257");
  }
}

/** Long thin drops, each with a place on the ground that it is going to land on. */
export function rain(ctx: Ctx, t: number): void {
  const much = raining(t), COUNT = 110;
  if (much <= 0) return;
  faint(ctx, 0.13 * much, () => { ctx.fillStyle = "#0b2a3a"; ctx.fillRect(-20, 0, 900, 1900); });
  crowd(t, COUNT, 0.85, (k, seed, i) => {
    if (i / COUNT > much) return;            // It starts with a few.
    const x = hash(seed) * 930 - 30, ground = 640 + hash(seed + 5) * 860, FALL = 0.72, near = span(ground, 600, 1500);
    if (k < FALL) {
      const y = ground - (1 - k / FALL) * 1250;
      faint(ctx, mix(0.4, 0.75, near), () => line(ctx, [x + (ground - y) * 0.1, y, x + (ground - y) * 0.1 + 4.4, y - 44], mix(1.7, 2.8, near), "#d6f1ff"));
      return;
    }
    const s = (k - FALL) / (1 - FALL), size = mix(0.6, 1, near);
    faint(ctx, 0.75 * (1 - s), () => {
      ctx.beginPath();
      ctx.ellipse(x, ground, (3 + 13 * s) * size, (1 + 4 * s) * size, 0, 0, Math.PI * 2);
      ctx.lineWidth = 1.8; ctx.strokeStyle = "#d6f1ff"; ctx.stroke();
      for (const side of [-1, 1]) dot(ctx, x + side * 9 * s * size, ground - hump(s) * 11 * size, 1.7, 2, "#e6f7ff");
    });
  });
}
/** What is still coming off the leaves when there is none falling. */
export function drips(ctx: Ctx, t: number, tips: ReadonlyArray<readonly [x: number, y: number, ground: number]>): void {
  for (const [i, [x, y, ground]] of tips.entries()) {
    const s = (t + hash(i) * 7) % (5 + hash(i + 2) * 4), HANG = 1.3, fall = s - HANG;
    if (fall < 0) { const k = smooth(s / HANG); dot(ctx, x, y + 4 * k, 3 * k, 4.6 * k, "#c9efff"); continue; }
    const at = y + 4 + fall * fall * 1500;
    if (at < ground) { line(ctx, [x, at, x, at - 9], 3.4, "#c9efff"); continue; }
    ring(ctx, x, ground, fall - Math.sqrt((ground - y - 4) / 1500), 0.55, "#d6f1ff");
  }
}
function ring(ctx: Ctx, x: number, y: number, t: number, size: number, colour: string, seconds = 0.9): void {
  if (t < 0 || t > seconds) return;
  const k = t / seconds;
  faint(ctx, 0.8 * (1 - k), () => {
    ctx.beginPath();
    ctx.ellipse(x, y, (4 + 40 * k) * size, (1.5 + 13 * k) * size, 0, 0, Math.PI * 2);
    ctx.lineWidth = 2.4; ctx.strokeStyle = colour; ctx.stroke();
  });
}
/** Still water, not quite. */
export function ripples(ctx: Ctx, t: number, spots: ReadonlyArray<readonly [number, number]>): void {
  for (const [i, [x, y]] of spots.entries()) {
    const s = (t + hash(i + 1) * 8) % (6 + hash(i) * 3);
    for (const late of [0, 0.5]) ring(ctx, x, y, s - late, 0.85, "#d8fffb", 2.4);
  }
}

export function snow(ctx: Ctx, t: number): void {
  const much = spell(t, ...SNOW, 4), COUNT = 42;
  if (much <= 0) return;
  crowd(t, COUNT, 8, (k, seed, i) => {
    if (much * COUNT < i) return;
    const deep = hash(seed + 1), r = mix(3.2, 7.4, deep);
    faint(ctx, inOut(k, 0.06) * clamp((much * COUNT - i) / 6), () => {
      const x = hash(seed) * 900 - 40 + Math.sin(k * 7 + seed) * 26 + k * 40, y = mix(190, 700 + deep * 830, k);
      dot(ctx, x, y, r + 1.1, r + 1.1, "#a9cbe6");
      dot(ctx, x, y, r, r, "#ffffff");
    });
  });
}

/** Lines of it going past, and what it has picked up on the way. */
export function wind(ctx: Ctx, t: number, much: number, carrying: "grass" | "sand" = "grass"): void {
  if (much <= 0) return;
  crowd(t, 7, 1.9, (k, seed) => {
    const head = mix(-260, 1000, k), y = 330 + hash(seed) * 1080, long = 170 + hash(seed + 1) * 130, curl = hash(seed + 2) > 0.55;
    faint(ctx, 0.62 * much * hump(k), () => {
      ctx.beginPath();
      ctx.moveTo(head - long, y + 8);
      ctx.bezierCurveTo(head - long * 0.6, y - 12, head - long * 0.3, y + 14, head, y);
      if (curl) ctx.bezierCurveTo(head + 34, y - 9, head + 32, y - 42, head + 8, y - 36);
      ctx.lineCap = "round"; ctx.lineWidth = 3.4; ctx.strokeStyle = "#fffbe6"; ctx.stroke();
    });
  });
  if (carrying === "grass") crowd(t, 7, 2.8, (k, seed, i) => faint(ctx, much * inOut(k), () => {
    const x = mix(-60, 910, k), y = 420 + hash(seed) * 940 + Math.sin(k * 11 + i) * 34;
    put(ctx, x, y, { turn: k * 9 + i, wide: 1, tall: 0.42 }, () => leaf(ctx, 0, 0, 0.8, 0, k * 14, i % 2 ? "#e2c62a" : "#8fae2a", "#6b7a14"));
  }));
  else crowd(t, 34, 1.7, (k, seed) => faint(ctx, 0.85 * much * inOut(k), () => {
    const x = mix(-40, 890, k), y = 400 + hash(seed) * 1040 + Math.sin(k * 8 + seed) * 16, r = 1.5 + hash(seed + 1) * 1.7;
    line(ctx, [x - 9 * r, y + 1, x, y], r * 1.5, hash(seed + 2) > 0.5 ? "#ffe6bd" : "#c9783a");
  }));
}
/** Seeds on their parachutes, in no hurry. */
export function seeds(ctx: Ctx, t: number): void {
  crowd(t, 5, 15, (k, seed) => faint(ctx, inOut(k), () => {
    const x = mix(-30, 880, k), y = 420 + hash(seed) * 720 + Math.sin(k * 14 + seed) * 32;
    put(ctx, x, y, { turn: Math.sin(k * 14 + seed) * 0.3 }, () => {
      line(ctx, [0, 11, 0, 0], 1.6, "#8a6a2a");
      for (let i = -2; i <= 2; i++) line(ctx, [0, 0, i * 4.6, -9 + Math.abs(i) * 1.8], 1.4, "#ffffff");
      dot(ctx, 0, 12, 1.8, 3, "#7a5520");
    });
  }));
}

/** A clump of the painting's own grass: from side to side, and from its tips to where it stands. */
export type Clump = readonly [left: number, right: number, tips: number, foot: number];
/**
 * The painting's own grass, leaning. The picture is laid over itself in thin rows, each pushed
 * along a little further than the one under it, and held still all the way round the edge.
 */
export function sway(ctx: Ctx, t: number, much: number, picture: CanvasImageSource & { naturalWidth: number; naturalHeight: number }, clumps: readonly Clump[]): void {
  if (much <= 0.01 || !picture.naturalWidth) return;
  const across = picture.naturalWidth / 842, down = picture.naturalHeight / 1871, ROW = 7;
  for (const [i, [left, right, tips, foot]] of clumps.entries()) {
    const middle = (left + right) / 2, bend = much * (right - left) * (0.07 + 0.045 * Math.sin(t * 3.1 - i * 0.9) + 0.02 * Math.sin(t * 5.3 + i));
    for (let y = tips; y < foot; y += ROW) {
      const up = (foot - y) / (foot - tips), push = bend * up ** 1.4 * smooth(clamp((1 - up) / 0.25)), tall = Math.min(ROW, foot - y);
      const part = (from: number, to: number, a: number, b: number): void =>
        ctx.drawImage(picture, from * across, y * down, (to - from) * across, tall * down, a, y, b - a, tall + 0.4);
      part(left, middle, left, middle + push);
      part(middle, right, middle + push, right);
    }
  }
}

/** One of the lights in the cave: `lit` from 0 to 1. */
export function firefly(ctx: Ctx, x: number, y: number, r: number, lit: number): void {
  if (lit <= 0) return;
  glow(ctx, x, y, r * 4.2, "255,238,120", 0.55 * lit);
  faint(ctx, 0.25 + 0.75 * lit, () => dot(ctx, x, y, r * 0.93, r, "#fff07a", -0.3));
}
const LIGHTS = [[250, 380, 11], [385, 520, 7], [700, 420, 12], [610, 590, 9], [130, 540, 8], [500, 330, 6], [560, 780, 7]] as const;
/** Slowly round and about where each of them lives, going dim and coming back. */
export function fireflies(ctx: Ctx, t: number): void {
  for (const [i, [x, y, r]] of LIGHTS.entries()) {
    const s = t * (0.1 + 0.045 * hash(i)), a = i * 2.3;
    const blink = smooth(clamp(0.62 + 0.75 * Math.sin(t * (0.7 + 0.5 * hash(i + 3)) + a)));
    firefly(ctx, x + Math.sin(s * 1.7 + a) * 92 + Math.sin(s * 3.9 + a * 2) * 26, y + Math.cos(s * 1.3 + a * 1.4) * 64 + Math.sin(s * 4.7 + a) * 16, r, 0.12 + 0.88 * blink);
  }
}
/** A spark on something that shines. */
export function glints(ctx: Ctx, t: number, spots: ReadonlyArray<readonly [x: number, y: number, r: number]>): void {
  for (const [i, [x, y, r]] of spots.entries()) {
    const k = hump(((t + hash(i) * 11) % (4.5 + hash(i + 6) * 4)) / 0.8), a = t * 0.8 + i;
    if (k < 0.02) continue;
    for (let n = 0; n < 4; n++) { const to = a + (n * Math.PI) / 2, far = r * k * (n % 2 ? 0.65 : 1); line(ctx, [x, y, x + Math.cos(to) * far, y + Math.sin(to) * far], 2.6 * k, "#ffffff"); }
    dot(ctx, x, y, r * 0.2 * k, r * 0.2 * k, "#ffffff");
  }
}
export function motes(ctx: Ctx, t: number, count: number, rgb: string, core: string, seconds = 11): void {
  crowd(t, count, seconds, (k, seed) => {
    const x = hash(seed) * 842 + Math.sin(k * 8 + seed) * 30, y = 420 + hash(seed + 1) * 980 - k * 170, r = 1.8 + hash(seed + 2) * 2.4, lit = inOut(k, 0.25);
    glow(ctx, x, y, r * 5, rgb, 0.45 * lit);
    faint(ctx, lit, () => dot(ctx, x, y, r, r, core));
  });
}
/** Things that glow, taking a breath one after the other. */
export function breathing(ctx: Ctx, t: number, spots: ReadonlyArray<readonly [x: number, y: number, r: number]>, rgb: string): void {
  for (const [i, [x, y, r]] of spots.entries()) glow(ctx, x, y, r, rgb, 0.3 + 0.3 * Math.sin(t * 1.25 - i * 0.8));
}
export function rising(ctx: Ctx, t: number, spots: ReadonlyArray<readonly [number, number]>): void {
  for (const [i, [x, y]] of spots.entries()) {
    const s = (t + hash(i) * 9) % (5 + hash(i + 1) * 4);
    if (s < 1.6) bubble(ctx, x + Math.sin(s * 5 + i) * 4, y - s * 20, 5 * smooth(clamp(s / 0.5)));
    popped(ctx, x + Math.sin(8 + i) * 4, y - 32, 6, s - 1.6);
  }
}
