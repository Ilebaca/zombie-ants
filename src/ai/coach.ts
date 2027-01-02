/**
 * THE COACH: what the tips in Practice are worked out by.
 *
 * Every other player in the game judges a position by looking at it. The coach plays it out:
 * each move worth considering is made on a copy, both sides then go on for a good many turns
 * with a quick, sensible player in each chair, and the move that ends up best is the tip. A
 * plan that only pays off in five turns shows up that way, and so does a trap.
 */
import {
  KEEP_NORMAL, abilityOf, abilityReady, abilitySpendsTurn, activateAbility, endTurn, isConnected, neighbours, otherPlayer,
  restore, snapshot, tileAt, tunnelTargets,
} from "../engine";
import type { ActionContext, Coord, EngineEvent, GameState, Move, Player } from "../engine";
import { WIN, evaluate } from "./evaluate";
import { applyAction, generate } from "./moves";
import type { Action } from "./moves";
import { SEASONED } from "./policy";
import { PROFILES, aiTurn, playTurn } from "./search";
import type { AiLevel, Profile } from "./search";
import { strikes, whereToDig } from "./siege";

export type Thinks = AiLevel | "coach";

export const COACH = {
  /** How many moves are played out, and how far, both sides counted. */
  moves: 12, plies: 8,
  /** Places to come up behind the enemy, for an ant that digs. */
  strikes: 4,
  /** Then the best of those again, further. */
  finalists: 4, finalPlies: 20,
  timeBudgetMs: 2500,
  /** What it is all worth in the end. */
  weights: { ...SEASONED, check: 60 },
};

/** Who plays on from there, on both sides. Quick, because it plays hundreds of turns a tip. */
export const QUICK: Profile = {
  ...PROFILES.normal, weights: SEASONED, depth: 1, branching: 10, searchAbility: false,
  march: { turns: 3, caution: 1 }, lookout: true, digs: true, nodeBudget: 400, timeBudgetMs: 1000,
};
/** Who offers the coach a move it might not have thought of. */
const ADVISER: Profile = { ...QUICK, depth: 3, branching: 8, nodeBudget: 3000, timeBudgetMs: 400 };

interface Plan { cast?: { at?: Coord }; action?: Action }

const asMove = (a: Action): Move => a.kind === "rally" ? { do: "rally", to: a.to } : { do: a.kind, from: a.from, to: a.to };

/** Play a plan for real. An ability that does nothing leaves the plan unplayable. */
function carryOut(state: GameState, me: Player, plan: Plan, ctx: ActionContext, into?: Move[]): EngineEvent[] | null {
  const events: EngineEvent[] = [];
  state.current = me;
  if (plan.cast) {
    const { at } = plan.cast;
    const cast = activateAbility(state, me, ctx.mods[me], { target: at ?? null, foe: ctx.mods[otherPlayer(me)] });
    if (!cast.length) return null;
    events.push(...cast);
    into?.push(at ? { do: "ability", at } : { do: "ability" });
  }
  if (plan.action && !state.over) {
    const done = applyAction(state, plan.action, ctx);
    if (!done.length) return null;
    events.push(...done);
    into?.push(asMove(plan.action));
  }
  return events;
}

export function coachTurn(state: GameState, me: Player, ctx: ActionContext, into?: Move[]): EngineEvent[] {
  if (state.over) return [];
  return carryOut(state, me, bestPlan(state, me, ctx), ctx, into) ?? [];
}

/** Any of them, the coach included. */
export function takeTurn(state: GameState, me: Player, who: Thinks, ctx: ActionContext, into?: Move[]): EngineEvent[] {
  return who === "coach" ? coachTurn(state, me, ctx, into) : aiTurn(state, me, who, ctx, into);
}

export function bestPlan(state: GameState, me: Player, ctx: ActionContext): Plan {
  const start = snapshot(state), deadline = Date.now() + COACH.timeBudgetMs;
  const worth = (): number => evaluate(state, me, ctx.mods, COACH.weights);
  /** Make it, and let the two of them play on. Null for one that cannot be made. */
  const playOut = (plan: Plan, plies: number): number | null => {
    try {
      if (!carryOut(state, me, plan, ctx)) return null;
      if (!state.over) endTurn(state, ctx.mods);
      // The road there counts as well as the end of it: a lead that lasts beats a late one.
      let along = 0, seen = 0;
      for (let i = 0; i < plies && !state.over; i++) {
        playTurn(state, state.current, QUICK, ctx);
        if (!state.over) endTurn(state, ctx.mods);
        if (i % 4 === 3) { along += worth(); seen++; }
      }
      const end = worth();
      return state.over || !seen ? end : (end + along / seen) / 2;
    } finally { restore(state, start); }
  };

  const score = (plans: Plan[], plies: number): { plan: Plan; value: number }[] => {
    const out: { plan: Plan; value: number }[] = [];
    for (const plan of plans) {
      if (out.length && Date.now() > deadline) break;
      const value = playOut(plan, plies);
      if (value !== null) out.push({ plan, value });
    }
    return out.sort((a, b) => b.value - a.value);
  };

  const first = score(candidates(state, me, ctx), COACH.plies), [top] = first;
  if (!top) return {};
  if (top.value > WIN / 2 || Date.now() > deadline) return top.plan;
  const [best] = score(first.slice(0, COACH.finalists).map((f) => f.plan), COACH.finalPlies);
  return (best ?? top).plan;
}

