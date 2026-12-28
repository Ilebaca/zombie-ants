/**
 * THE LITTLE STORIES. One plays at a time, with a good pause after it. Each is a function of how
 * many seconds it has been going, and `seed` is a number of its own every time it is played.
 */
import { ant, bat, bird, butterfly, dungBeetle, elephant, emberling, fish, fly, mushroom, spider, tumbleweed } from "./beasts";
import { along, bubble, clamp, dot, eyes, faint, figure, glow, hash, hump, leaf, line, mix, popped, puff, put, smooth, span, splash } from "./kit";
import type { Ctx } from "./kit";
import { firefly, raining } from "./weather";

export interface Act {
  name: string;
  seconds: number;
  draw(ctx: Ctx, t: number, seed: number): void;
  /** How far shut the area's own animal has its eyes, when this is something it would notice. */
  shut?(t: number): number;
  /** Not something to be seen every time round. */
  rare?: boolean;
  /** Whether it could start now, `t` seconds into this area's day. Any time, if it does not say. */
  when?(t: number): boolean;
}

/** The path in front of the first mound, which is as close as anything on foot comes. */
const PATH = 1440;
/** Where the ground shows between what grows and lies on either side: at y 1300 and at y 1500. */
type Gap = readonly [leftTop: number, leftFoot: number, rightTop: number, rightFoot: number];
/** Anything drawn in here comes out from behind the rocks and leaves, not over them. */
function between(ctx: Ctx, [lt, lf, rt, rf]: Gap, draw: () => void): void {
  const at = (top: number, foot: number, y: number): number => top + ((foot - top) * (y - 1300)) / 200;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(at(lt, lf, 1200), 1200);
  ctx.lineTo(at(rt, rf, 1200), 1200);
  ctx.lineTo(at(rt, rf, 1560), 1560);
  ctx.lineTo(at(lt, lf, 1560), 1560);
  ctx.closePath();
  ctx.clip();
  draw();
  ctx.restore();
}
/** Everything to the right of a slanted line, for what is behind a trunk or a leaf on the left. */
function rightOf(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, draw: () => void): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(900, y1); ctx.lineTo(900, y2); ctx.lineTo(x2, y2);
  ctx.closePath();
  ctx.clip();
  draw();
  ctx.restore();
}

/* ------------------------------------------------------------------------- 1 · THE FOREST */

/** Next to nothing, beside anything else in the wood. */
const SMALL = 0.58;
const thread = (ctx: Ctx, pts: readonly number[], alpha = 0.8): void => faint(ctx, alpha, () => line(ctx, pts, 1.8, "#ffffff"));

/** Down on a thread that does not hold; and then, from somewhere else, down on one that does. */
const twoThreads: Act = {
  name: "spider", seconds: 25,
  draw(ctx, t) {
    const A = 640, GROUND = 822, SNAP = 4.5, LAND = SNAP + 0.42;
    if (t < 11.5) {
      const hung = along(t, [[0, -40], [1, 350], [1.5, 350], [2.4, 460], [2.9, 460], [3.5, 545]]);
      const fret = t > 3.7 && t < SNAP ? Math.sin(t * 70) * 1.8 : 0;
      if (t < SNAP) {
        thread(ctx, [A, 0, A + fret, hung - 8]);
        spider(ctx, { x: A + fret, y: hung, legs: "hang", time: t, look: t > 3.8 ? 0 : Math.sin(t * 1.5), size: SMALL });
        // The bit it is hanging from, going.
        if (t > 3.7) for (const side of [-1, 1]) line(ctx, [A + side * 5, hung - 28, A + side * 9, hung - 32], 1.4, "#ffffff");
        return;
      }
      const gone = t - SNAP;
      if (gone < 0.5) {
        const end = mix(500, 60, smooth(gone / 0.5)), curl = Math.sin(gone * 30) * 16;
        thread(ctx, [A, 0, A + curl, end * 0.6, A - curl, end], 0.8 - gone);
      }
      puff(ctx, A, GROUND + 9, t - LAND, "#d9a066", 0.6);
      if (t < LAND) { spider(ctx, { x: A, y: 545 + 277 * (gone / 0.42) ** 2, legs: "kick", time: t, turn: gone * 7, size: SMALL }); return; }
      const down = t - LAND, over = smooth(span(down, 2.3, 2.75));
      if (down < 3.8) {
        const hop = down < 0.45 ? hump(down / 0.45) * 14 : over > 0 && over < 1 ? hump(over) * 15 : 0;
        spider(ctx, {
          x: A - over * 16, y: GROUND - hop, legs: over < 1 ? "kick" : "hang", time: over < 1 ? t * 0.55 : t, turn: Math.PI * (1 - over),
          squash: Math.max(0, 0.9 - down * 7) + hump(span(down, 2.75, 2.95)) * 0.4, shut: down < 0.9 ? 1 : 0, look: Math.sin(down * 5) * 0.8, size: SMALL,
        });
        // Seeing stars.
        if (down > 0.4 && down < 2.2) for (let i = 0; i < 3; i++) {
          const a = down * 4 + i * 2.1;
          dot(ctx, A + Math.cos(a) * 18, GROUND - 22 + Math.sin(a) * 5, 2.6, 2.6, "#ffe36a");
        }
        return;
      }
      // Off, before anybody saw.
      const run = down - 3.8;
      rightOf(ctx, 200, 700, 178, 900, () => spider(ctx, { x: A - 16 - run * run * 50 - run * 80, y: GROUND + Math.abs(Math.sin(run * 24)) * -2, legs: "run", time: t, look: -0.9, size: SMALL }));
      return;
    }
    const s = t - 13.5, B = 400, LOW = 858;
    if (s < 0) return;
    const at = along(s, [[0, -40], [3.6, LOW - 26], [4.2, LOW - 34], [4.9, LOW]]);
    if (s < 5) thread(ctx, [B, 0, B + Math.sin(s * 1.6) * 3, at - 8]);
    else thread(ctx, [B, 0, B + Math.sin(s * 9) * 10, mix(LOW, 60, smooth(span(s, 5, 6)))], 0.8 * (1 - span(s, 5, 6)));
    const cheer = s > 5.2 && s < 7 ? hump(((s - 5.2) % 0.6) / 0.6) * 13 : 0, leave = Math.max(0, s - 8.2);
    rightOf(ctx, 190, 700, 178, 950, () => spider(ctx, {
      x: B - leave * 95, y: at - cheer, legs: leave > 0 ? "run" : "hang", time: leave > 0 ? t * 0.5 : t, look: leave > 0 ? -0.9 : s > 5 ? 0 : Math.sin(s),
      squash: hump(span(s, 4.85, 5.1)) * 0.4, wave: span(s, 7, 7.2) * (1 - span(s, 8, 8.2)), shut: s > 5.2 && s < 7 ? 1 : 0, size: SMALL,
    }));
  },
};

