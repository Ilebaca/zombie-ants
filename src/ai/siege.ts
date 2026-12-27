/**
 * WINNING THE MATCH ON PURPOSE.
 *
 * The search sees one reply ahead, which is enough to trade tiles and never enough to take
 * a nest: gathering an army, marching it up and striking is three turns, and the turn it
 * pays off is past the horizon. Two computers would push each other around for eighty turns
 * and neither would ever finish it. A person does the sum instead: "even with everything
 * they have brought home, my army is bigger, and it gets there first." This is that sum.
 */
import {
  KEEP_TUNNEL, allTiles, attackMultiplier, blockedByEnemyLeaf, defenceMultiplier, distance, endTurn, flatDefence,
  hiveCells, incomeOf, isConnected, isHiveTerrain, keepOn, moveTargets, neighbours, nestTile,
  otherPlayer, queenIsTakeable, rallyTargets, restore, snapshot, sparePool, tileAt, travelTargets, tunnelTargets, TRAVEL_RANGE,
} from "../engine";
import type { ActionContext, Coord, GameState, Player, Tile } from "../engine";
import { applyAction } from "./moves";
import type { Action } from "./moves";

/** Room for the troops they raise and the tiles they win back on the way. */
const MARGIN = 1.1;

const xy = (t: Coord): Coord => ({ c: t.c, r: t.r });
const spareOn = (t: Tile): number => Math.max(0, t.soldiers - keepOn(t));

export interface March {
  /** The most turns ahead it can plan one, the blow included. */
  turns: number;
  /**
   * How much of their colony it expects to find at the nest when it gets there. At one the
   * march cannot be stopped; below that it is counting on them to look away.
   */
  caution: number;
}

/** Steps from the goal by tile. By place, because undoing a move replaces the tiles themselves. */
type Steps = (number | undefined)[][];
const stepsFrom = (steps: Steps, at: Coord): number | undefined => steps[at.r]?.[at.c];

/**
 * How many steps every tile is from `goal` for `p`. Ground somebody has to be beaten off
 * counts as a whole turn's worth, because that is what it costs.
 */
export function marchTo(state: GameState, p: Player, goal: Tile): Steps {
  const steps: Steps = state.grid.map(() => []);
  const set = (at: Tile, d: number): void => { const row = steps[at.r]; if (row) row[at.c] = d; };
  set(goal, 0);
  const queue = [goal];
  for (const at of queue) {
    const open = at === goal || at.owner === p || (!at.owner && at.guard === 0 && !isHiveTerrain(at));
    const d = (stepsFrom(steps, at) ?? 0) + (open ? 1 : TRAVEL_RANGE);
    for (const n of neighbours(state, at)) {
      if (n.terrain === "blocked" || blockedByEnemyLeaf(state, n, p)) continue;
      if (d >= (stepsFrom(steps, n) ?? Infinity)) continue;
      set(n, d);
      queue.push(n);
    }
  }
  return steps;
}

/** Turns until troops `steps` away have struck: a send covers four tiles, the blow the last. */
export const strikeTurns = (steps: number | undefined): number =>
  steps === undefined ? Infinity : 1 + Math.ceil(Math.max(0, steps - 1) / TRAVEL_RANGE);

/** What it takes to break `p`'s nest if this share of the colony makes it home, and how that grows. */
function nestHolds(state: GameState, p: Player, ctx: ActionContext, share: number): { now: number; growth: number } {
  const nest = nestTile(state, p);
  if (!nest) return { now: 0, growth: 0 };
  const def = defenceMultiplier(state, p, ctx.mods[p]);
  let home = 0;
  for (const t of allTiles(state)) if (t !== nest && t.owner === p && isConnected(state, t)) home += spareOn(t);
  const flat = flatDefence(state, nest, ctx.mods[p]);
  return {
    now: (nest.soldiers + home * share) * def + flat,
    growth: incomeOf(state, p, ctx.mods[p]) * def,
  };
}

/** The soonest `raider` could break a nest that is left as it stands. */
export function danger(state: GameState, raider: Player, ctx: ActionContext): number {
  const holder = otherPlayer(raider), nest = nestTile(state, holder);
  if (!nest) return Infinity;
  const holds = nestHolds(state, holder, ctx, 0).now;
  const atk = attackMultiplier(state, raider, ctx.mods[raider]);
  const steps = marchTo(state, raider, nest);
  let soonest = Infinity;
  for (const t of allTiles(state)) {
    if (t.owner !== raider || !isConnected(state, t) || spareOn(t) * atk <= holds) continue;
    soonest = Math.min(soonest, strikeTurns(stepsFrom(steps, t)));
  }
  return soonest;
}

/** Whether one enemy step after `a` would cut the army standing on `at` off, or take it. */
function survives(state: GameState, p: Player, a: Action, at: Coord, ctx: ActionContext): boolean {
  const foe = otherPlayer(p);
  const start = snapshot(state);
  state.current = p;
  applyAction(state, a, ctx);
  if (!state.over) endTurn(state, ctx.mods);
  const replies: Action[] = [];
  for (const t of allTiles(state)) {
    if (t.owner !== foe || !isConnected(state, t) || spareOn(t) < 1) continue;
    for (const to of moveTargets(state, t)) {
      if (tileAt(state, to.c, to.r)?.owner === p) replies.push({ kind: "move", from: { c: t.c, r: t.r }, to });
    }
  }
  const here = snapshot(state);
  let safe = true;
  for (const reply of replies) {
    applyAction(state, reply, ctx);
    const army = tileAt(state, at.c, at.r);
    safe = !(state.over && state.winner === foe) && !!army && army.owner === p && isConnected(state, army);
    restore(state, here);
    if (!safe) break;
  }
  restore(state, start);
  return safe;
}

