/**
 * THE LITTLE STORIES. One plays at a time, with a good pause after it. Each is a function of how
 * many seconds it has been going, and `seed` is a number of its own every time it is played.
 */
import { bird, emberling, fish, fly, spider } from "./beasts";
import { along, bubble, clamp, dot, eyes, faint, figure, glow, hump, leaf, line, mix, popped, put, smooth, span, splash } from "./kit";
import type { Ctx } from "./kit";

export interface Act {
  name: string;
  seconds: number;
  draw(ctx: Ctx, t: number, seed: number): void;
  /** How far shut the area's own animal has its eyes, when this is something it would notice. */
  shut?(t: number): number;
  /** Not something to be seen every time round. */
  rare?: boolean;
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

/** In by the top of the screen and out by the foot of it, on one thread, in no hurry at all. */
const spinner: Act = {
  name: "spider", seconds: 27,
  draw(ctx, t, seed) {
    // Somewhere else every time, and clear of the buttons down the right.
    const X = mix(340, 650, seed), ease = t - Math.sin(t * 0.85) * 0.8, y = -40 + ease * 80;
    const x = X + Math.sin(t * 0.7) * 9 + Math.sin(t * 1.9) * 2;
    faint(ctx, 0.75 * (1 - span(t, 25.2, 26.9)), () => line(ctx, [X, -20, X + (x - X) * 0.35, y * 0.55, x, y - 8], 1.8, "#ffffff"));
    spider(ctx, { x, y, time: t * 0.7, look: Math.sin(t * 0.6), shut: blinkAt(t, [6, 13, 13.4, 19]), size: 0.58 });
  },
};

/* ------------------------------------------------------------------------- 2 · THE DESERT */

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
    const [x, y] = seed < 0.5 ? [402, 536] : [610, 452];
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

/* ------------------------------------------------------------------------- 6 · THE SAVANNA */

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

/* --------------------------------------------------------------------------- 10 · THE BLOOM */

/** It shuts its eyes for a while. It was not asleep. */
const glare: Act = {
  name: "glare", seconds: 6.5,
  draw(ctx, t) {
    const lit = smooth(span(t, 1.9, 2.8)) * (1 - smooth(span(t, 4.4, 6.3)));
    for (const at of [400, 488]) glow(ctx, at, 538, 52, "255,190,40", 0.65 * lit);
  },
  shut: (t) => smooth(span(t, 0.2, 0.7)) * (1 - span(t, 1.8, 2)),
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

/** In the road's own order. The cave has its lights, the tundra its snow and the amber its leaves, and that is all they need. */
export const ACTS: ReadonlyArray<readonly Act[]> = [
  [spinner], [circling], [cough, lodger], [lunch], [leap, afloat],
  [flock], [], [], [], [glare],
];