const LEAF = [["#e0913f", "#8e4d1c"], ["#c96f2b", "#7c3b14"], ["#9cc53a", "#53761a"], ["#e7b64a", "#97681c"]] as const;
/** The wind gets up for a moment, and takes some of the forest with it. */
const gust: Act = {
  name: "gust", seconds: 5,
  draw(ctx, t, seed) {
    for (let i = 0; i < 9; i++) {
      const s = t - hash(i + seed) * 1.6, k = s / 2.7;
      if (k < 0 || k > 1) continue;
      const [colour, rib] = LEAF[i % 4] as (typeof LEAF)[number], loop = smooth(span(k, 0.35, 0.65)) * Math.PI * 2, high = 420 + hash(i + seed * 3) * 800;
      leaf(ctx, mix(-60, 920, k) - Math.sin(loop) * 70, high + k * 130 - (1 - Math.cos(loop)) * 45, 1.1 + hash(i) * 0.5, s * 3 + i, s * 6 + i, colour, rib);
    }
  },
};

/** An ant with a leaf is an ant with a sail. */
const sail: Act = {
  name: "sail", seconds: 14.5,
  draw(ctx, t) {
    const x = along(t, [[0, 20], [5, 400], [5.6, 408], [7.4, 300], [8.4, 292], [13.8, 750]]), up = hump(span(t, 5.7, 7.6)) * 74, blow = hump(span(t, 5.4, 7.7));
    between(ctx, [95, 178, 745, 640], () => {
      ant(ctx, {
        x, y: PATH - up, size: 1.25, step: t > 5 && t < 8.6 ? (up > 4 ? t * 90 : 0) : x, turn: -blow * 0.35 + Math.sin(t * 9) * 0.1 * blow,
        carry: () => put(ctx, 8, -30, { turn: -0.9 - blow * 0.5 + Math.sin(t * 7) * 0.05 }, () => leaf(ctx, 22, 0, 1.55, 0, 0.35, "#8fc53a", "#4f7a1c")),
      });
      puff(ctx, x, PATH, t - 7.6, "#d9a066", 0.8);
    });
    if (blow > 0) wind(ctx, t, blow, 1330, -1);
  },
};
/** The wind itself: a few lines, going one way or the other. */
function wind(ctx: Ctx, t: number, alpha: number, y: number, way: number): void {
  for (let i = 0; i < 4; i++) {
    const k = (t * 0.9 + hash(i)) % 1, x = way > 0 ? mix(-100, 900, k) : mix(900, -100, k), h = y + i * 38;
    faint(ctx, 0.55 * alpha * hump(k), () => line(ctx, [x, h, x + way * 60, h - 9, x + way * 130, h], 3, "#fff6e0"));
  }
}

/* ------------------------------------------------------------------------- 2 · THE DESERT */

