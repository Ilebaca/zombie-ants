/**
 * EVERY COLONY AGAINST EVERY OTHER, with the strongest player there is in both chairs.
 *
 *   npx tsx tools/matchups.ts <out.jsonl> [games a pair, 100] [worker] [of workers] [stop after seconds] [one colony, or two: ghost,fire]
 *
 * Nobody has an upgrade of any kind, and both of them play to win: the same leaning as a raider's in
 * the campaign, towards the enemy nest, in what they value and in when they set off for it. So what
 * is left is the colony.
 * An opening is a formation each and who moves first. Every one is played twice with the colonies
 * in each other's chairs, and every pair gets the same openings, so neither the board, nor the
 * formation, nor the first move can favour anybody. A line is written for each game as it ends, and
 * a run that is started again goes on from there. `tools/matchups.ts --table <out.jsonl>...` counts.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import {
  NEUTRAL_MODS, SPECIES, START_SHAPES, armyOf, createGame, defaultContext, endTurn, seeded, tilesOwnedBy,
} from "../src/engine";
import type { Player, ShapeId, SpeciesId } from "../src/engine";
import { COACH, QUICK, coachTurn } from "../src/ai/coach";
import { PROFILES } from "../src/ai/search";

/** A game goes on until a nest falls, as in the app. This is only so that a run can never hang. */
const LAST_TURN = 2000;
const ids = Object.keys(SPECIES) as SpeciesId[], shapes = Object.keys(START_SHAPES) as ShapeId[];

export interface Game {
  key: string; a: SpeciesId; b: SpeciesId; winner: SpeciesId | null; first: SpeciesId;
  turns: number; how: string; casts: Record<string, number>; tiles: Record<string, number>; army: Record<string, number>;
}

/** Opening `i`, the same for every pair: no two alike. */
export function opening(i: number): { mine: ShapeId; theirs: ShapeId; first: Player } {
  const all = shapes.flatMap((mine) => shapes.flatMap((theirs) => (["you", "ai"] as const).map((first) => ({ mine, theirs, first }))));
  const rand = seeded(20270102);
  for (let n = all.length - 1; n > 0; n--) { const k = Math.floor(rand() * (n + 1)); [all[n], all[k]] = [all[k]!, all[n]!]; }
  return all[i % all.length]!;
}

export function play(a: SpeciesId, b: SpeciesId, game: number): Game {
  const { mine, theirs, first } = opening(game >> 1), swapped = game % 2 === 1;
  const species = swapped ? { you: b, ai: a } : { you: a, ai: b };
  const mods = { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } }, ctx = { ...defaultContext(), mods };
  const state = createGame({ map: "small", seed: 1000 + (game >> 1) * 977, first, mods, species, shape: START_SHAPES[mine], aiShape: START_SHAPES[theirs] });
  const casts = { [a]: 0, [b]: 0 };
  let how = "undecided";
  const hear = (events: readonly { type: string; reason?: string }[]): void => { for (const e of events) if (e.type === "gameOver") how = e.reason ?? "over"; };
  while (!state.over && state.turn < LAST_TURN) {
    const p = state.current, events = coachTurn(state, p, ctx);
    if (events.some((e) => e.type === "abilityCast")) casts[species[p]]!++;
    hear(events);
    if (!state.over) hear(endTurn(state, mods));
  }
  const held = (of: (p: Player) => number): Record<string, number> => ({ [species.you]: of("you"), [species.ai]: of("ai") });
  return {
    key: `${a}-${b}-${game}`, a, b, winner: state.over && state.winner ? species[state.winner] : null, first: species[first],
    turns: state.turn, how, casts, tiles: held((p) => tilesOwnedBy(state, p).length), army: held((p) => armyOf(state, p)),
  };
}

/** Ground towards the enemy and threats to their nest are worth more, and a march sets off on less. */
export function toWin(): void {
  for (const weights of [COACH.weights, QUICK.weights]) { weights.advance *= 2; weights.nestPressure *= 1.8; }
  // In place: the player who advises the coach reads the same ones.
  if (QUICK.march) QUICK.march.caution = 0.85;
}

const read = (files: string[]): Game[] => [...new Map(files.filter((f) => existsSync(f))
  .flatMap((f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Game)).map((g) => [g.key, g])).values()];

if (/matchups\.m?[jt]s$/.test(process.argv[1] ?? "")) {
  const [, , out = "matchups.jsonl", ...rest] = process.argv;
  if (out === "--table") {
    const games = read(rest), print = (s: string): void => { process.stdout.write(s + "\n"); };
    print(["", ...ids].map((s) => s.slice(0, 7).padStart(8)).join(""));
    for (const x of ids) print([x.slice(0, 7), ...ids.map((y) => {
      const mine = games.filter((g) => (g.a === x && g.b === y) || (g.a === y && g.b === x));
      return mine.length ? `${mine.filter((g) => g.winner === x).length}/${mine.length}` : "-";
    })].map((s) => s.padStart(8)).join(""));
    print(`${games.length} games, ${games.filter((g) => !g.winner).length} undecided`);
  } else {
    const [count = 100, me = 0, workers = 1, stop = Infinity] = rest.slice(0, 4).map(Number), only = (process.argv[7] ?? "").split(",").filter(Boolean) as SpeciesId[], until = Date.now() + stop * 1000;
    toWin();
    // A fixed amount of thought, never a fixed time, or a busy machine changes the answer.
    COACH.timeBudgetMs = QUICK.timeBudgetMs = 3_600_000;
    for (const p of Object.values(PROFILES)) p.timeBudgetMs = 3_600_000;
    const done = new Set(read([out]).map((g) => g.key));
    const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b] as const)).filter((pair) => only.every((one) => pair.includes(one)));
    // Game by game across all of the pairs, so that a run cut short is short everywhere alike.
    let n = 0;
    for (let game = 0; game < count; game++) for (const [a, b] of pairs) {
      if (n++ % workers !== me || done.has(`${a}-${b}-${game}`)) continue;
      if (Date.now() > until) process.exit(0);
      appendFileSync(out, JSON.stringify(play(a, b, game)) + "\n");
    }
  }
}
