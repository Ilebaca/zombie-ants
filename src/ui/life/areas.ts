/** What goes on in each area, in the road's own order: the air, the stories, and whose eyes blink. */
import { ACTS, lookOut } from "./acts";
import type { Act } from "./acts";
import { INK, clamp, hash, hump, line, put } from "./kit";
import type { Ctx } from "./kit";
import { blowing, boiling, breathing, drips, embers, falling, fireflies, glints, motes, rain, ripples, rising, seeds, smoke, snow, sway, wind } from "./weather";
import type { Clump } from "./weather";

type Eye = readonly [x: number, y: number, rx: number, ry: number];
export interface Area {
  acts: readonly Act[];
  /** The painting itself, moved about. Under everything. */
  ground?(ctx: Ctx, t: number, picture: HTMLImageElement): void;
  /** What is in the air, over everything. */
  air(ctx: Ctx, t: number): void;
  eyes: readonly [Eye, Eye];
  lid: string;
}

const GRASS: readonly Clump[] = [[0, 205, 690, 965], [0, 155, 1055, 1310], [690, 842, 455, 612], [715, 842, 960, 1125], [305, 428, 690, 806]];
const FOREST = [["#e0913f", "#8e4d1c"], ["#9cc53a", "#53761a"], ["#e7b64a", "#97681c"]] as const;
const DEAD = [["#9a5a26", "#5a2f10"], ["#b87333", "#6e3d16"], ["#7d4520", "#45230c"], ["#c98a3e", "#7a4a18"]] as const;

const ALL: ReadonlyArray<Omit<Area, "acts">> = [
  { eyes: [[297, 650, 16, 19], [337, 650, 13, 17]], lid: "#8b87a8", air: (ctx, t) => falling(ctx, t, 3, 11, FOREST) },
  { eyes: [[247, 650, 14, 19], [280, 650, 12, 17]], lid: "#ff5a0a", 
    // The way the tumbleweed goes: in from the right.
    air: (ctx, t) => put(ctx, 842, 0, { wide: -1 }, () => wind(ctx, t, blowing(t), "sand")) },
  {
    eyes: [[259, 634, 16, 21], [318, 635, 14, 19]], lid: "#3a3236",
    air: (ctx, t) => { boiling(ctx, t, [[540, 388], [600, 440], [425, 420], [420, 524]]); embers(ctx, t); smoke(ctx, t); },
  },
  {
    eyes: [[291, 603, 20, 22], [359, 600, 13, 20]], lid: "#6cc90a",
    air: (ctx, t) => { drips(ctx, t, [[158, 560, 860], [138, 995, 1190], [742, 860, 1010]]); rain(ctx, t); },
  },
  {
    eyes: [[256, 628, 13, 18], [309, 631, 14, 19]], lid: "#e8481a",
    air: (ctx, t) => { ripples(ctx, t, [[600, 415], [645, 470], [545, 520], [270, 1470]]); rising(ctx, t, [[600, 455], [535, 500]]); falling(ctx, t, 1, 16, [["#8fd03a", "#4f8a1c"]]); },
  },
  {
    eyes: [[274, 667, 17, 21], [311, 667, 14, 18]], lid: "#f5a81a",
    ground: (ctx, t, picture) => sway(ctx, t, blowing(t), picture, GRASS),
    air: (ctx, t) => { seeds(ctx, t); wind(ctx, t, blowing(t)); },
  },
  {
    eyes: [[272, 674, 13.5, 15.5], [321, 668, 11, 13]], lid: "#ffb3b5",
    air: (ctx, t) => { ripples(ctx, t, [[60, 690], [70, 1010], [60, 1390]]); glints(ctx, t, [[790, 380, 24], [705, 480, 16], [600, 760, 13], [165, 1070, 13]]); fireflies(ctx, t); },
  },
  { eyes: [[297, 650, 18, 20], [339, 652, 14, 18]], lid: "#ff9612", air: snow },
  {
    eyes: [[305, 642, 17, 19], [346, 642, 13, 17]], lid: "#6e2a1e",
    air: (ctx, t) => { glints(ctx, t, [[190, 300, 24], [452, 345, 14], [800, 520, 14], [38, 820, 16], [812, 1180, 16]]); motes(ctx, t, 4, "255,190,70", "#ffe08a"); falling(ctx, t, 6, 12, DEAD, 1.35); },
  },
  {
    eyes: [[400, 538, 19, 21], [488, 538, 19, 21]], lid: "#5a2152",
    air: (ctx, t) => { breathing(ctx, t, [[365, 245, 62], [530, 285, 78], [50, 400, 74], [96, 635, 50], [780, 590, 60], [332, 720, 46], [582, 772, 30], [54, 1470, 80]], "255,90,190"); motes(ctx, t, 11, "255,110,200", "#ffc6e8"); },
  },
];

/** The mouths of the second mound to the fifth. Each is dark until the player has got to it. */
const HOLES: ReadonlyArray<readonly [number, number, number, number]> = [[570, 1154, 36, 12], [265.6, 1006, 32, 10.7], [626, 884, 29.6, 10], [466, 636.5, 44.6, 13.5]];

/** Area `region` as somebody sees it who is at its `step`th mound, counting from one. */
export function areaAt(region: number, step: number): Area {
  const at = Math.max(0, Math.min(ALL.length, region) - 1);
  // One look out of the dark is as many as there are in a round, however many are dark.
  const dark = HOLES.slice(step - 1), hole = dark[Math.floor(hash(region * 7 + step) * dark.length)];
  return { ...(ALL[at] as (typeof ALL)[number]), acts: [...(ACTS[at] as readonly Act[]), ...(hole ? [lookOut(...hole)] : [])] };
}

/** How far shut a pair of eyes is that has nothing on its mind: every few seconds, and now and then twice. */
export function blink(t: number): number {
  const EVERY = 5.2, lap = Math.floor(t / EVERY), at = t - lap * EVERY - 0.5 - hash(lap) * 3.4;
  const once = hump(at / 0.19), twice = hash(lap + 0.5) > 0.72 ? hump((at - 0.3) / 0.19) : 0;
  return clamp(Math.max(once, twice) * 1.5);
}
export function lids(ctx: Ctx, area: Pick<Area, "eyes" | "lid">, shut: number): void {
  if (shut <= 0.02) return;
  for (const [x, y, rx, ry] of area.eyes) {
    const low = y - ry - 2 + (ry * 2 + 4) * shut;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, rx + 1.5, ry + 1.5, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = area.lid;
    ctx.fillRect(x - rx - 3, y - ry - 3, rx * 2 + 6, low - y + ry + 3);
    if (shut < 0.95) line(ctx, [x - rx - 3, low, x + rx + 3, low], 3, INK);
    ctx.restore();
    if (shut >= 0.95) line(ctx, [x - rx * 0.85, y + ry * 0.25, x, y + ry * 0.75, x + rx * 0.85, y + ry * 0.25], 3.4, INK);
  }
}