const SANDS: Gap = [120, 290, 730, 620];
const weed: Act = {
  name: "tumbleweed", seconds: 11,
  draw(ctx, t) {
    // Blown in, forgotten about, and remembered.
    const x = along(t, [[0, 850], [3.4, 430], [4.4, 446], [5.2, 436], [6, 440]]) - Math.max(0, t - 6.6) ** 2 * 60, rolling = t < 3.4 || t > 6.6;
    const hop = rolling ? Math.abs(Math.sin(x / 42)) * (t < 3.4 ? 26 * (1 - span(t, 1.8, 3.4)) : 30) : 0;
    between(ctx, SANDS, () => {
      faint(ctx, 0.22, () => dot(ctx, x, PATH + 2, 30 - hop * 0.3, 6, "#5a2a10"));
      tumbleweed(ctx, x, PATH - 30 - hop, 31, x / 31);
    });
    wind(ctx, t, t < 3 ? 1 - span(t, 2, 3) : span(t, 6, 6.6) * (1 - span(t, 9.4, 10.6)), 1320, -1);
  },
};

/** The wind turning round on itself, and wandering off to look for something to pick up. */
const whirl: Act = {
  name: "whirl", seconds: 13,
  draw(ctx, t) {
    const X = along(t, [[0, 640], [4, 470], [7, 520], [13, 170]]), FOOT = along(t, [[0, 1040], [5, 1000], [9, 1090], [13, 1060]]), much = inside(t, 13, 2.2), HIGH = 118;
    dot(ctx, X, FOOT + 2, 26 * much, 5 * much, "rgba(120,60,20,.22)");
    for (let i = 0; i < 12; i++) {
      const up = i / 11, wide = (7 + 34 * up ** 1.3) * much, x = X + Math.sin(t * 2.6 - up * 3.2) * 13 * up, y = FOOT - HIGH * up * smooth(clamp(much * 1.2)), a = -t * 11 + i * 1.9;
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(0.1, wide), Math.max(0.1, wide * 0.27), 0, a, a + 4.1);
      ctx.lineCap = "round"; ctx.lineWidth = 4.2; ctx.strokeStyle = i % 2 ? "#ffe3b3" : "#d98f4e";
      faint(ctx, 0.85 * much * (1 - up * 0.45), () => ctx.stroke());
    }
    // What it has found so far.
    for (let i = 0; i < 5; i++) {
      const a = t * (4.5 + i * 0.6) + i * 1.7, up = 0.25 + 0.16 * i, wide = (20 + 42 * up) * much;
      faint(ctx, much, () => put(ctx, X + Math.cos(a) * wide, FOOT - HIGH * up + Math.sin(a) * wide * 0.27, { turn: a * 1.4 }, () => line(ctx, [-6, 0, 0, -2, 6, 1], 2.4, "#8a4a1c")));
    }
  },
};

const circling: Act = {
  name: "birds", seconds: 14,
  draw(ctx, t) {
    faint(ctx, inside(t, 14, 1.6), () => {
      for (let i = 0; i < 2; i++) {
        const a = t * 0.6 + i * 2.6, x = 545 + Math.cos(a) * (95 - i * 28), y = 320 + Math.sin(a) * 24 + i * 16;
        // Mostly they only lean on the air.
        bird(ctx, x, y, 0.75 - i * 0.12, Math.sin(t * 0.7 + i * 2) > 0.6 ? t * 9 : 0.7, "#8a4a3c");
      }
    });
  },
};
const inside = (t: number, seconds: number, edge: number): number => Math.min(1, t / edge, (seconds - t) / edge);

/* ------------------------------------------------------------------------ 3 · THE VOLCANO */

/** The mountain coughs, and what it coughs up comes down in the lake. */
const cough: Act = {
  name: "cough", seconds: 5,
  draw(ctx, t) {
    for (const [late, fromX, toX, toY, size] of [[0.2, 690, 600, 442, 1], [0.7, 690, 420, 478, 0.75]] as const) {
      const k = (t - late) / 1.9;
      if (k >= 0 && k < 1) {
        const x = mix(fromX, toX, k), y = mix(130, toY, k * k) - 60 * Math.sin(k * Math.PI);
        for (let i = 1; i < 5; i++) { const b = Math.max(0, k - i * 0.025); faint(ctx, 0.5 - i * 0.1, () => dot(ctx, mix(fromX, toX, b), mix(130, toY, b * b) - 60 * Math.sin(b * Math.PI), 8 * size, 8 * size, "#ffb02e")); }
        put(ctx, x, y, { turn: t * 6, size }, () => { figure(ctx, (pen) => pen.dot(0, 0, 11, 9, "#4a4148"), 2.2); dot(ctx, 2, 2, 5, 3, "#ff7a1f"); });
      }
      splash(ctx, toX, toY, t - late - 1.9, "#ffd257", 0.9 * size);
    }
  },
};

