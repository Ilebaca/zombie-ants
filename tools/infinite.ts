/**
 * WHAT INFINITE IS WORTH, MEASURED.
 *
 *   npx tsx tools/infinite.ts [runs] [skill|upgrades|colony|score]
 *
 * The four tables are independent, so run them side by side when in a hurry.
 *
 * Plays whole runs with four kinds of player, from a thumb on the glass to somebody who
 * thinks several moves ahead, and prints how far each gets. Three things have to be true:
 * better play climbs further, no single row stops everybody, and what a player has upgraded
 * and which colony they field both show.
 */
import {
  CHAMBER_MAX, NEUTRAL_MODS, SPECIES, climb, climbMoves, climbScore, copyClimb, idle, climbReady, seeded,
  startClimb, climbTile, useClimbAbility,
} from "../src/engine";
import type { ClimbState, PlayerMods, SpeciesId } from "../src/engine";

type Bot = (s: ClimbState, roll: () => number) => { c: number; r: number } | null;

const random: Bot = (s, roll) => {
  const safe = climbMoves(s).filter((m) => m.left > 0);
  return safe[Math.floor(roll() * safe.length)]?.to ?? null;
};
/** Goes up whenever it can, the cheapest way it can see right now. */
const hasty: Bot = (s) => {
  const best = climbMoves(s).filter((m) => m.left > 0)
    .sort((a, b) => (b.to.r - a.to.r > 0 ? 1 : b.to.r < a.to.r ? -1 : 0) * 3 + Math.sign(b.left - a.left))[0];
  return best?.to ?? null;
};
const worth = (s: ClimbState): number => {
  if (s.over) return -1e6 + s.r;
  const size = 10 * 1.012 ** s.r;
  const lead = s.r - s.lava - 1;
  return s.r * 0.25 + 6 * Math.log(1 + s.troops / size) + ([-4, -1.5, 0, 0.8, 1.3, 1.5][Math.min(5, lead)] ?? 0)
    - 0.8 * (s.quake > 0 ? 1 : 0) + 0.5 * (s.shield > 0 ? 1 : 0) + s.queens * 0.5;
};
/** Looks `depth` moves ahead, keeping the best few lines at each step. */
const planner = (depth: number, width: number): Bot => (s) => {
  let line: { s: ClimbState; first: { c: number; r: number } | null }[] = [{ s, first: null }];
  let top: (typeof line)[number] | undefined;
  for (let d = 0; d < depth; d++) {
    const next: typeof line = [];
    for (const at of line) {
      if (at.s.over) continue;
      for (const m of climbMoves(at.s)) {
        if (!m.left) continue;
        const t = copyClimb(at.s);
        climb(t, m.to);
        next.push({ s: t, first: at.first ?? m.to });
      }
    }
    if (!next.length) break;
    next.sort((a, b) => worth(b.s) - worth(a.s));
    line = next.slice(0, width);
    top = line[0];
  }
  return top?.first ?? null;
};

export function run(species: SpeciesId, mods: PlayerMods, seed: number, bot: Bot, cap = 1500): ClimbState {
  const s = startClimb(species, mods, seed);
  const roll = seeded(seed + 9);
  while (!s.over && s.r < cap) {
    if (climbReady(s) && useful(s)) useClimbAbility(s);
    const to = bot(s, roll);
    if (!to || !climb(s, to)) {
      const last = climbMoves(s)[0];
      if (!to && last && climb(s, last.to)) continue;
      idle(s);
    }
  }
  return s;
}

/** Everybody holds an ability until it would do something; that much is on the button. */
function useful(s: ClimbState): boolean {
  const kind = SPECIES[s.species].ability.kind;
  if (kind === "leaf") return s.r - s.lava <= 3;
  if (kind === "bud") return true;
  let near = 0;
  for (let r = s.r; r <= s.r + 3; r++) for (let c = 0; c < 7; c++) if (climbTile(s, { c, r })?.troops) near++;
  return near >= 5;
}

export const BOTS: Record<string, Bot> = {
  random, hasty, careful: planner(1, 1), good: planner(3, 6), strong: planner(5, 14),
};
export const FULL: PlayerMods = { ...NEUTRAL_MODS, ...CHAMBER_MAX, researchLevel: 10, atkPct: 20, defPct: 20, boonPct: 20 };
export const HALF: PlayerMods = { ...NEUTRAL_MODS, royal: 5, brood: 5, soldierCaste: 5, gland: 5, cultivate: 5, researchLevel: 5, atkPct: 8, defPct: 8, boonPct: 8 };

export const spread = (list: number[]): string => {
  const a = list.slice().sort((x, y) => x - y);
  const at = (p: number): string => String(a[Math.floor((a.length - 1) * p)]).padStart(5);
  return `10%${at(0.1)}  25%${at(0.25)}  half${at(0.5)}  75%${at(0.75)}  90%${at(0.9)}  max${at(1)}`;
};

if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("infinite.ts")) {
  const n = Number(process.argv[2] ?? 200);
  const rows = (sp: SpeciesId, mods: PlayerMods, bot: string, runs: number): number[] =>
    Array.from({ length: runs }, (_, i) => run(sp, mods, i * 7919 + 1, BOTS[bot] as Bot).best);
  const print = (...a: unknown[]): void => { process.stdout.write(a.join(" ") + "\n"); };
  const want = (part: string): boolean => !process.argv[3] || process.argv[3] === part;
  if (want("skill")) { print("ROWS CLIMBED, by how well it is played (Fire Ant, no upgrades)");
  for (const bot of Object.keys(BOTS)) print(bot.padEnd(9), spread(rows("fire", NEUTRAL_MODS, bot, bot === "strong" ? n / 4 : n))); }
  if (want("upgrades")) { print("BY UPGRADES (good player)");
  for (const [name, mods] of Object.entries({ none: NEUTRAL_MODS, half: HALF, full: FULL })) print(name.padEnd(9), spread(rows("fire", mods, "good", n))); }
  if (want("colony")) { print("BY COLONY (good player, half upgraded)");
  for (const sp of Object.keys(SPECIES) as SpeciesId[]) print(sp.padEnd(11), spread(rows(sp, HALF, "good", n))); }
  if (!want("score")) process.exit(0);
  const s = Array.from({ length: n }, (_, i) => run("fire", HALF, i + 5, BOTS.good as Bot));
  print("SCORE", spread(s.map(climbScore)), " MOST TROOPS", spread(s.map((x) => x.most)), " TURNS", spread(s.map((x) => x.turn)));
}