/** Every move there is from here, the best looking first, by what each leaves behind. */
function likeliest(state: GameState, player: Player, ctx: ActionContext): { action: Action; value: number }[] {
  const here = snapshot(state), rated: { action: Action; value: number }[] = [];
  for (const { action } of generate(state, player, ctx, { ...PROFILES.hard.gen, limit: 60, complete: true })) {
    state.current = player;
    applyAction(state, action, ctx);
    if (!state.over) endTurn(state, ctx.mods);
    rated.push({ action, value: evaluate(state, player, ctx.mods, COACH.weights) });
    restore(state, here);
  }
  return rated.sort((a, b) => b.value - a.value);
}

/** The moves worth playing out: what a thoughtful player would do first, then the likeliest looking. */
function candidates(state: GameState, me: Player, ctx: ActionContext): Plan[] {
  const start = snapshot(state), plans: Plan[] = [], seen = new Set<string>();
  const add = (plan: Plan): void => {
    const name = JSON.stringify(plan);
    if (!seen.has(name)) { seen.add(name); plans.push(plan); }
  };
  const likely = (cast: Plan["cast"], most: number): void => {
    for (const { action } of likeliest(state, me, ctx).slice(0, most)) add({ ...(cast ? { cast } : {}), action });
  };

  const played: Move[] = [];
  playTurn(state, me, ADVISER, ctx, played);
  restore(state, start);
  const cast = played.find((m) => m.do === "ability"), act = played.find((m) => m.do !== "ability" && m.do !== "end");
  if (played.length) add({
    ...(cast?.do === "ability" ? { cast: cast.at ? { at: cast.at } : {} } : {}),
    ...(act ? { action: asAction(act) } : {}),
  });

  const ready = abilityReady(state, me), kind = abilityOf(state, me).kind;
  likely(undefined, ready ? Math.ceil(COACH.moves / 2) : COACH.moves);
  if (ready && abilitySpendsTurn(kind)) {
    const at = whereToDig(state, me, ctx);
    if (at) add({ cast: { at } });
    for (const s of strikes(state, me, ctx).slice(0, COACH.strikes)) add({ cast: { at: s.at } });
    for (const t of tunnelTargets(state, me).filter((t) => state.grid[t.r]?.[t.c]?.terrain === "resource").slice(0, 2)) add({ cast: { at: { c: t.c, r: t.r } } });
  } else if (ready) {
    state.current = me;
    if (activateAbility(state, me, ctx.mods[me], { foe: ctx.mods[otherPlayer(me)] }).length) {
      if (state.over) add({ cast: {} }); else likely({}, Math.ceil(COACH.moves / 2));
    }
    restore(state, start);
  }
  // Against an ant that digs, and is about to: troops on the joint it would come up beside.
  const foe = otherPlayer(me);
  if (abilityOf(state, foe).kind === "tunnel" && state.cooldown[foe] <= 1) {
    for (const cut of new Set(strikes(state, foe, ctx).slice(0, COACH.strikes).map((s) => tileAt(state, s.cut.c, s.cut.r)))) {
      const from = cut && neighbours(state, cut).filter((n) => n.owner === me && isConnected(state, n) && n.soldiers > KEEP_NORMAL)
        .sort((a, b) => b.soldiers - a.soldiers)[0];
      if (cut && from) add({ action: { kind: "move", from: { c: from.c, r: from.r }, to: { c: cut.c, r: cut.r } } });
    }
  }
  add({});
  return plans;
}

function asAction(m: Move): Action {
  if (m.do === "rally") return { kind: "rally", to: m.to };
  if (m.do === "move" || m.do === "travel") return { kind: m.do, from: m.from, to: m.to };
  throw new Error(`not an action: ${m.do}`);
}