const lodger: Act = {
  name: "emberling", seconds: 9,
  draw(ctx, t, seed) {
    const [x, y] = seed < 0.5 ? [398, 548] : [610, 452];
    const up = along(t, [[0.8, 0], [1.3, 0.45], [2.4, 0.45], [2.8, 1], [6.8, 1], [7.1, 1.12], [7.4, 0]]);
    faint(ctx, 0.5 * clamp(up * 2), () => dot(ctx, x, y, 36, 8, "#ffd257"));
    emberling(ctx, x, y, up, along(t, [[1.4, 0], [1.6, -1], [2, -1], [2.2, 1], [3.2, 1], [3.5, -1], [4.6, -1], [4.9, 0]]), blinkAt(t, [2.6, 5.4, 5.8]));
    splash(ctx, x, y, t - 7.35, "#ffd257", 0.7);
    for (let i = 0; i < 2; i++) { const k = span(t, 7.8 + i * 0.4, 8.3 + i * 0.4); if (k > 0 && k < 1) dot(ctx, x - 6 + i * 12, y - 2, 7 * hump(k), 5 * hump(k), "#ffd257"); }
  },
};
/** Shut for a moment at each of these. */
export const blinkAt = (t: number, times: readonly number[]): number => Math.max(0, ...times.map((at) => Math.min(1, hump((t - at) / 0.2) * 1.5)));

/* ---------------------------------------------------------------------- 4 · THE RAINFOREST */

const MOUTH = { x: 322, y: 645 };
const lunch: Act = {
  name: "frog", seconds: 12.5,
  draw(ctx, t) {
    const loop = (s: number): [number, number] => [455 + Math.sin(s * 2.1) * 52 + Math.sin(s * 5.3) * 10, 520 + Math.sin(s * 3.3) * 34 + Math.cos(s * 6.1) * 8];
    const come = smooth(span(t, 0, 1.8)), MISS = 4, HIT = 8.6;
    let [x, y] = loop(t);
    x = mix(900, x, come); y = mix(380, y, come);
    // It sees the first one coming, and says so.
    const dodge = hump(span(t, MISS - 0.05, MISS + 1.1));
    y -= dodge * 90; x += dodge * 24;
    const jeer = t > 5.4 && t < 6.6 ? Math.sin((t - 5.4) * 21) * 13 : 0;
    x += jeer;
    const [hx, hy] = loop(HIT + 0.09), out = (from: number): number => (t < from || t > from + 0.42 ? 0 : t < from + 0.09 ? (t - from) / 0.09 : t < from + 0.16 ? 1 : 1 - (t - from - 0.16) / 0.26);
    const first = out(MISS), second = out(HIT), [mx, my] = loop(MISS + 0.09);
    const reach = Math.max(first, second), tip = second > 0 ? [mix(MOUTH.x, hx, second), mix(MOUTH.y, hy, second)] as const : [mix(MOUTH.x, mx, first), mix(MOUTH.y, my, first)] as const;
    if (reach > 0) {
      dot(ctx, MOUTH.x, MOUTH.y, 17, 8, "#5a1022", -0.1);
      figure(ctx, (pen) => { pen.line([MOUTH.x, MOUTH.y, tip[0], tip[1]], 6, "#ff7f9f"); pen.dot(tip[0], tip[1], 8, 7, "#ff7f9f"); }, 1.8);
    }
    if (t < HIT + 0.09) fly(ctx, x, y, t); else if (second > 0) fly(ctx, tip[0], tip[1], 0);
    // And that is that.
    const k = span(t, 10.4, 11.6);
    if (k > 0 && k < 1) bubble(ctx, MOUTH.x + 50 + k * 34, MOUTH.y - 8 - k * 90, 4 + k * 7);
    popped(ctx, MOUTH.x + 84, MOUTH.y - 98, 11, t - 11.6);
  },
  shut: (t) => Math.max(blinkAt(t, [4.5, 4.9]), t > 9.1 && t < 9.9 ? 1 : 0),
};

const visitor: Act = {
  name: "butterfly", seconds: 14,
  when: (t) => !raining(t) && !raining(t + 14),
  draw(ctx, t) {
    const x = along(t, [[0, 900], [4.6, 216], [8.6, 216], [13.6, -60]]), rest = t > 4.6 && t < 8.6, wander = rest ? 0 : 1;
    const y = along(t, [[0, 1010], [2.2, 1130], [4.6, 1335], [8.6, 1335], [11, 1150], [13.6, 980]]) + Math.sin(t * 5) * 16 * wander * Math.min(1, Math.abs(t - 4.6) * 2, Math.abs(t - 8.6) * 2);
    butterfly(ctx, x, y, 1.35, rest ? 0.25 : Math.sin(t * 2) * 0.3 - 0.3, rest ? 0.55 + Math.sin(t * 2.2) * 0.4 : 0.55 + Math.sin(t * 17) * 0.45, "#2f7de8", "#8fd0ff");
  },
};

/* ------------------------------------------------------------------------ 5 · THE MANGROVE */

