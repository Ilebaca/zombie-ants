/**
 * INFINITE: one group of ants climbing a board that never ends, with lava under it.
 *
 * A mode of its own beside the 9x9, sharing its arithmetic (`fight`, the colony's own
 * attack and defence, research, chambers and traits) and none of its rules. Troops are both
 * health and strength: a fight spends them, food and nests give them back.
 *
 * TWO THINGS ARE SPENT. TROOPS go on fights and on nothing else, ever: not on moving, however
 * far, and not on standing beside an enemy. The LEAD, the free rows between the ants and the lava, goes on every
 * turn that does not climb. Neither is any use without the other.
 *
 * Nothing here is random once a run has its seed: the rows are generated from it in order,
 * so the same seed and the same moves are the same run (PROJECT_GUIDE.md §4.1).
 *
 * The figures live here and not in `config.ts`, because everything in that file is hashed
 * into `rulesId` and the 9x9 has not changed.
 */
import { fight, traitBoost } from "./combat";
import { TRAVEL_RANGE, chamberGain } from "./config";
import { nextInt, nextRandom } from "./random";
import { combatResearch, cooldownChance } from "./research";
import { SPECIES } from "./species";
import { key } from "./types";
import type { AbilityKind, PlayerMods, SpeciesId } from "./types";

export const INFINITE = {
  /** Tiles across. */
  width: 7,
  /** Troops a run starts with, before any chamber. */
  start: 40,
  /** Seconds to choose a move, and while a storm is overhead. */
  seconds: 10,
  stormSeconds: 5,
  /** Free rows under the ants at the start, and the most they can ever be ahead by. */
  lead: 4,
  leadMax: 5,
  /** The furthest one move can carry them, as on the 9x9. */
  reach: TRAVEL_RANGE,
  /** Every figure on the board grows by this much a row, theirs and the ants' food alike... */
  growth: 1.012,
  /** ...and enemies start this far behind the food and pull ahead of it by this much a row. */
  easy: 0.55,
  harder: 1 / 55,
  /** ...and then faster, so no colony is ever strong enough to climb for ever. */
  steeper: 1 / 170,
  /** Finding the troops doubled gets this much rarer with every row climbed (`doubling`). */
  rarer: 1 / 150,
  /** Points: a row climbed, a tile covered, a queen beaten. */
  rowPoints: 10,
  tilePoints: 1,
  queenPoints: 50,
  /** How long the surprises last, in turns. */
  coolTurns: 3,
  stormTurns: 4,
  quakeTurns: 2,
  /** Turns between one use of an ability and the next, and for the tunnel, which is worth more. */
  cooldown: 8,
  tunnelCooldown: 11,
  /** How long an ability holds, and how deep the ones that reach ahead go. */
  holdTurns: 4,
  garden: 0.25,
  bud: 1.8,
  shieldTurns: 4,
  shield: 0.6,
  abilityRows: 3,
  tunnelRows: 4,
  /** How much of what is on the screen the venom comes down on, and the rows that is when nobody says. */
  venom: 0.2,
  screen: 11,
} as const;

/** What stands on a tile. `mine` is ground the ants have already covered. */
export type ClimbKind =
  | "open" | "mine" | "rock"
  | "ants" | "guard" | "nest" | "queen"
  | "food"
  /** The two good surprises: the lava rests, the troops double. */
  | "cool" | "double"
  /** And the two bad ones: less time to think, and lava that climbs two rows at once. */
  | "storm" | "quake";

export interface ClimbTile {
  kind: ClimbKind;
  /** Enemies on it. */
  troops: number;
  /** What it gives the ants. */
  gain: number;
  /** On covered ground: which sides of it they came in and went out by. */
  sides?: Partial<Record<Side, true>>;
}

export type Side = "up" | "down" | "left" | "right";

export interface At { c: number; r: number }

/** What the colony brings, worked out once from the same upgrades the 9x9 reads. */
export interface Climber {
  attack: number;
  start: number;
  /** Troops hatched every turn, in the board's own growing units. */
  hatch: number;
  /** Multiplies every find: food, nests and queens. */
  forage: number;
  /** Multiplies what a guard is worth in a fight, on top of that. */
  thick: number;
  /** Multiplies what every enemy is worth in a fight. */
  armour: number;
  cooldown: number;
}