/** The next step of an army already big enough, by the shortest way that cannot be cut. */
function walkIn(
  state: GameState, p: Player, ctx: ActionContext, goal: Tile, steps: Steps, most: number,
  enough: (soldiers: number, turns: number) => boolean,
): Action | null {
  const foe = otherPlayer(p);
  const armies = allTiles(state).filter((t) => t.owner === p && isConnected(state, t))
    .sort((a, b) => b.soldiers - a.soldiers).slice(0, 3);
  for (const t of armies) {
    const far = stepsFrom(steps, t), turns = strikeTurns(far);
    if (far === undefined || turns > most || !enough(spareOn(t), turns)) continue;
    if (danger(state, foe, ctx) < turns) continue;
    if (far === 1) return { kind: "move", from: xy(t), to: xy(goal) };
    const ways: Action[] = [
      ...moveTargets(state, t).map((to): Action => ({ kind: "move", from: xy(t), to: xy(to) })),
      ...travelTargets(state, t).map((to): Action => ({ kind: "travel", from: xy(t), to: xy(to) })),
    ];
    const left = (a: Action): number => stepsFrom(steps, a.to) ?? Infinity;
    const nearer = ways.filter((a) => strikeTurns(left(a)) < turns).sort((a, b) => left(a) - left(b));
    const way = nearer.slice(0, 6).find((a) => survives(state, p, a, a.to, ctx));
    if (way) return way;
  }
  return null;
}

/** The same for the Hive's queen, while she stands: her, a guard on the way, and room to spare. */
export function hunt(state: GameState, p: Player, ctx: ActionContext, most: number): Action | null {
  const queen = queenIsTakeable(state) ? hiveCells(state).find((t) => t.terrain === "hiveQ" && !t.owner) : null;
  if (!queen) return null;
  const guard = Math.max(0, ...hiveCells(state).filter((t) => t !== queen && !t.owner).map((t) => t.soldiers));
  const atk = attackMultiplier(state, p, ctx.mods[p]);
  return walkIn(state, p, ctx, queen, marchTo(state, p, queen), most,
    (soldiers, turns) => soldiers * atk > MARGIN * (queen.soldiers + (turns > 1 ? guard : 0)));
}

/**
 * Where a gallery is worth a turn: beside their nest, when the whole colony coming up out of
 * it would break in, or on a seam nobody holds. Digging one because it can be dug costs a
 * turn in six and buys a single tile.
 */
export function whereToDig(state: GameState, p: Player, ctx: ActionContext): Coord | null {
  const foe = otherPlayer(p), nest = nestTile(state, foe);
  if (!nest) return null;
  const open = tunnelTargets(state, p);
  const holds = nestHolds(state, foe, ctx, 1), atk = attackMultiplier(state, p, ctx.mods[p]);
  const strong = (sparePool(state, p) - KEEP_TUNNEL) * atk > MARGIN * (holds.now + 2 * holds.growth);
  if (strong && danger(state, foe, ctx) > 2) {
    const door = open.find((t) => distance(t, nest) === 1);
    if (door) return door;
  }
  const home = nestTile(state, p);
  const seams = open.filter((t) => tileAt(state, t.c, t.r)?.terrain === "resource");
  // Failing both, somewhere quiet: it grows like a seam, so it is worth keeping.
  const quiet = (t: Coord): number => Math.min(...allTiles(state).filter((e) => e.owner === foe).map((e) => distance(e, t)));
  return seams.sort((a, b) => (home ? distance(a, home) - distance(b, home) : 0))[0]
    ?? open.sort((a, b) => quiet(b) - quiet(a))[0] ?? null;
}

/** The next step of a march that ends in their nest, or null if there is no such march. */
export function siege(state: GameState, p: Player, ctx: ActionContext, { caution, turns: most }: March): Action | null {
  const foe = otherPlayer(p), nest = nestTile(state, foe), home = nestTile(state, p);
  if (!nest || !home) return null;
  const atk = attackMultiplier(state, p, ctx.mods[p]);
  const holds = nestHolds(state, foe, ctx, caution);
  const enough = (soldiers: number, turns: number): boolean =>
    soldiers * atk > MARGIN * (holds.now + holds.growth * caution * (turns - 1));
  const steps = marchTo(state, p, nest);
  const mine = allTiles(state).filter((t) => t.owner === p && isConnected(state, t));

  const walk = walkIn(state, p, ctx, nest, steps, most, enough);
  if (walk) return walk;

  // Not yet, but it would be if everybody came: gather as close to them as we hold ground.
  let spare = 0;
  for (const t of mine) spare += spareOn(t);
  const camps = rallyTargets(state, p)
    .map((t) => ({ t, turns: 1 + strikeTurns(stepsFrom(steps, t)), far: stepsFrom(steps, t) ?? Infinity }))
    .filter(({ t, turns }) => t.soldiers < spare * 0.8 && turns <= most && enough(spare, turns))
    .sort((a, b) => a.far - b.far);
  for (const { t, turns } of camps.slice(0, 4)) {
    const a: Action = { kind: "rally", to: xy(t) };
    const before = snapshot(state);
    state.current = p;
    applyAction(state, a, ctx);
    const exposed = danger(state, foe, ctx) < turns;      // everybody has left home
    restore(state, before);
    if (!exposed && survives(state, p, a, a.to, ctx)) return a;
  }
  return null;
}