/** A neat one. And then one more, for the view. Out of the open water and back into it, clear of every root. */
const leap: Act = {
  name: "fish", seconds: 7, rare: true,
  draw(ctx, t) {
    const jump = (from: number, long: number, x1: number, x2: number, y: number, high: number, flop: boolean): void => {
      const k = (t - from) / long;
      splash(ctx, x1, y, t - from, "#dffbff", flop ? 0.7 : 0.5);
      splash(ctx, x2, y, t - from - long, "#dffbff", flop ? 1 : 0.5);
      if (k <= 0 || k >= 1) return;
      const way = Math.sign(x2 - x1), tilt = flop ? mix(-1, 0.1, smooth(k)) + Math.max(0, k - 0.6) * -1.2 : Math.atan2(-(1 - 2 * k) * 2.4, 1);
      put(ctx, mix(x1, x2, k), y - 4 * high * k * (1 - k), { wide: way }, () => fish(ctx, 0, 0, flop ? 0.85 : 0.72, tilt, Math.sin(t * (flop ? 34 : 16))));
    };
    jump(0.5, 0.95, 590, 672, 484, 50, false);
    jump(3.2, 1.1, 660, 602, 486, 62, true);
  },
};

/** Down on to the water, and away on it. */
const afloat: Act = {
  name: "afloat", seconds: 14,
  draw(ctx, t) {
    const LAND = 4, s = t - LAND, k = clamp(t / LAND), sway1 = Math.sin(t * 2.1) * 34 * (1 - k * 0.6);
    splash(ctx, 640, 462, s, "#dffbff", 0.45);
    if (s < 0) { leaf(ctx, 640 + sway1 - Math.sin(LAND * 2.1) * 13.6, mix(-30, 460, k), 1.05, Math.cos(t * 2.1) * 0.5, t * 1.6, "#9ad63c", "#4f8a1c"); return; }
    const x = 640 - 7 * s, y = 462 + 1.4 * s + Math.sin(t * 1.7) * 1.2, gone = 1 - span(t, 12, 13.8);
    faint(ctx, 0.25 * gone, () => dot(ctx, x + 2, y + 7, 17, 4, "#0b4a50"));
    faint(ctx, gone, () => put(ctx, x, y, { turn: Math.sin(t * 1.3) * 0.08, tall: 0.55 }, () => leaf(ctx, 0, 0, 1.05, s * 0.12, 0, "#9ad63c", "#4f8a1c")));
  },
};

const blowing: Act = {
  name: "bubbles", seconds: 9,
  draw(ctx, t) {
    const X = 283, Y = 672;
    for (let i = 0; i < 6; i++) {
      const s = t - 0.4 - i * 0.55, long = 1.7 + hash(i) * 1.1;
      if (s > 0 && s < long) bubble(ctx, X + (hash(i + 5) - 0.4) * 60 * span(s, 0, long) + Math.sin(s * 4 + i) * 6, Y - s * 62, (5 + hash(i + 2) * 6) * span(s, 0, 0.5));
      popped(ctx, X + (hash(i + 5) - 0.4) * 60 + Math.sin(long * 4 + i) * 6, Y - long * 62, 8, s - long);
    }
    // The big one.
    const s = t - 4.2;
    if (s > 0 && s < 3) bubble(ctx, X, Y - 8 - 22 * span(s, 0, 2.4) + (s > 2.4 ? Math.sin(s * 40) : 0), 6 + 26 * smooth(span(s, 0, 2.4)));
    popped(ctx, X, Y - 30, 34, t - 7.2);
  },
  shut: (t) => (t > 7.2 && t < 7.75 ? 1 : 0),
};

/* ------------------------------------------------------------------------- 6 · THE SAVANNA */

const HAZE = "#7d76a6";
/** A long way off, somebody's family goes by. The little one was looking at something. */
const herd: Act = {
  name: "elephants", seconds: 28.5,
  draw(ctx, t) {
    rightOf(ctx, 262, 380, 330, 560, () => {
      const lead = 170 + t * 27, late = along(t, [[0, 120], [8, 330], [12.5, 338], [16.6, 540], [28.4, 930]]);
      ant0(ctx, lead + 62, 0.72); ant0(ctx, lead, 0.6);
      elephant(ctx, { x: late, y: 452, size: 0.34, step: t > 8 && t < 12.5 ? 0 : late * 2, colour: HAZE, trunk: t > 9 && t < 12 ? 0.5 + Math.sin(t * 5) * 0.5 : 0 });
    });
    function ant0(c: Ctx, x: number, size: number): void { elephant(c, { x, y: 450, size, step: x, colour: HAZE }); }
  },
};

