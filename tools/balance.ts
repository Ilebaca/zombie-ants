/**
 * How the eight colonies do against each other: `npx tsx tools/balance.ts [seconds] [chapter] [first game]`.
 *
 * Every pair plays from both chairs, at the same strength. The seed alone does not make two
 * games different (the computer plays the same opening the same way), so the formations, who
 * starts and the first three turns are random, matches run long enough to be won outright,
 * and game `i` opens on the same board whatever the figures being tried.
 */
import {
  SPECIES, START_SHAPES, actionTargets, allTiles, armyOf, canActFrom, createGame,
  defaultContext, distance, endTurn, moveOrAttack, opponentModifiers, seeded,
} from "../src/engine";
import type { Player, ShapeId, SpeciesId } from "../src/engine";
import { PROFILES, aiTurn } from "../src/ai/search";

const until = Date.now() + Number(process.argv[2] ?? 60) * 1000;
const control = { version: 1 as const, chapter: Number(process.argv[3] ?? 20), skill: 0 };
const from = Number(process.argv[4] ?? 0);
// A fixed amount of thought, never a fixed time, or a busy machine changes the answer.
for (const p of Object.values(PROFILES)) { p.timeBudgetMs = 3_600_000; p.nodeBudget = Math.round(p.nodeBudget / 10); }

const shapes = Object.keys(START_SHAPES) as ShapeId[], ids = Object.keys(SPECIES) as SpeciesId[];
const pairs = ids.flatMap((you) => ids.filter((ai) => ai !== you).map((ai) => ({ you, ai })));
const tally = new Map(ids.map((id) => [id, { won: 0, played: 0, casts: 0 }]));
let games = 0, outright = 0;
for (let i = from; Date.now() < until; i++) {
  const rand = seeded(i * 7717 + 31);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const species = pairs[(i * 37) % pairs.length]!;
  const mods = { you: opponentModifiers("normal"), ai: opponentModifiers("normal") };
  const ctx = { ...defaultContext(), mods };
  const state = createGame({
    map: "small", seed: i * 977, first: rand() < 0.5 ? "you" : "ai", mods, species,
    shape: START_SHAPES[pick(shapes)], aiShape: START_SHAPES[pick(shapes)],
  });
  for (let k = 0; k < 6; k++) {
    const src = pick(allTiles(state).filter((t) => t.owner === state.current && canActFrom(state, t)));
    const to = src && pick(actionTargets(state, src).filter((t) => distance(t, src) === 1));
    if (src && to) moveOrAttack(state, src, to, ctx);
    if (!state.over) endTurn(state, mods);
  }
  while (!state.over && state.turn < 70) {
    const row = tally.get(species[state.current])!;
    row.casts += aiTurn(state, state.current, control, ctx).filter((e) => e.type === "abilityCast").length;
    if (!state.over) endTurn(state, mods);
  }
  games++;
  if (state.over) outright++;
  const winner: Player | null = state.over ? state.winner : armyOf(state, "you") > armyOf(state, "ai") ? "you" : "ai";
  for (const side of ["you", "ai"] as const) {
    const row = tally.get(species[side])!;
    row.played++;
    row.won += Number(winner === side);
  }
}
for (const [id, r] of [...tally].sort(([, a], [, b]) => b.won / b.played - a.won / a.played)) {
  console.log(`${id.padEnd(11)}${(100 * r.won / r.played).toFixed(0).padStart(3)}% of ${r.played}, ability ${(r.casts / r.played).toFixed(1)} a match`);
}
console.log(`${games} matches, ${outright} won outright and the rest on army at turn 70`);