export interface ClimbState {
  rng: number;
  species: SpeciesId;
  ants: Climber;
  troops: number;
  c: number;
  r: number;
  /** The highest row that is lava. */
  lava: number;
  turn: number;
  /** Generated rows, by number. Those under the lava are thrown away. */
  rows: Map<number, ClimbTile[]>;
  /** The next row to generate, and what the generator is in the middle of. */
  next: number;
  gap: number;
  land: Land;
  landEnds: number;
  queenRow: number;
  /** Turns each spell has left. */
  cool: number;
  storm: number;
  quake: number;
  shield: number;
  garden: number;
  /** The next move goes underground. */
  dug: boolean;
  cooldown: number;
  best: number;
  most: number;
  tiles: number;
  queens: number;
  over: boolean;
}

/** Kinds of country, so a run keeps changing under the player. */
type Land = "plain" | "rocks" | "nests" | "watch" | "crowd";
const LANDS: readonly Land[] = ["plain", "rocks", "nests", "watch", "crowd"];

/** Odds of each thing on a tile that is neither the way through nor the prize. */
const GROUND: Record<Land, { rock: number; ants: number; guard: number }> = {
  plain: { rock: 0.12, ants: 0.38, guard: 0.06 },
  rocks: { rock: 0.38, ants: 0.3, guard: 0.05 },
  nests: { rock: 0.16, ants: 0.42, guard: 0.05 },
  watch: { rock: 0.14, ants: 0.3, guard: 0.24 },
  crowd: { rock: 0.06, ants: 0.62, guard: 0.05 },
};

/** Everything that happened in a turn, in order, for the screen to play back. */
export type ClimbEvent =
  | { type: "step"; at: At; troops: number }
  | { type: "fight"; at: At; kind: ClimbKind; enemy: number; troops: number }
  | { type: "gain"; at: At; kind: ClimbKind; amount: number; troops: number }
  | { type: "surprise"; at: At; kind: "cool" | "double" | "storm" | "quake" }
  | { type: "hurt"; at: At; lost: number; left: number }
  /** Everything that was on a tile is gone. `lost` is how many enemies that was, if any. */
  | { type: "razed"; at: At; lost: number }
  | { type: "hatch"; amount: number; troops: number }
  | { type: "lava"; rows: number }
  | { type: "over" };

/** The size of everything on a row, in troops. */
const unit = (row: number): number => 10 * INFINITE.growth ** Math.max(0, row);
/** How far ahead of the food the enemies have pulled by a row. */
const press = (row: number): number => INFINITE.easy + row * INFINITE.harder + (row * INFINITE.steeper) ** 2;

/**
 * How much of the first rows' chance of having the troops doubled is left by a row. It used to be all
 * of it for ever, and that is a colony growing by 2% a row against enemies growing by 1.2: whoever went
 * for every one of them was past being beaten by row 500, and climbed for as long as they liked.
 */
export const doubling = (row: number): number => 1 / (1 + Math.max(0, row) * INFINITE.rarer);

const open = (): ClimbTile => ({ kind: "open", troops: 0, gain: 0 });

export function climber(species: SpeciesId, mods: PlayerMods): Climber {
  const s = SPECIES[species];
  const defence = s.def * combatResearch(mods, "cuticle") * traitBoost(mods.defPct);
  return {
    attack: s.atk * combatResearch(mods, "mandible") * traitBoost(mods.atkPct),
    start: INFINITE.start + 3 * chamberGain.royal(mods.royal),
    hatch: 0.02 * chamberGain.brood(mods.brood),
    forage: 1 + 0.04 * chamberGain.cultivate(mods.cultivate),
    thick: 1 - 0.04 * Math.min(10, mods.soldierCaste),
    armour: (1 - 0.01 * Math.min(10, mods.gland)) / defence ** 0.3,
    cooldown: s.ability.kind === "tunnel" ? INFINITE.tunnelCooldown : INFINITE.cooldown,
  };
}