const flock: Act = {
  name: "flock", seconds: 13,
  draw(ctx, t) {
    // Out from behind the tree.
    rightOf(ctx, 222, 200, 262, 380, () => { for (let i = 0; i < 6; i++) {
      const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
      // The last one always has something else on its mind.
      const behind = i === 5 ? along(t, [[0, 0], [4, 90], [6, 110], [9, 0]]) : 0, hurry = i === 5 && t > 6 && t < 9;
      bird(ctx, -120 + t * 84 - row * 30 - behind, 330 - t * 3 + row * side * 14 + Math.sin(t * 1.3 + i) * 4 + behind * 0.25, 0.62, t * (hurry ? 21 : 9) + i, "#4c5478");
    } });
  },
};

/* ---------------------------------------------------------------------------- 7 · THE CAVE */

const nightShift: Act = {
  name: "bats", seconds: 7,
  draw(ctx, t) {
    for (let i = 0; i < 3; i++) {
      const s = t - i * 0.55;
      if (s < 0) continue;
      const roll = i === 2 ? smooth(span(s, 1.7, 2.9)) : 0, x = -70 + s * 205 - Math.sin(roll * Math.PI * 2) * 55;
      const y = 400 - s * 16 + Math.sin(s * 3 + i) * 22 + i * 14 + (1 - Math.cos(roll * Math.PI * 2)) * 34;
      bat(ctx, x, y, i === 2 ? 0.72 : 1, s * (i === 2 ? 26 : 19), Math.sin(s * 3) * 0.12 + roll * Math.PI * 2);
    }
  },
};

/** What a firefly would do about a bubble. */
const curious: Act = {
  name: "bubble", seconds: 11,
  draw(ctx, t) {
    const grow = smooth(span(t, 0.6, 2.2)), rise = Math.max(0, t - 2.4), X = 318 + Math.sin(rise * 1.7) * 9, Y = 694 - rise * 34, POP = 7.6;
    if (t > 0.6 && t < POP) bubble(ctx, X, Y, 4 + 17 * grow);
    const [px, py] = [318 + Math.sin(5.2 * 1.7) * 9, 694 - 5.2 * 34];
    popped(ctx, px, py, 21, t - POP);
    const near = smooth(span(t, 3.4, 6.6)), off = smooth(span(t, POP + 0.1, 10.8)), jolt = hump(span(t, POP, POP + 0.5));
    const x = mix(mix(560, X + 27, near) + Math.sin(t * 2.4) * 16 * (1 - near), 700, off), y = mix(mix(430, Y - 8, near) + Math.cos(t * 1.9) * 14 * (1 - near), 330, off) - jolt * 40;
    const seen = inside(t, 11, 0.8);
    faint(ctx, seen, () => firefly(ctx, x, y, 7, 1));
  },
  shut: (t) => blinkAt(t, [7.65, 8]),
};

/* -------------------------------------------------------------------------- 8 · THE TUNDRA */

/** Longer and longer, and then one drip too many. */
const icicle: Act = {
  name: "icicle", seconds: 9.5,
  draw(ctx, t) {
    const X = 275, LEDGE = 349, SNOW = 516, OFF = 6.6, long = 58 * smooth(span(t, 0.2, 4.6)), fall = t - OFF, LAND = Math.sqrt((SNOW - LEDGE - 58) / 700);
    const spike = (x: number, y: number, turn: number): void => put(ctx, x, y, { turn, size: long / 58 }, () => {
      const blade = (wide: number, tip: number, colour: string): void => {
        ctx.beginPath(); ctx.moveTo(-wide, 0); ctx.quadraticCurveTo(0, 5, wide, 0); ctx.lineTo(1, tip); ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
      };
      blade(10, 58, "#6fbdf0"); blade(5, 44, "#d3f1ff");
    });
    if (fall < LAND) spike(X, LEDGE + (fall > 0 ? fall * fall * 700 : 0), t > 5.4 && fall < 0 ? Math.sin(t * 46) * 0.05 : 0);
    for (const at of [2.6, 4.2, 5.3]) {
      const s = t - at, y = LEDGE + 58 * smooth(span(at, 0.2, 4.6)) + s * s * 700;
      if (s > 0 && y < SNOW) line(ctx, [X + 1, y, X + 1, y - 7], 3, "#a9e0ff");
    }
    puff(ctx, X, SNOW, fall - LAND, "#ffffff");
    const s = fall - LAND;
    if (s > 0) for (let i = 0; i < 7; i++) {
      const a = (i / 6 - 0.5) * 2.1, far = Math.min(s, 0.6), x = X + Math.sin(a) * 85 * far, y = Math.min(SNOW + hash(i) * 8, SNOW - Math.cos(a) * (190 + 60 * hash(i + 4)) * s + 520 * s * s);
      faint(ctx, 1 - span(s, 1.4, 2.6), () => put(ctx, x, y, { turn: i + far * 9, size: 0.7 + hash(i + 2) * 0.6 }, () => {
        ctx.beginPath(); ctx.moveTo(-6, 3); ctx.lineTo(1, -7); ctx.lineTo(6, 4); ctx.closePath(); ctx.fillStyle = i % 2 ? "#6fbdf0" : "#c4ebff"; ctx.fill();
      }));
    }
  },
};

