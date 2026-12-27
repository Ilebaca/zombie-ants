/**
 * How good the tips are: `npx tsx tools/coach.ts coach impossible [seconds] [first game]`.
 *
 * One side does whatever its adviser says, the other likewise. Every opening is random and is
 * played from both chairs, with the same colony and equipment, so only the thinking differs.
 * Players: easy, normal, hard, impossible, coach, or a campaign chapter as a number. A coach
 * can be tried with other settings: `coach:plies=24,tile=8`.
 */
import {
  SPECIES, START_SHAPES, actionTargets, allTiles, armyOf, canActFrom, createGame,
  defaultContext, distance, endTurn, moveOrAttack, opponentModifiers, otherPlayer, seeded,
} from "../src/engine";
import type { AdaptiveControl, Player, ShapeId, SpeciesId } from "../src/engine";
import { COACH, takeTurn } from "../src/ai/coach";
import type { Thinks } from "../src/ai/coach";
import { PROFILES } from "../src/ai/search";

const usual = structuredClone(COACH);
/** The settings a name asks for, on top of the usual ones. */
const settings = (name: string): typeof COACH => {
  const own = structuredClone(usual), weights = own.weights as unknown as Record<string, number>;
  for (const [what, value] of (name.split(":")[1] ?? "").split(",").filter(Boolean).map((p) => p.split("="))) {
    if (what! in weights) weights[what!] = Number(value); else (own as unknown as Record<string, number>)[what!] = Number(value);
  }
  return { ...own, timeBudgetMs: 3_600_000 };
};

const level = (arg: string): Thinks => Number(arg)
  ? { version: 1, chapter: Number(arg), skill: 0 } satisfies AdaptiveControl : arg.split(":")[0] as Thinks;
const [nameA, nameB] = [process.argv[2] ?? "coach", process.argv[3] ?? "impossible"];
const [a, b] = [level(nameA), level(nameB)], [setA, setB] = [settings(nameA), settings(nameB)];
const until = Date.now() + Number(process.argv[4] ?? 60) * 1000, from = Number(process.argv[5] ?? 0);
// A fixed amount of thought, never a fixed time, or a busy machine changes the answer.
for (const p of Object.values(PROFILES)) p.timeBudgetMs = 3_600_000;
PROFILES.impossible.nodeBudget = 6000; PROFILES.hard.nodeBudget = 5000;

const shapes = Object.keys(START_SHAPES) as ShapeId[], ids = Object.keys(SPECIES) as SpeciesId[];
let won = 0, played = 0, outright = 0, turns = 0;
const spent = { a: 0, b: 0, na: 0, nb: 0, worst: 0 };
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
  for (let k = 0; k < 6; k++) {
    const src = pick(allTiles(state).filter((t) => t.owner === state.current && canActFrom(state, t)));
    const to = src && pick(actionTargets(state, src).filter((t) => distance(t, src) === 1));
    if (src && to) moveOrAttack(state, src, to, ctx);
    if (!state.over) endTurn(state, mods);
  }
  while (!state.over && state.turn < 80) {
    const mine = state.current === side, start = performance.now();
    Object.assign(COACH, mine ? setA : setB);
    takeTurn(state, state.current, mine ? a : b, ctx);
    const ms = performance.now() - start;
    if (mine) { spent.a += ms; spent.na++; spent.worst = Math.max(spent.worst, ms); } else { spent.b += ms; spent.nb++; }
    if (!state.over) endTurn(state, mods);
  }
  if (state.over) outright++;
  won += Number(state.over ? state.winner === side : armyOf(state, side) > armyOf(state, otherPlayer(side)));
  played++; turns += state.turn;
}
console.log(`${nameA} beat ${nameB} in ${won}/${played} (${outright} outright, ${(turns / played).toFixed(0)} turns;`
  + ` ${(spent.a / spent.na).toFixed(0)} ms a turn, ${spent.worst.toFixed(0)} at worst, against ${(spent.b / spent.nb).toFixed(0)})`);
