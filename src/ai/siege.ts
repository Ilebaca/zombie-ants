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
  DIGGERS, GALLERY_GROWTH, PROD, allTiles, attackMultiplier, blockedByEnemyLeaf, connectedSet, defenceMultiplier, distance, endTurn, flatDefence,
  hiveCells, incomeOf, isConnected, isHiveTerrain, KEEP_NORMAL, key, moveTargets, neighbours, nestTile,
  otherPlayer, queenIsTakeable, rallyTargets, restore, snapshot, sparePool, tileAt, travelTargets, tunnelTargets, TRAVEL_RANGE,
} from "../engine";
import type { ActionContext, Coord, GameState, Player, Tile } from "../engine";
import { applyAction } from "./moves";
import type { Action } from "./moves";

/** Room for the troops they raise and the tiles they win back on the way. */
const MARGIN = 1.1;

const xy = (t: Coord): Coord => ({ c: t.c, r: t.r });
const spareOn = (t: Tile): number => Math.max(0, t.soldiers - KEEP_NORMAL);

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

/** A gallery dug to strike from: where, the tile of theirs it would take, and what that costs them. */
export interface Strike { at: Coord; cut: Coord; worth: number }

/** How many turns of growth a tile is counted for when it is lost. */
const PAYS = 4;
/** What a tile is to the colony holding it: who stands there, and what it raises. */
const worthOf = (t: Tile): number => t.soldiers
  + (t.struct === "vein" ? 0 : PAYS * (t.struct === "nest" ? PROD.nest : t.terrain === "resource" ? PROD.resourceStable : PROD.stable))
  + (t.tunnel ? PAYS * GALLERY_GROWTH : 0);

/** What `holder` is out of if `t` falls: the tile, and everything that hung on it. Less if `force` cannot keep it. */
function costOfLosing(state: GameState, t: Tile, holder: Player, force: number): number {
  const { owner, tunnel } = t;
  t.owner = null; t.tunnel = false;
  const still = connectedSet(state, holder);
  t.owner = owner; t.tunnel = tunnel;
  let cost = worthOf(t);
  // Cut off is not dead: they can win the way back.
  for (const o of allTiles(state)) {
    if (o !== t && o.owner === holder && isConnected(state, o) && !isHiveTerrain(o) && !still.has(key(o.c, o.r))) cost += worthOf(o) * 0.7;
  }
  // Whoever was cut off cannot strike back. Whoever was not can, and then the way is open again.
  const back = neighbours(state, t).some((n) => n.owner === holder && still.has(key(n.c, n.r)) && spareOn(n) > force);
  return back ? cost / 2 : cost;
}

/**
 * COMING UP BEHIND THEM. Every tile a gallery could open on, by what its workers could do to the
 * enemy the turn after: take a trail or a thinly held tile, and with it all the ground that hung
 * on it. Two such tiles beside one mouth are better still, because only one can be seen to.
 */
export function strikes(state: GameState, p: Player, ctx: ActionContext): Strike[] {
  const foe = otherPlayer(p), atk = attackMultiplier(state, p, ctx.mods[p]), theirs = attackMultiplier(state, foe, ctx.mods[foe]);
  const def = defenceMultiplier(state, foe, ctx.mods[foe]), ours = defenceMultiplier(state, p, ctx.mods[p]);
  const costs = new Map<Tile, number>();
  const cost = (t: Tile): number => {
    const known = costs.get(t) ?? costOfLosing(state, t, foe, DIGGERS);
    costs.set(t, known);
    return known;
  };
  const found: Strike[] = [];
  for (const at of tunnelTargets(state, p)) {
    const mouth = tileAt(state, at.c, at.r);
    if (!mouth) continue;
    const beside = neighbours(state, mouth).filter((n) => n.owner === foe && !n.hidden && !isHiveTerrain(n) && !blockedByEnemyLeaf(state, n, p));
    const raises = (mouth.terrain === "resource" ? PROD.resourceStable : PROD.stable) + GALLERY_GROWTH;
    const blow = (DIGGERS + raises - KEEP_NORMAL) * atk;
    const open = beside.filter((n) => n.struct === "vein" || blow > (n.soldiers + 1) * def + flatDefence(state, n, ctx.mods[foe]))
      .sort((a, b) => cost(b) - cost(a));
    const [first, second] = open;
    if (!first) continue;
    // An army next door walks over the mouth before anybody has come out of it.
    const eaten = beside.some((n) => isConnected(state, n) && spareOn(n) * theirs > DIGGERS * ours + 1);
    found.push({ at, cut: xy(first), worth: (cost(first) + (second ? cost(second) / 2 : 0)) * (eaten ? 0.2 : 1) });
  }
  return found.sort((a, b) => b.worth - a.worth);
}

/** A strike is worth a turn from here: about a seam with a few troops on it. */
const WORTH_IT = 14;

/**
 * Where a gallery is worth a turn: beside their nest, when the whole colony coming up out of it
 * would break in; behind their lines, where its workers can cut a good piece of the colony off;
 * or on a seam nobody holds.
 */
export function whereToDig(state: GameState, p: Player, ctx: ActionContext): Coord | null {
  const foe = otherPlayer(p), nest = nestTile(state, foe);
  if (!nest) return null;
  const open = tunnelTargets(state, p);
  const holds = nestHolds(state, foe, ctx, 1), atk = attackMultiplier(state, p, ctx.mods[p]);
  const strong = (sparePool(state, p) - KEEP_NORMAL) * atk > MARGIN * (holds.now + 2 * holds.growth);
  if (strong && danger(state, foe, ctx) > 2) {
    const door = open.find((t) => distance(t, nest) === 1);
    if (door) return door;
  }
  const [strike] = strikes(state, p, ctx);
  if (strike && strike.worth >= WORTH_IT) return strike.at;
  const home = nestTile(state, p);
  const seams = open.filter((t) => tileAt(state, t.c, t.r)?.terrain === "resource");
  // Failing all of them, somewhere quiet: it grows like a seam, so it is worth keeping.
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
