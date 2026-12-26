/**
 * Whether one opponent is stronger than another: `npx tsx tools/styles.ts 1:raider 30 [seconds]`.
 *
 * Each side is a chapter with an optional style. Every opening is random and is played from
 * both chairs, with the same colony and equipment on both, so only the thinking differs.
 */
import {
  SPECIES, START_SHAPES, actionTargets, allTiles, armyOf, canActFrom, createGame,
  defaultContext, distance, endTurn, moveOrAttack, opponentModifiers, otherPlayer, seeded,
} from "../src/engine";
import type { AdaptiveControl, PlayStyle, Player, ShapeId, SpeciesId } from "../src/engine";
import { PROFILES, aiTurn } from "../src/ai/search";

const player = (arg: string): AdaptiveControl => {
  const [chapter, style] = arg.split(":");
  return { version: 1, chapter: Number(chapter), skill: 0, ...(style ? { style: style as PlayStyle } : {}) };
};
const [a, b] = [player(process.argv[2] ?? "1"), player(process.argv[3] ?? "30")];
const until = Date.now() + Number(process.argv[4] ?? 60) * 1000;
const from = Number(process.argv[5] ?? 0);
// A fixed amount of thought, never a fixed time, or a busy machine changes the answer.
for (const p of Object.values(PROFILES)) { p.timeBudgetMs = 3_600_000; p.nodeBudget = Math.round(p.nodeBudget / 6); }

const shapes = Object.keys(START_SHAPES) as ShapeId[], ids = Object.keys(SPECIES) as SpeciesId[];
let won = 0, played = 0, outright = 0, turns = 0;
for (let i = from; Date.now() < until; i++) {
  const game = i >> 1, side: Player = i % 2 ? "ai" : "you";
  const rand = seeded(game * 7717 + 31);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const mods = { you: opponentModifiers("normal"), ai: opponentModifiers("normal") };
  const ctx = { ...defaultContext(), mods }, species = pick(ids);
  const state = createGame({
    map: "small", seed: game * 977, first: rand() < 0.5 ? "you" : "ai", mods,
    shape: START_SHAPES[pick(shapes)], aiShape: START_SHAPES[pick(shapes)], species: { you: species, ai: species },
  });
  for (let k = 0; k < 8; k++) {
    const src = pick(allTiles(state).filter((t) => t.owner === state.current && canActFrom(state, t)));
    const to = src && pick(actionTargets(state, src).filter((t) => distance(t, src) === 1));
    if (src && to) moveOrAttack(state, src, to, ctx);
    if (!state.over) endTurn(state, mods);
  }
  while (!state.over && state.turn < 80) {
    aiTurn(state, state.current, state.current === side ? a : b, ctx);
    if (!state.over) endTurn(state, mods);
  }
  if (state.over) outright++;
  won += Number(state.over ? state.winner === side : armyOf(state, side) > armyOf(state, otherPlayer(side)));
  played++; turns += state.turn;
}
console.log(`${process.argv[2]} beat ${process.argv[3]} in ${won}/${played} = ${(100 * won / played).toFixed(0)}%`
  + ` (${outright} outright, ${(turns / played).toFixed(0)} turns)`);