export function startClimb(species: SpeciesId, mods: PlayerMods, seed: number): ClimbState {
  const s: ClimbState = {
    rng: seed | 0, species, ants: climber(species, mods),
    troops: 0, c: 3, r: 0, lava: -1 - INFINITE.lead, turn: 1,
    rows: new Map(), next: -INFINITE.lead, gap: 3, land: "plain", landEnds: 10,
    queenRow: 13, cool: 0, storm: 0, quake: 0, shield: 0, garden: 0, dug: false, cooldown: 3,
    best: 0, most: 0, tiles: 0, queens: 0, over: false,
  };
  s.troops = s.most = s.ants.start;
  // The chance of a sooner ability is rolled once for the run, as it is for a match.
  const sooner = cooldownChance(mods.researchLevel ?? 0) + Math.max(0, Math.min(50, mods.boonPct));
  if (nextRandom(s) * 100 < sooner) s.ants.cooldown--;
  grow(s, INFINITE.leadMax + 20);
  const here = climbTile(s, s);
  if (here) here.kind = "mine";
  return s;
}

/** Make sure every row up to this one exists. */
export function grow(s: ClimbState, upTo: number): void {
  while (s.next <= upTo) {
    s.rows.set(s.next, makeRow(s, s.next));
    s.next++;
  }
}

export const climbTile = (s: ClimbState, at: At): ClimbTile | undefined => s.rows.get(at.r)?.[at.c];

export const hostile = (t: ClimbTile): boolean =>
  t.kind === "ants" || t.kind === "guard" || t.kind === "nest" || t.kind === "queen";

/* ------------------------------------------------------------------ GENERATING */

const pick = (s: ClimbState, lo: number, hi: number): number => lo + nextRandom(s) * (hi - lo);

/**
 * ONE ROW: a cheap way through that keeps moving sideways, a prize that has to be fought
 * for, and whatever the country puts on the rest.
 *
 * The cheap way is what makes a run survivable and the prize is what makes it long, and
 * they are never the same tile. Following the first forever costs the lead, because every
 * sideways step is a turn the lava climbs.
 */
function makeRow(s: ClimbState, r: number): ClimbTile[] {
  const w = INFINITE.width;
  const row = Array.from({ length: w }, open);
  const set = (c: number, kind: ClimbKind, troops: number, gain: number): void => {
    row[c] = {
      kind,
      troops: troops > 0 ? Math.max(1, Math.round(troops * unit(r) * press(r))) : 0,
      gain: gain > 0 ? Math.max(1, Math.round(gain * unit(r))) : 0,
    };
  };
  if (r <= 1) return row;

  if (r >= s.queenRow) {
    // A QUEEN: guards at her sides, and a way round at the edge furthest from her.
    const q = 1 + nextInt(s, w - 2);
    for (let c = 0; c < w; c++) set(c, nextRandom(s) < 0.5 ? "rock" : "ants", 1.3, 0);
    for (let c = 0; c < w; c++) if (row[c]?.kind === "rock") set(c, "rock", 0, 0);
    set(q - 1, "guard", 0.9, 0);
    set(q + 1, "guard", 0.9, 0);
    set(q, "queen", 2.6, 4.2);
    s.gap = q < w / 2 ? w - 1 : 0;
    set(s.gap, "ants", 0.4, 0);
    s.queenRow = r + 11 + nextInt(s, 6);
    return passable(s, r, row);
  }

  if (r >= s.landEnds) {
    s.land = LANDS[nextInt(s, LANDS.length)] ?? "plain";
    s.landEnds = r + 7 + nextInt(s, 6);
  }
  const odds = GROUND[s.land];
  // Fewer empty tiles the higher they get, so the board fills up as well as growing.
  const crowding = Math.min(0.15, r / 1200);
  for (let c = 0; c < w; c++) {
    const roll = nextRandom(s);
    if (roll < odds.rock) set(c, "rock", 0, 0);
    else if (roll < odds.rock + odds.ants + crowding) set(c, "ants", pick(s, 0.5, 1.3), 0);
    else if (roll < odds.rock + odds.ants + crowding + odds.guard) set(c, "guard", 0.9, 0);
  }

  // THE CHEAP WAY drifts, a tile or two at a time, and the bend in it is mostly clear: that is
  // what a long move round a corner is for.
  const bend = s.gap;
  s.gap = Math.max(0, Math.min(w - 1, s.gap + nextInt(s, 5) - 2));
  for (let c = Math.min(bend, s.gap); c <= Math.max(bend, s.gap); c++) {
    if (nextRandom(s) < 0.75) set(c, "open", 0, 0);
  }
  const cheap = nextRandom(s);
  if (cheap < 0.5) set(s.gap, "open", 0, 0);
  else if (cheap < 0.84) set(s.gap, "ants", pick(s, 0.2, 0.4), 0);
  // A bad surprise is only ever laid across the easy way, in plain sight, so it is a price
  // on taking that way rather than something that happens to somebody.
  else set(s.gap, r > 8 ? (nextRandom(s) < 0.5 ? "storm" : "quake") : "open", 0, 0);

  // THE PRIZE, off the cheap way.
  if (nextRandom(s) < (s.land === "nests" ? 0.8 : 0.55)) {
    const at = (s.gap + 1 + nextInt(s, w - 1)) % w;
    const roll = nextRandom(s);
    if (roll < 0.5) set(at, "nest", pick(s, 0.9, 1.4), pick(s, 1.6, 2.4));
    else if (roll < 0.86) set(at, "food", 0, pick(s, 0.4, 0.8));
    else if (roll < 0.95) set(at, "cool", 0, 0);
    else if (nextRandom(s) < doubling(r)) set(at, "double", 0, 0);
    else set(at, "food", 0, pick(s, 0.4, 0.8));
  }
  return passable(s, r, row);
}

