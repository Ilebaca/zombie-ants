/**
 * WHAT IS IN THE AIR OF EACH AREA. Everything here goes over the whole of the screen and belongs to
 * no place in the painting: a painting is cropped and shifted differently on every phone, so what
 * is meant for one spot of it ends up beside it on somebody's.
 */
import { clamp, crowd, dot, faint, glow, hash, hump, inOut, leaf, line, mix, put, smooth, span, spider } from "./kit";
import type { Ctx, Room } from "./kit";

type Air = (ctx: Ctx, t: number, room: Room) => void;

/** As many as `count` is on a phone, for this much room. */
const many = (count: number, { wide, high }: Room): number => Math.max(1, Math.round((count * wide * high) / (842 * 1822)));
/** How much of something there is, 0 to 1: `lasts` seconds of it in every `every`, first at `first`. */
export function spell(t: number, first: number, every: number, lasts: number, edge = 2.5): number {
  const at = (t - first) % every;
  return clamp(Math.min(at / edge, (lasts - at) / edge));
}

/** Leaves letting go, one here and one there, and coming down where they were, rocking a little. There is no wind in it. */
export function falling(ctx: Ctx, t: number, room: Room, count: number, colours: ReadonlyArray<readonly [string, string]>, size = 1): void {
  const SECONDS = 14;
  crowd(t, many(count, room), SECONDS, (k, seed, i) => {
    if (hash(seed + 9) < 0.25) return;       // Not every time.
    const s = k * SECONDS, rock = Math.sin(s * 1.5 + i), [colour, rib] = colours[Math.floor(hash(seed + 4) * colours.length)] as readonly [string, string];
    leaf(
      ctx, (0.05 + hash(seed) * 0.9) * room.wide + rock * 20, mix(-40, room.high + 40, k) - rock * rock * 8,
      size * (1 + 0.45 * hash(seed + 2)), rock * 0.4 + hash(seed + 3) * 6, s * 0.8 + i * 2, colour, rib,
    );
  });
}

/** In by the top of the screen and out by the foot of it on one thread, in no hurry, and somewhere else the next time. */
export function descent(ctx: Ctx, t: number, room: Room): void {
  const FIRST = 4, REST = 14, PACE = 80, long = (room.high + 120) / PACE, every = long + 3 + REST;
  if (t < FIRST) return;
  const lap = Math.floor((t - FIRST) / every), s = t - FIRST - lap * every;
  if (s > long + 3) return;
  // Clear of the buttons down the right.
  const X = mix(0.36, 0.76, hash(lap + 2)) * room.wide, x = X + Math.sin(s * 0.7) * 9 + Math.sin(s * 1.9) * 2, y = -40 + (s - Math.sin(s * 0.85) * 0.8) * PACE;
  faint(ctx, 0.75 * (1 - span(s, long + 1, long + 2.8)), () => line(ctx, [X, -20, X + (x - X) * 0.35, y * 0.55, x, y - 8], 1.8, "#ffffff"));
  spider(ctx, x, y, 0.58, s * 0.7);
}

/** The mountain turning over in its sleep, and once more, less, straight after. How far the ground is from where it was, in pixels. */
export function quake(t: number): readonly [x: number, y: number] {
  const FIRST = 3.4, EVERY = 40, at = (t - FIRST) % EVERY;
  const jolt = (s: number, lasts: number): number => (s <= 0 || s >= lasts ? 0 : smooth(clamp(s / 0.15)) * (1 - s / lasts) ** 1.4);
  const much = t < FIRST ? 0 : jolt(at, 1.7) + 0.45 * jolt(at - 2.3, 1);
  return much ? [much * 3.4 * Math.sin(t * 47), much * 2.4 * Math.sin(t * 59 + 1)] : [0, 0];
}

/** Just after the ground has moved: it comes in from one side, thins out, and is gone by the other. The next lot comes back. */
export function smoke(ctx: Ctx, t: number, { wide, high }: Room): void {
  const FIRST = 5, EVERY = 40, LASTS = 20, at = (t - FIRST) % EVERY, way = Math.floor((t - FIRST) / EVERY) % 2 ? -1 : 1;
  if (t < FIRST || at > LASTS) return;
  for (let i = 0; i < 16; i++) {
    const k = (at / LASTS) * 1.5 - hash(i + 2) * 0.5;
    if (k <= 0 || k >= 1) continue;
    const x = mix(-230, wide + 230, k), y = (0.2 + hash(i * 3.1) * 0.32) * high - k * 130 + Math.sin(at * 0.5 + i) * 22, r = mix(110, 210, k) * (0.75 + hash(i + 8) * 0.5);
    put(ctx, way > 0 ? x : wide - x, y, { wide: 1.5 }, () => {
      glow(ctx, 0, 0, r, "150,138,142", 0.31 * hump(k));
      glow(ctx, -r * 0.2, -r * 0.24, r * 0.6, "205,192,190", 0.17 * hump(k));
    });
  }
}

/** Points of light going up: sparks, spores, or dust with the sun on it. */
export function motes(ctx: Ctx, t: number, room: Room, count: number, rgb: string, core: string, seconds: number, climb: number): void {
  crowd(t, many(count, room), seconds, (k, seed) => {
    const x = hash(seed) * room.wide + Math.sin(k * 8 + seed) * 26, y = (0.15 + hash(seed + 1) * 0.8) * room.high - k * climb, r = 1.9 + hash(seed + 2) * 2.4, lit = inOut(k, 0.25);
    glow(ctx, x, y, r * 5, rgb, 0.45 * lit);
    faint(ctx, lit, () => dot(ctx, x, y, r, r, core));
  });
}