/** Snow off a branch, on to whoever is underneath. It makes a good hat until it starts to melt. */
const hat: Act = {
  name: "hat", seconds: 10,
  draw(ctx, t) {
    const LAND = 0.9, SLIDE = 5.2, OFF = 7, HEAD = 619, GROUND = 762;
    const slip = smooth(span(t, SLIDE, OFF)), drop = Math.max(0, t - OFF), down = HEAD + 58 * slip + drop * drop * 900;
    const y = t < LAND ? mix(-60, HEAD, (t / LAND) ** 2) : down, x = 313 + 15 * slip + drop * 30, squash = hump(span(t, LAND, LAND + 0.3)) * 0.35;
    if (y < GROUND) put(ctx, x, y, { turn: slip * 0.42, wide: 1 + squash, tall: 1 - squash }, () => {
      figure(ctx, (pen) => { pen.dot(0, -4, 27, 11, "#ffffff"); pen.dot(-7, -13, 15, 11, "#ffffff"); pen.dot(9, -11, 13, 9, "#ffffff"); }, 2.4);
      dot(ctx, 4, 0, 19, 5, "#cfe0f7");
    });
    puff(ctx, 313, HEAD, t - LAND, "#ffffff", 1.1);
    puff(ctx, x, GROUND, t - OFF - Math.sqrt((GROUND - HEAD - 58) / 900), "#ffffff", 1.2);
  },
  // It shuts them when it lands, thinks about it, and shuts them again as it all comes down.
  shut: (t) => Math.max(span(t, 0.85, 0.9) * (1 - span(t, 1.7, 1.85)), blinkAt(t, [2.5, 2.9, 8.1, 8.5]), span(t, 5.7, 5.9) * (1 - span(t, 7.3, 7.5))),
};

/* --------------------------------------------------------------------------- 9 · THE AMBER */

const RESIN: Gap = [100, 190, 760, 705];
const nugget = (ctx: Ctx, x: number, y: number, r: number, turn: number): void => put(ctx, x, y, { turn, size: r / 24 }, () => {
  figure(ctx, (pen) => pen.dot(0, 0, 24, 24, "#ffab1f"), 2.6);
  dot(ctx, 5, 6, 15, 13, "#e67e0a", 0.4); dot(ctx, -8, -9, 8, 5, "#ffe08a", -0.7); dot(ctx, 9, -3, 3, 3, "#7a3c0c");
});
/** It is a very good ball. It is not a very clever ball. */
const roller: Act = {
  name: "beetle", seconds: 15.5,
  draw(ctx, t) {
    const ball = along(t, [[0, 100], [5, 470], [7.4, 474], [8.2, 480]]) - Math.max(0, t - 8.2) ** 2 * 46;
    const chase = t - 9.4, beetle = t < 8.2 ? along(t, [[0, 45], [5, 415], [5.6, 408]]) : chase < 0 ? 408 : 408 - chase * chase * 34;
    // It comes back over the top of whoever was pushing it.
    const over = hump(span(ball, 452, 362)) * 34, flat = t > 8.5 && ball < 455 && ball > 330;
    between(ctx, RESIN, () => {
      const back = t < 5.4 ? 1 : 0;
      if (chase < 0) dungBeetle(ctx, { x: beetle, y: PATH, size: 1.2, step: t < 5 ? beetle : t * 8, push: back, wipe: Number(t > 5.8 && t < 7.8), turn: flat ? 0.25 : 0 });
      else dungBeetle(ctx, { x: beetle, y: PATH - Math.abs(Math.sin(chase * 14)) * 5, way: -1, size: 1.2, step: beetle * 2.4 });
      nugget(ctx, ball, PATH - 26 - over, 26, ball / 26);
      if (t > 8.7 && t < 9.4) for (let i = 0; i < 3; i++) line(ctx, [408 + (i - 1) * 13, PATH - 50, 408 + (i - 1) * 19, PATH - 64], 2.6, "#fff0c0");
    });
  },
};

/** One each. One has been ambitious. */
const porters: Act = {
  name: "porters", seconds: 18.6,
  draw(ctx, t) {
    between(ctx, RESIN, () => {
      for (let i = 0; i < 4; i++) {
        const last = i === 3, x = last ? along(t, [[2.6, 40], [7, 205], [8.4, 205], [18.4, 870]]) : 150 + t * 50 - i * 74 - 60, tip = last ? Math.sin(t * 3.2) * 0.13 + hump(span(t, 7, 8.4)) * 0.3 : 0;
        const r = last ? 21 : 8;
        ant(ctx, { x, y: PATH + (i % 2) * 5, size: 1.2, step: last && t > 7 && t < 8.4 ? 0 : x, turn: tip * 0.4, carry: () => nugget(ctx, 4 + tip * 16, -25 - r, r, tip) });
      }
    });
  },
};