/**
 * NO POCKETS. From any tile the ants can stand on there is a way up at most one tile to the
 * side. Further than that and somebody fighting their way
 * along a row would be caught by the lava without having done anything wrong. Checked as
 * each row is made, so it holds for ever.
 */
function passable(s: ClimbState, r: number, row: ClimbTile[]): ClimbTile[] {
  const below = s.rows.get(r - 1);
  if (!below) return row;
  const rock = (list: readonly ClimbTile[], c: number): boolean => (list[c]?.kind ?? "rock") === "rock";
  for (let c = 0; c < INFINITE.width; c++) {
    if (rock(below, c)) continue;
    const up = [c];
    for (const side of [-1, 1]) if (!rock(below, c + side)) up.push(c + side);
    if (up.every((at) => rock(row, at))) row[up[nextInt(s, up.length)] ?? c] = open();
  }
  return row;
}

/* --------------------------------------------------------------------- MOVING */

/** What is left of the ants after an attack on this tile, or 0 when it would finish them. */
function after(s: ClimbState, troops: number, t: ClimbTile): number {
  if (s.dug) return troops;                  // Up from under it, before it knows.
  const enemy = t.troops * s.ants.armour * (t.kind === "guard" ? s.ants.thick : 1) * (s.shield > 0 ? INFINITE.shield : 1);
  const res = fight(troops, s.ants.attack, enemy, 1, 0);
  return res.winner === "atk" ? res.survivors : 0;
}

/** Would they still be standing if they attacked this tile now? */
export const canBeat = (s: ClimbState, t: ClimbTile): boolean => !hostile(t) || after(s, s.troops, t) > 0;

export interface ClimbMove {
  to: At;
  /** Every tile it passes over, ending on `to`. */
  path: At[];
  /** Troops standing at the end of it, or 0 when they would not get there. */
  left: number;
}

/** Ground a long move may cross: everything but rocks and enemies. */
const free = (t: ClimbTile): boolean => !hostile(t) && t.kind !== "rock";

/** Bad surprises on a way, each of which goes off as it is run over. */
const snags = (s: ClimbState, path: readonly At[]): number =>
  path.filter((at) => ["storm", "quake"].includes(climbTile(s, at)?.kind ?? "")).length;

/**
 * EVERYWHERE THEY CAN GO, BY THE 9x9'S OWN RULE (`moveTargets` and `travelTargets`): any
 * tile beside them, to walk onto or to fight for, and any tile up to four steps away round
 * any corner there is, as long as the way there is free. Of the shortest ways to a tile they
 * take the one over the fewest bad surprises, and then the one that leaves most of them. Not down to a row the lava is about to have.
 */
