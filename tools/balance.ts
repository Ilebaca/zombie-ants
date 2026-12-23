/**
 * How often one colony beats the others: `npx tsx tools/balance.ts fire [seconds]`.
 *
 * The seed alone does not make two games different (the AI plays the same opening the same
 * way), so repeating a match-up counts one result many times. Here the formations, who
 * starts and the first four turns are random, matches run long enough to be won outright,
 * and game `i` opens on the same board whatever the figures being tried.
 */
import {
  SPECIES, START_SHAPES, actionTargets, allTiles, armyOf, canActFrom, createGame,
  defaultContext, distance, endTurn, moveOrAttack, opponentModifiers, otherPlayer, seeded,
} from "../src/engine";
import type { Player, ShapeId, SpeciesId } from "../src/engine";
import { PROFILES, aiTurn } from "../src/ai/search";

const me = (process.argv[2] ?? "fire") as SpeciesId;
const until = Date.now() + Number(process.argv[3] ?? 60) * 1000;
const foes = (Object.keys(SPECIES) as SpeciesId[]).filter((id) => id !== me);
const shapes = Object.keys(START_SHAPES) as ShapeId[];
// A fixed amount of thought, never a fixed time, or a busy machine changes the answer.
for (const p of Object.values(PROFILES)) {
  p.timeBudgetMs = 3_600_000;
  p.nodeBudget = Math.max(150, Math.round(p.nodeBudget / 12));
}

const tally = new Map<SpeciesId, { won: number; played: number }>();
let outright = 0;
for (let i = 0; Date.now() < until; i++) {
  const rand = seeded(i * 7717 + 31);
  const pick = <T>(from: readonly T[]): T | undefined => from[Math.floor(rand() * from.length)];
  const foe = foes[i % foes.length]!;
  const side: Player = Math.floor(i / foes.length) % 2 ? "ai" : "you";
  const mods = { you: opponentModifiers("normal"), ai: opponentModifiers("normal") };
  const ctx = { ...defaultContext(), mods };
  const state = createGame({
    map: "small", seed: i * 977, first: rand() < 0.5 ? "you" : "ai", mods,
    shape: START_SHAPES[pick(shapes)!], aiShape: START_SHAPES[pick(shapes)!],
    species: side === "you" ? { you: me, ai: foe } : { you: foe, ai: me },
  });
  for (let k = 0; k < 8; k++) {
    const src = pick(allTiles(state).filter((t) => t.owner === state.current && canActFrom(state, t)));
    const to = src && pick(actionTargets(state, src).filter((t) => distance(t, src) === 1));
    if (src && to) moveOrAttack(state, src, to, ctx);
    if (!state.over) endTurn(state, mods);
  }
  while (!state.over && state.turn < 80) {
    aiTurn(state, state.current, "normal", ctx);
    if (!state.over) endTurn(state, mods);
  }
  if (state.over) outright++;
  const won = state.over ? state.winner === side : armyOf(state, side) > armyOf(state, otherPlayer(side));
  const row = tally.get(foe) ?? { won: 0, played: 0 };
  tally.set(foe, { won: row.won + Number(won), played: row.played + 1 });
}
const all = [...tally.values()].reduce((a, r) => ({ won: a.won + r.won, played: a.played + r.played }));
for (const [foe, r] of tally) console.log(`  ${foe.padEnd(11)} ${r.won}/${r.played}`);
console.log(`${me}: ${all.won}/${all.played} = ${(100 * all.won / all.played).toFixed(0)}%`
  + ` (${outright} won outright, the rest on army at turn 80)`);
