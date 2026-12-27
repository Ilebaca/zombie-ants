/**
 * Teaches the coach what a position is worth: `npx tsx tools/coach-train.ts [seconds] [seed]`.
 *
 * The quick player the coach plays on with (ai/coach.ts, QUICK) plays itself, thousands of
 * games. One side values things a little differently each time; when the difference wins
 * clearly, over fresh openings and from both chairs, it is kept and becomes the one to beat.
 * It prints what it ends up with, to be written into ai/coach.ts by hand.
 */
import {
  SPECIES, START_SHAPES, actionTargets, allTiles, armyOf, canActFrom, createGame,
  defaultContext, distance, endTurn, moveOrAttack, opponentModifiers, otherPlayer, seeded,
} from "../src/engine";
import type { Player, ShapeId, SpeciesId } from "../src/engine";
import { QUICK } from "../src/ai/coach";
import type { EvalWeights } from "../src/ai/evaluate";
import { playTurn } from "../src/ai/search";
import type { Profile } from "../src/ai/search";

const until = Date.now() + Number(process.argv[2] ?? 60) * 1000, seed = Number(process.argv[3] ?? 1);
const shapes = Object.keys(START_SHAPES) as ShapeId[], ids = Object.keys(SPECIES) as SpeciesId[];

/** How much of game `i` the side valuing things like `a` took from `b`: one is a win. */
function game(i: number, a: Profile, b: Profile): number {
  const rand = seeded((i >> 1) * 7717 + 31), side: Player = i % 2 ? "ai" : "you";
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const mods = { you: opponentModifiers("normal"), ai: opponentModifiers("normal") };
  const ctx = { ...defaultContext(), mods }, species = pick(ids);
  const state = createGame({
    map: "small", seed: i >> 1, first: rand() < 0.5 ? "you" : "ai", mods,
    shape: START_SHAPES[pick(shapes)], aiShape: START_SHAPES[pick(shapes)], species: { you: species, ai: species },
  });
  for (let k = 0; k < 6; k++) {
    const src = pick(allTiles(state).filter((t) => t.owner === state.current && canActFrom(state, t)));
    const to = src && pick(actionTargets(state, src).filter((t) => distance(t, src) === 1));
    if (src && to) moveOrAttack(state, src, to, ctx);
    if (!state.over) endTurn(state, mods);
  }
  while (!state.over && state.turn < 80) {
    playTurn(state, state.current, state.current === side ? a : b, ctx);
    if (!state.over) endTurn(state, mods);
  }
  if (state.over) return state.winner === side ? 1 : 0;
  return armyOf(state, side) > armyOf(state, otherPlayer(side)) ? 0.7 : 0.3;
}

const rand = seeded(seed * 7919);
const names = Object.keys(QUICK.weights) as Array<keyof EvalWeights>;
let best: EvalWeights = { ...QUICK.weights }, next = seed * 1_000_000, tried = 0, kept = 0, games = 0;
const player = (weights: EvalWeights): Profile => ({ ...QUICK, weights, timeBudgetMs: 3_600_000 });
/** Plays until it is plain which is better, or `most` games have not settled it. */
function better(a: EvalWeights, b: EvalWeights, most: number): boolean {
  let won = 0, n = 0;
  while (n < most && Date.now() < until) {
    won += game(next++, player(a), player(b)); n++; games++;
    const lead = (won - n / 2) / (0.45 * Math.sqrt(n));
    if (n >= 40 && lead > 2.8) return true;
    if (n >= 40 && lead < 0.2) return false;
  }
  return false;
}
const start = { ...best };
while (Date.now() < until) {
  const other = { ...best };
  for (const name of names) {
    if (rand() < 0.6) continue;
    const size = other[name] || (name === "assault" ? 20 : 0.2);
    other[name] = size * Math.exp((rand() + rand() + rand() - 1.5) * 1.1);
  }
  tried++;
  if (better(other, best, 600)) { best = other; kept++; }
}
let won = 0, n = 0;
for (; n < 400; n++) won += game(n, player(best), player(start));
console.log(`${games} games, ${tried} tried, ${kept} kept; it takes ${(100 * won / n).toFixed(0)}% from what it started as`);
console.log(JSON.stringify(best, (_, v: unknown) => typeof v === "number" ? Number(v.toPrecision(3)) : v));