export function climbMoves(s: ClimbState): ClimbMove[] {
  if (s.over) return [];
  const out: ClimbMove[] = [];
  if (s.dug) {
    // Underground: any tile in the next rows, and nothing on the way counts.
    for (let r = s.r + 1; r <= s.r + INFINITE.tunnelRows; r++) {
      for (let c = 0; c < INFINITE.width; c++) {
        const t = climbTile(s, { c, r });
        if (!t || t.kind === "rock") continue;
        out.push({ to: { c, r }, path: [{ c, r }], left: arrive(s, s.troops, t) });
      }
    }
    return out;
  }
  const floor = s.lava + rising(s), seen = new Set([key(s.c, s.r)]);
  let edge: ClimbMove[] = [{ to: { c: s.c, r: s.r }, path: [], left: s.troops }];
  for (let step = 0; step < INFINITE.reach && edge.length; step++) {
    const found = new Map<string, ClimbMove>();
    for (const from of edge) {
      for (const [dc, dr] of [[0, 1], [-1, 0], [1, 0], [0, -1]] as const) {
        const to = { c: from.to.c + dc, r: from.to.r + dr }, at = key(to.c, to.r), t = climbTile(s, to);
        if (!t || t.kind === "rock" || seen.has(at) || (to.r < s.r && to.r <= floor)) continue;
        if (step > 0 && hostile(t)) continue;
        const left = arrive(s, from.left, t), best = found.get(at);
        const path = [...from.path, to], snag = snags(s, path) - (best ? snags(s, best.path) : 0);
        if (!best || snag < 0 || (snag === 0 && left > best.left)) found.set(at, { to, path, left });
      }
    }
    for (const at of found.keys()) seen.add(at);
    out.push(...found.values());
    edge = [...found.values()].filter(({ to }) => free(climbTile(s, to) as ClimbTile));
  }
  return out;
}

/** Troops after stepping onto a tile. A long move costs nothing, as on the 9x9. */
function arrive(s: ClimbState, troops: number, t: ClimbTile): number {
  const left = hostile(t) ? after(s, troops, t) : troops;
  return left <= 0 ? 0 : left + gained(s, t) + (t.kind === "double" ? left : 0);
}

const gained = (s: ClimbState, t: ClimbTile): number =>
  t.gain > 0 ? Math.max(1, Math.round(t.gain * s.ants.forage)) : 0;

/** Is there any move left that they would survive? */
export const canClimb = (s: ClimbState): boolean => climbMoves(s).some((m) => m.left > 0);

/**
 * TAKE A MOVE AND LET THE TURN PASS. Null when it is not a legal one, or when it would
 * finish them while something else would not: a slip of the thumb must not end a run.
 */
export function climb(s: ClimbState, to: At): ClimbEvent[] | null {
  const move = climbMoves(s).find((m) => m.to.c === to.c && m.to.r === to.r);
  if (!move || (!move.left && canClimb(s))) return null;
  const events: ClimbEvent[] = [];
  for (const at of move.path) {
    const t = climbTile(s, at) as ClimbTile;
    const from = { c: s.c, r: s.r };
    s.c = at.c;
    s.r = at.r;
    if (hostile(t)) {
      const enemy = t.troops;
      s.troops = after(s, s.troops, t);
      events.push({ type: "fight", at, kind: t.kind, enemy, troops: s.troops });
      if (s.troops <= 0) return end(s, events);
      if (t.kind === "queen") s.queens++;
    } else {
      events.push({ type: "step", at, troops: s.troops });
    }
    collect(s, at, t, events);
    if (t.kind !== "mine") s.tiles++;
    leaveTrail(s.rows, from, at);
    s.best = Math.max(s.best, at.r);
    s.most = Math.max(s.most, s.troops);
  }
  s.dug = false;
  return pass(s, events);
}

function collect(s: ClimbState, at: At, t: ClimbTile, events: ClimbEvent[]): void {
  const amount = gained(s, t);
  if (amount) {
    s.troops += amount;
    events.push({ type: "gain", at, kind: t.kind, amount, troops: s.troops });
  }
  if (t.kind === "double") {
    events.push({ type: "surprise", at, kind: t.kind });
    events.push({ type: "gain", at, kind: t.kind, amount: s.troops, troops: s.troops * 2 });
    s.troops *= 2;
  } else if (t.kind === "cool" || t.kind === "storm" || t.kind === "quake") {
    events.push({ type: "surprise", at, kind: t.kind });
    // One more than it says, because the turn being played takes one off at its end.
    if (t.kind === "cool") s.cool = Math.max(s.cool, INFINITE.coolTurns);
    if (t.kind === "storm") s.storm = INFINITE.stormTurns + 1;
    if (t.kind === "quake") s.quake = Math.max(s.quake, INFINITE.quakeTurns);
  }
}