/* --------------------------------------------------------------------------- 10 · THE BLOOM */

const BLOOM: Gap = [80, 195, 800, 715];
/** Three of them, not quite awake, and one with a tickle. */
const parade: Act = {
  name: "sneeze", seconds: 24,
  draw(ctx, t) {
    const STOP = 8, AH = 9.6;
    between(ctx, BLOOM, () => {
      for (let i = 0; i < 3; i++) {
        const mine = i === 1, held = mine || i === 2 ? Math.max(0, Math.min(t, 12) - STOP) : 0;
        const x = 60 + (t - held) * 46 - i * 82, sway = Math.sin(t * 2.4 + i) * 0.09;
        const drawn = mine ? smooth(span(t, STOP + 0.3, AH)) * -0.3 + hump(span(t, AH, AH + 0.35)) * 0.55 : 0;
        const pop = mine && t > AH && t < 13.4 ? span(t, 12.2, 13.4) : 1;
        ant(ctx, { x, y: PATH + i * 3, size: 1.22, colour: "#6b3358", step: held > 0 && t < 12 ? 0 : x, turn: sway + drawn, sprout: pop });
        if (mine && t > AH) {
          for (let n = 0; n < 12; n++) {
            const s = t - AH, far = 1 - Math.exp(-s * 2.4), a = -0.5 - hash(n) * 1.5;
            faint(ctx, 1 - span(s, 1.2, 3.2), () => { const px = x + 14 + Math.cos(a) * 90 * far * (0.4 + hash(n + 3)), py = PATH - 52 + Math.sin(a) * 70 * far * (0.4 + hash(n + 7)) - s * 9; glow(ctx, px, py, 13, "255,120,200", 0.5); dot(ctx, px, py, 3.2, 3.2, "#ffc2e6"); });
          }
        }
        // The hat it was wearing, on its way down.
        if (mine && t > AH && t < 13) {
          const s = t - AH, k = Math.min(1, s / 0.8);
          faint(ctx, 1 - span(s, 2.4, 3.2), () => mushroom(ctx, x + 14 + k * 62, PATH - 34 + 34 * k - hump(k) * 74, 0.75, k * 5));
        }
      }
    });
  },
};

/** Past the big one, on tiptoe. */
const tiptoe: Act = {
  name: "tiptoe", seconds: 13,
  draw(ctx, t) {
    const Y = 838, x = along(t, [[0, 140], [1.4, 300], [2.2, 300], [3.6, 395], [6.2, 400]]) + Math.max(0, t - 7) * 150, still = (t > 1.4 && t < 2.2) || (t > 3.6 && t < 7);
    rightOf(ctx, 200, 760, 215, 900, () => {
      faint(ctx, 1 - span(x, 700, 760), () => ant(ctx, { x, y: Y - (t > 6.6 && t < 7 ? hump(span(t, 6.6, 7)) * 26 : 0), size: 1.15, colour: "#6b3358", step: still ? 0 : x * (t > 7 ? 2 : 0.8), turn: t > 7 ? -0.08 : 0 }));
      if (t > 4.4 && t < 6.6) { const k = (t * 0.9) % 1; dot(ctx, x + 30 + k * 5, Y - 44 + k * 14, 3, 4.6 * (1 - k * 0.3), "#bfe6ff"); }
    });
    // It has been awake the whole time.
    const lit = smooth(span(t, 4, 4.8)) * (1 - span(t, 8.6, 9.8));
    for (const at of [400, 488]) glow(ctx, at, 538, 52, "255,190,40", 0.65 * lit);
  },
  shut: (t) => (t > 2.6 && t < 3.9 ? 1 : 0),
};

/* ------------------------------------------------------------------------------- ANYWHERE */

/** Somebody lives in there. `x`, `y` and the two radii are the mouth of a mound nobody has reached. */
export const lookOut = (x: number, y: number, rx: number, ry: number): Act => ({
  name: "somebody home", seconds: 7,
  draw(ctx, t) {
    const up = along(t, [[0.3, 0], [0.9, 1], [5.6, 1], [5.9, 0]]), look = along(t, [[1.4, 0], [1.7, -1], [2.7, -1], [3, 1], [4.2, 1], [4.4, 0]]);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, rx - 2, ry - 1, 0, 0, Math.PI * 2);
    ctx.clip();
    eyes(ctx, x + look * rx * 0.24, y + (1 - up) * ry * 2.4 + 1, rx * 0.24, ry * 0.52, look, blinkAt(t, [1.2, 3.6, 4.9, 5.2]), "#ffe98a");
    ctx.restore();
  },
});

/** In the road's own order. */
export const ACTS: ReadonlyArray<readonly Act[]> = [
  [twoThreads, gust, sail], [weed, whirl, circling], [cough, lodger], [lunch, visitor], [leap, afloat, blowing],
  [herd, flock], [nightShift, curious], [icicle, hat], [roller, porters], [parade, tiptoe],
];