/** Long thin drops, each with somewhere it is going to land. It never stops. */
export function rain(ctx: Ctx, t: number, room: Room): void {
  faint(ctx, 0.08, () => { ctx.fillStyle = "#0b2a3a"; ctx.fillRect(0, 0, room.wide, room.high); });
  crowd(t, many(95, room), 0.85, (k, seed) => {
    const near = hash(seed + 5), x = hash(seed) * (room.wide + 90) - 30, ground = mix(0.32, 0.98, near) * room.high, FALL = 0.72;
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

/** It never stops either. */
export function snow(ctx: Ctx, t: number, room: Room): void {
  crowd(t, many(48, room), 11, (k, seed) => {
    const r = mix(3.2, 7.4, hash(seed + 1)), x = hash(seed) * (room.wide + 60) - 50 + Math.sin(k * 7 + seed) * 26 + k * 40, y = mix(-12, room.high + 12, k);
    dot(ctx, x, y, r + 1.1, r + 1.1, "#a9cbe6");
    dot(ctx, x, y, r, r, "#ffffff");
  });
}

/** Seeds on their parachutes, in no hurry, and now and then a stretch of wind with bits of grass in it. */
export function meadow(ctx: Ctx, t: number, room: Room): void {
  crowd(t, many(6, room), 15, (k, seed) => put(ctx, mix(-30, room.wide + 30, k), (0.2 + hash(seed) * 0.6) * room.high + Math.sin(k * 14 + seed) * 32, { turn: Math.sin(k * 14 + seed) * 0.3 }, () => {
    line(ctx, [0, 11, 0, 0], 1.6, "#8a6a2a");
    for (let i = -2; i <= 2; i++) line(ctx, [0, 0, i * 4.6, -9 + Math.abs(i) * 1.8], 1.4, "#ffffff");
    dot(ctx, 0, 12, 1.8, 3, "#7a5520");
  }));
  const much = spell(t, 4, 21, 8, 2);
  if (much > 0) crowd(t, many(8, room), 2.8, (k, seed, i) => faint(ctx, much, () => put(
    ctx, mix(-60, room.wide + 60, k), (0.2 + hash(seed) * 0.6) * room.high + Math.sin(k * 11 + i) * 34, { turn: k * 9 + i, tall: 0.42 },
    () => leaf(ctx, 0, 0, 0.8, 0, k * 14, i % 2 ? "#e2c62a" : "#8fae2a", "#6b7a14"),
  )));
}

const LIGHTS = [[0.3, 0.2, 11], [0.46, 0.28, 7], [0.74, 0.23, 12], [0.66, 0.36, 9], [0.16, 0.33, 8], [0.56, 0.15, 6], [0.6, 0.47, 7], [0.24, 0.55, 6]] as const;
/** Lights going slowly round and about, each about a place of its own, going dim and coming back. */
export function fireflies(ctx: Ctx, t: number, { wide, high }: Room): void {
  for (const [i, [across, down, r]] of LIGHTS.entries()) {
    const s = t * (0.1 + 0.045 * hash(i)), a = i * 2.3, lit = 0.12 + 0.88 * smooth(clamp(0.62 + 0.75 * Math.sin(t * (0.7 + 0.5 * hash(i + 3)) + a)));
    const x = across * wide + Math.sin(s * 1.7 + a) * 92 + Math.sin(s * 3.9 + a * 2) * 26, y = down * high + Math.cos(s * 1.3 + a * 1.4) * 64 + Math.sin(s * 4.7 + a) * 16;
    glow(ctx, x, y, r * 4.2, "255,238,120", 0.55 * lit);
    faint(ctx, 0.25 + 0.75 * lit, () => dot(ctx, x, y, r * 0.93, r, "#fff07a", -0.3));
  }
}

const FOREST = [["#e0913f", "#8e4d1c"], ["#9cc53a", "#53761a"], ["#e7b64a", "#97681c"]] as const;
const GREEN = [["#8fd03a", "#4f8a1c"], ["#6fb52e", "#3f7414"]] as const;
const DEAD = [["#9a5a26", "#5a2f10"], ["#b87333", "#6e3d16"], ["#7d4520", "#45230c"], ["#c98a3e", "#7a4a18"]] as const;

/** The one area whose ground moves. */
export const VOLCANO = 3;
/** In the road's own order. */
export const AIRS: readonly Air[] = [
  /* Forest     */ (ctx, t, room) => { falling(ctx, t, room, 5, FOREST); descent(ctx, t, room); },
  /* Desert     */ (ctx, t, room) => motes(ctx, t, room, 8, "255,226,160", "#ffe9bd", 9, 120),
  /* Volcano    */ (ctx, t, room) => { motes(ctx, t, room, 11, "255,140,30", "#ffd257", 6.5, 420); smoke(ctx, t, room); },
  /* Rainforest */ rain,
  /* Mangrove   */ (ctx, t, room) => falling(ctx, t, room, 4, GREEN),
  /* Savanna    */ meadow,
  /* Cave       */ fireflies,
  /* Tundra     */ snow,
  /* Amber      */ (ctx, t, room) => { motes(ctx, t, room, 4, "255,190,70", "#ffe08a", 11, 170); falling(ctx, t, room, 8, DEAD, 1.35); },
  /* The bloom  */ (ctx, t, room) => motes(ctx, t, room, 14, "255,110,200", "#ffc6e8", 11, 170),
];