/** Cover a tile, and join it to the one they came from if that was right beside it. */
export function leaveTrail(rows: ReadonlyMap<number, ClimbTile[]>, from: At, to: At): void {
  const row = rows.get(to.r), was = rows.get(from.r)?.[from.c], sides = row?.[to.c]?.sides ?? {};
  if (!row) return;
  row[to.c] = { kind: "mine", troops: 0, gain: 0, sides };
  if (Math.abs(to.c - from.c) + Math.abs(to.r - from.r) !== 1) return;
  const [out, into]: [Side, Side] = to.r > from.r ? ["up", "down"]
    : to.r < from.r ? ["down", "up"] : to.c > from.c ? ["right", "left"] : ["left", "right"];
  sides[into] = true;
  if (was) was.sides = { ...was.sides, [out]: true };
}

/** The clock ran out: they stand still and the lava does not. */
export const idle = (s: ClimbState): ClimbEvent[] => (s.over ? [] : pass(s, []));

function end(s: ClimbState, events: ClimbEvent[]): ClimbEvent[] {
  s.over = true;
  events.push({ type: "over" });
  return events;
}

/** Rows the lava will climb at the end of this turn. Rest beats a quake, or it would not be good. */
const rising = (s: ClimbState): number => (s.cool > 0 ? 0 : s.quake > 0 ? 2 : 1);

/** What happens at the end of every turn, in the order the player sees it. */
function pass(s: ClimbState, events: ClimbEvent[]): ClimbEvent[] {
  const hatched = Math.round((s.ants.hatch + (s.garden > 0 ? INFINITE.garden : 0)) * unit(s.r));
  if (hatched > 0) {
    s.troops += hatched;
    events.push({ type: "hatch", amount: hatched, troops: s.troops });
  }
  s.most = Math.max(s.most, s.troops);

  const rise = rising(s);
  const was = s.lava;
  // It never falls further behind than this, however far a march carries them.
  s.lava = Math.max(s.lava + rise, s.r - 1 - INFINITE.leadMax);
  if (s.lava > was) events.push({ type: "lava", rows: s.lava - was });
  if (s.cool > 0) s.cool--;
  else if (s.quake > 0) s.quake--;
  if (s.storm > 0) s.storm--;
  if (s.shield > 0) s.shield--;
  if (s.garden > 0) s.garden--;
  if (s.cooldown > 0) s.cooldown--;
  s.turn++;
  for (const r of s.rows.keys()) if (r < s.lava - 1) s.rows.delete(r);
  if (s.lava >= s.r) return end(s, events);
  grow(s, s.r + 20);
  return events;
}

/* ------------------------------------------------------------------ ABILITIES */

/** What each colony's ability does up here. The names stay the colony's own. */
export const CLIMB_ABILITY: Record<AbilityKind, string> = {
  tunnel: `Your next move goes underground: come up anywhere in the next ${INFINITE.tunnelRows} rows, and take what is there without losing an ant.`,
  bud: "The colony buds: as many new troops at once as a nest would give.",
  leaf: `A leaf wall holds the lava back for ${INFINITE.holdTurns} turns, and its garden feeds you every turn.`,
  fire: `Burns the next ${INFINITE.abilityRows} rows: every enemy there loses half its troops.`,
  swarm: "Eats a fifth of every enemy within two tiles and adds them to yours.",
  fortify: `A shield moves with you: fights cost 40% less for ${INFINITE.shieldTurns} turns.`,
  venom: "Venom rains at random over the whole screen. It wipes out every tile it hits, and you get whatever was there.",
  flee: "The enemies in front of you panic and run, up to two rows ahead.",
};

export const climbReady = (s: ClimbState): boolean => !s.over && s.cooldown === 0 && !s.dug;

/**
 * Use it. It costs no turn, exactly as on the 9x9, and null means it cannot be used yet. `top` is the
 * highest row on the player's screen, for the one that comes down anywhere on it.
 */
export function useClimbAbility(s: ClimbState, top = s.lava + INFINITE.screen): ClimbEvent[] | null {
  if (!climbReady(s)) return null;
  const events: ClimbEvent[] = [];
  const kind = SPECIES[s.species].ability.kind;
  const hurt = (at: At, share: number): number => {
    const t = climbTile(s, at);
    if (!t || !hostile(t)) return 0;
    const lost = Math.min(t.troops - 1, Math.round(t.troops * share));
    if (lost <= 0) return 0;
    t.troops -= lost;
    events.push({ type: "hurt", at, lost, left: t.troops });
    return lost;
  };
  const feed = (amount: number): void => {
    if (amount <= 0) return;
    s.troops += amount;
    events.push({ type: "gain", at: { c: s.c, r: s.r }, kind: "mine", amount, troops: s.troops });
  };
  switch (kind) {
    case "tunnel": s.dug = true; break;
    case "bud": feed(Math.round(INFINITE.bud * unit(s.r))); break;
    case "leaf": s.cool = Math.max(s.cool, INFINITE.holdTurns); s.garden = INFINITE.holdTurns; break;
    case "fortify": s.shield = INFINITE.shieldTurns; break;
    case "fire":
      for (const at of around(s, INFINITE.width, 1, INFINITE.abilityRows)) hurt(at, 0.5);
      break;
    case "swarm": {
      let eaten = 0;
      for (const at of around(s, 2, -2, 2)) eaten += hurt(at, 0.2);
      feed(eaten);
      break;
    }
    case "venom": {
      // Anywhere at all but their own trail, over empty ground too: it is not aimed. Nothing is too
      // big for it, and whatever a tile had to give is theirs as if they had stood on it.
      const pool: At[] = [];
      for (let r = s.lava + 1; r <= Math.min(s.next - 1, Math.max(s.r + 1, top)); r++) {
        for (const [c, t] of (s.rows.get(r) ?? []).entries()) {
          if (t.kind !== "mine" && (c !== s.c || r !== s.r)) pool.push({ c, r });
        }
      }
      for (let left = Math.round(pool.length * INFINITE.venom); left > 0; left--) {
        const at = pool.splice(nextInt(s, pool.length), 1)[0] as At, row = s.rows.get(at.r) as ClimbTile[], t = row[at.c] as ClimbTile;
        events.push({ type: "razed", at, lost: t.troops });
        row[at.c] = open();
        if (t.kind === "queen") s.queens++;
        // A storm or a quake is washed away, and does not go off.
        if (t.kind !== "storm" && t.kind !== "quake") collect(s, at, t, events);
      }
      break;
    }
    case "flee":
      for (const at of around(s, 2, 0, 2)) {
        const t = climbTile(s, at);
        // A queen does not run, and neither does a nest: it is the ants standing on ground.
        if (!t || (t.kind !== "ants" && t.kind !== "guard")) continue;
        events.push({ type: "hurt", at, lost: t.troops, left: 0 });
        s.rows.get(at.r)?.splice(at.c, 1, open());
      }
      break;
  }
  s.cooldown = s.ants.cooldown;
  s.most = Math.max(s.most, s.troops);
  return events;
}

/** The tiles within `side` columns of them, from `lo` to `hi` rows ahead. */
function around(s: ClimbState, side: number, lo: number, hi: number): At[] {
  const out: At[] = [];
  for (let r = s.r + lo; r <= s.r + hi; r++) {
    for (let c = Math.max(0, s.c - side); c <= Math.min(INFINITE.width - 1, s.c + side); c++) {
      if (r > s.lava && (c !== s.c || r !== s.r)) out.push({ c, r });
    }
  }
  return out;
}

/* ---------------------------------------------------------------------- SCORE */

/** Mostly how high they got, with something for the ground they covered and every queen. */
export const climbScore = (s: ClimbState): number =>
  s.best * INFINITE.rowPoints + s.tiles * INFINITE.tilePoints + s.queens * INFINITE.queenPoints;

/** Seconds this turn has. */
export const climbSeconds = (s: ClimbState): number =>
  (s.storm > 0 ? INFINITE.stormSeconds : INFINITE.seconds);

/** A copy to try moves on. */
export const copyClimb = (s: ClimbState): ClimbState => ({
  ...s,
  rows: new Map([...s.rows].map(([r, row]) => [r, row.map((t) => ({ ...t, sides: { ...t.sides } }))])),
});
