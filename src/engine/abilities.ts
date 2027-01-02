/**
 * The eight species abilities.
 *
 * An ability is a free extra action: it does NOT consume the turn — except Tunnelling, which
 * does (`abilitySpendsTurn`, PROJECT_GUIDE.md §4.10) — and it goes on cooldown only if it fired.
 * Every one returns EngineEvent[] like any other action — the engine still never animates.
 *
 * Scatter effects use the seeded generator on GameState, never `Math.random()`, so search
 * and replays stay deterministic (see random.ts).
 */
import {
  BUD_MIN, BUD_SHARE, DIGGERS, FIRE_TURNS, FLEE_REACH, FORTIFY_GAIN, FORTIFY_TURNS,
  KEEP_NORMAL, LEAF_TURNS, RESEARCH_MAX, SWARM_BITE, VENOM_TURNS,
} from "./config";
import {
  allTiles, isHiveTerrain, neighbours, nestTile, otherPlayer, tileAt,
} from "./board";
import { isConnected, pruneAllVeins, recomputeConnectivity } from "./connectivity";
import { addEffect, clearHarm, effectAt, garrisonOf, isSheltered, strike, strikeEffect, takesArmour } from "./effects";
import { speciesOf } from "./species";
import { shuffle } from "./random";
import { NEUTRAL_MODS, PERMANENT } from "./types";
import { turned } from "./weekend-rules";
import type {
  Ability, Coord, EngineEvent, GameState, Player, PlayerMods, Tile,
} from "./types";
import { blockedByEnemyLeaf, checkWipe, promote } from "./actions";

/** The share of a bordering garrison the Army Ant devours per cast, before research. */
export { SWARM_BITE } from "./config";

/* ------------------------------------------------------- RESEARCH SCALING */

/** Legacy Reservoir effects apply only to records created before unified levels. */
const abilityLevel = (mods: PlayerMods): number => mods.researchLevel === undefined ? mods.reservoir : 0;

/**
 * Cooldown, shortened by exactly one turn at max research — and by one more if the
 * colony's traits WON their roll for this match (state.boon, drawn once at createGame).
 *
 * The roll is not made here. A chance re-rolled on every cast would bring the same
 * ability back at a different speed each time, which reads as a bug rather than as luck,
 * and the AI's search would see a different answer from the board it is searching.
 */
export function abilityCooldown(ability: Ability, mods: PlayerMods, boon = 0): number {
  const cut = (abilityLevel(mods) >= RESEARCH_MAX ? 1 : 0) + (boon > 0 ? 1 : 0);
  return Math.max(2, ability.cooldown - cut);
}

/** Each level hits slightly harder. */
const power = (mods: PlayerMods): number => 1 + 0.06 * abilityLevel(mods);

/** At most +1 turn of duration or +1 tile of reach. */
const bonus = (mods: PlayerMods): number => Math.floor(abilityLevel(mods) / 3);

/**
 * TOTAL permanent leaf walls this player may ever hold — not per cast (PROJECT_GUIDE.md §5).
 * Leafcutter only, and only from Reservoir level 2 upward: 1/2/3.
 */
function permanentLeafCap(state: GameState, p: Player, mods: PlayerMods): number {
  if (speciesOf(state.species[p]).ability.kind !== "leaf") return 0;
  return Math.min(3, Math.max(0, abilityLevel(mods) - 1));
}

export const abilityOf = (state: GameState, p: Player): Ability =>
  speciesOf(state.species[p]).ability;

export function abilityReady(state: GameState, p: Player): boolean {
  return state.cooldown[p] <= 0 && !state.over;
}

/**
 * Does casting this cost the turn?
 *
 * An ability is normally a free extra action. Tunnelling is the exception: it lands five
 * workers on any empty tile on the board, which IS the move — a colony that could dig a
 * beachhead behind the enemy line and then still play its turn was getting two moves where
 * every other species gets one. The rule lives here rather than in the screen because the
 * AI has to obey it as well, and it used to cast and march in the same turn.
 */
export const abilitySpendsTurn = (kind: Ability["kind"]): boolean => kind === "tunnel";

/**
 * Is what this side's ability did still going on? Only for the ones that last: Fungal Garden
 * while its walls stand (a permanent one is ground by then, and what a withered one leaves
 * behind is not the wall), Venom Rain while it burns, Fortify while the colony is braced.
 */
export function abilityLasting(state: GameState, p: Player): boolean {
  const { kind } = speciesOf(state.species[p]).ability;
  if (kind === "fortify") return state.shield[p] > 0;
  if (kind !== "leaf" && kind !== "venom") return false;
  return state.effects.some((e) => e.kind === kind && e.owner === p && e.left > 0 && e.left < PERMANENT);
}

/* --------------------------------------------------------------- HELPERS */

/** Your connected tiles that touch an enemy, a wild tile or the hive. */
export function frontline(state: GameState, p: Player): Tile[] {
  const enemy = otherPlayer(p);
  return allTiles(state).filter((t) => {
    if (t.owner !== p || !isConnected(state, t)) return false;
    return neighbours(state, t).some(
      (n) => n.owner === enemy || (n.owner === null && n.terrain !== "blocked"),
    );
  });
}

/** Soldiers that could leave their tile without emptying it. */
export function sparePool(state: GameState, p: Player): number {
  let n = 0;
  for (const t of allTiles(state)) {
    if (t.owner === p && isConnected(state, t)) n += Math.max(0, t.soldiers - KEEP_NORMAL);
  }
  return n;
}

/**
 * Muster `n` workers from the colony, largest garrisons first.
 * Nothing is created from nothing: if the colony cannot pay, nothing is taken.
 */
function payWorkers(state: GameState, p: Player, n: number): boolean {
  if (sparePool(state, p) < n) return false;
  const tiles = allTiles(state).filter((t) => t.owner === p && isConnected(state, t));
  for (let need = n; need > 0; need--) {
    // The fullest tile that can SPARE one. Every tile holds one back, so stopping at
    // the first with none to give would take some workers and dig nothing.
    const spare = tiles.filter((t) => t.soldiers > KEEP_NORMAL);
    if (!spare.length) return false;
    spare.reduce((most, t) => (t.soldiers > most.soldiers ? t : most)).soldiers--;
  }
  return true;
}

/** Empty, unguarded ground a gallery may be dug to. */
/**
 * Where a gallery may surface.
 *
 * A leaf wall is ground nothing can cross — `blockedByEnemyLeaf` stops every move, attack
 * and travel onto one. Digging under it and popping up inside was the one way through, and
 * that made the wall a wall for everyone except a Ghost. The tunnel is not a loophole in
 * the wall; it is a way past the ARMY standing in front of it.
 *
 * Takes the digging player because a leaf only blocks the other side: your own wall is
 * ground you may still surface on.
 */
export function tunnelTargets(state: GameState, p: Player): Coord[] {
  return allTiles(state)
    .filter((t) => t.owner === null && t.guard === 0
      && (t.terrain === "ground" || t.terrain === "resource")
      && !walledAgainst(state, t, p))
    .map((t) => ({ c: t.c, r: t.r }));
}

/** Is there an enemy leaf wall on this tile? Mirrors `blockedByEnemyLeaf` in actions.ts. */
function walledAgainst(state: GameState, t: Tile, p: Player): boolean {
  const wall = effectAt(state, t.c, t.r, "leaf");
  return wall !== undefined && wall.owner === otherPlayer(p);
}

/** Any captured ground/resource tile becomes a producing stable. Nests keep their role. */
export interface AbilityOptions {
  /** Tunnelling only: the tile the player tapped. The AI picks its own if omitted. */
  target?: Coord | null;
  /** The other colony's research, which softens what lands on it. */
  foe?: PlayerMods;
}

/* ------------------------------------------------------------ ACTIVATION */

/**
 * Fire `p`'s ability. Returns [] if it had no legal effect — the caller should treat that
 * as "nothing happened" and leave the cooldown alone.
 */
export function activateAbility(
  state: GameState, p: Player, mods: PlayerMods, opts: AbilityOptions = {},
): EngineEvent[] {
  if (!abilityReady(state, p)) return [];
  const ability = abilityOf(state, p);
  const events: EngineEvent[] = [];

  const { foe = NEUTRAL_MODS } = opts;
  let fired = false;
  switch (ability.kind) {
    case "bud":     fired = castBud(state, p, mods, events); break;
    case "leaf":    fired = castLeaf(state, p, mods, events); break;
    case "fire":    fired = castFire(state, p, foe, events); break;
    case "swarm":   fired = castSwarm(state, p, mods, events); break;
    case "fortify": fired = castFortify(state, p, mods, events); break;
    case "venom":   fired = castVenom(state, p, mods, foe, events); break;
    case "flee":    fired = castFlee(state, p, mods, events); break;
    case "tunnel":  fired = castTunnel(state, p, opts.target ?? null, events); break;
  }
  if (!fired) return [];

  state.cooldown[p] = Math.ceil(abilityCooldown(ability, mods, state.boon[p]) / turned(state.rule).recharge);
  events.unshift({ type: "abilityCast", owner: p, kind: ability.kind, name: ability.name });

  /*
   * An ability finishes the way an action does (§4.5): dangling trails prune, then supply
   * lines are rebuilt. It used to only rebuild, so a cast that cleared the tile anchoring a
   * trail — terror pheromone pushing the outpost on the end of it away — left the loose
   * veins standing until somebody happened to move, which looked like the rule firing a
   * turn late.
   *
   * The §5 warning is about pruning DURING the flee walk, while garrisons are mid-relocation
   * and tiles are briefly in states the rules never produce. Once here, the board has
   * settled and the ordinary rule applies.
   */
  pruneAllVeins(state, events);
  recomputeConnectivity(state);
  checkWipe(state, events);
  return events;
}

/* ------------------------------------------------------------- THE NINE */

/** Pharaoh — every tile with 40+ troops seeds a new colony next door, for free. */
function castBud(state: GameState, p: Player, mods: PlayerMods, events: EngineEvent[]): boolean {
  const buds: Array<{ spot: Tile; count: number }> = [];
  for (const t of allTiles(state)) {
    if (t.owner !== p || t.soldiers < BUD_MIN) continue;
    const room = neighbours(state, t).filter((n) => n.guard === 0 && !buds.some((b) => b.spot === n));
    const spot = room.find((n) => n.owner === null && n.terrain === "ground" && !blockedByEnemyLeaf(state, n, p))
      ?? room.find((n) => n.owner === p && n.struct === "vein");
    if (spot) buds.push({ spot, count: Math.max(2, Math.round(t.soldiers * BUD_SHARE * power(mods))) });
  }
  for (const b of buds) {
    b.spot.owner = p;                     // the parent loses nothing — this is budding, not splitting
    b.spot.soldiers = b.count;
    promote(b.spot);
    events.push({ type: "budded", at: { c: b.spot.c, r: b.spot.r }, owner: p, count: b.count });
  }
  return buds.length > 0;
}

/**
 * Leafcutter — walls the border with leaves and armours the tiles behind them.
 *
 * At most ONE fresh leaf per cast becomes permanent, and only while the player's running
 * total is under their cap (PROJECT_GUIDE.md §5). Permanent leaves may pair but never cluster 3+.
 */
function castLeaf(state: GameState, p: Player, mods: PlayerMods, events: EngineEvent[]): boolean {
  const cap = permanentLeafCap(state, p, mods);
  let permanentHeld = state.effects.filter(
    (e) => e.kind === "leaf" && e.owner === p && e.left >= PERMANENT,
  ).length;

  const turns = LEAF_TURNS + bonus(mods);
  const seen = new Set<string>();
  const fresh: Tile[] = [];

  for (const t of frontline(state, p)) {
    for (const n of neighbours(state, t)) {
      if (n.owner === null && n.terrain === "ground" && !effectAt(state, n.c, n.r, "leaf")) {
        const k = `${n.c},${n.r}`;
        if (!seen.has(k)) {
          seen.add(k);
          addEffect(state, n.c, n.r, "leaf", p, turns);
          fresh.push(n);
          events.push({ type: "effectApplied", at: { c: n.c, r: n.r }, kind: "leaf", owner: p, turns });
        }
      }
    }
    // the garden armours the border immediately, not only once the walls wither —
    // but never a vein, which cannot defend and only draws a shield (`takesArmour`)
    if (takesArmour(t) && !effectAt(state, t.c, t.r, "armor")) {
      addEffect(state, t.c, t.r, "armor", p, turns);
      events.push({ type: "effectApplied", at: { c: t.c, r: t.r }, kind: "armor", owner: p, turns });
    }
  }

  if (permanentHeld < cap && fresh.length) {
    const isPermanent = (c: number, r: number): boolean => {
      const e = effectAt(state, c, r, "leaf");
      return !!e && e.left >= PERMANENT;
    };
    for (const n of shuffle(state, [...fresh])) {
      const touching = neighbours(state, n).filter((nb) => isPermanent(nb.c, nb.r)).length;
      if (touching >= 2) continue;                        // would make a cluster of 3+
      const e = effectAt(state, n.c, n.r, "leaf");
      if (!e) continue;
      e.left = PERMANENT;
      permanentHeld++;
      break;                                              // exactly one new permanent leaf per cast
    }
  }
  // Fresh armour is a successful cast even when there is no empty ground for a leaf.
  // Otherwise the board changes but no cooldown or replay move records that change.
  return events.length > 0;
}

/** Fire Ant — the border ignites. Burns enemies, wild garrisons and the hive alike. */
function castFire(state: GameState, p: Player, foe: PlayerMods, events: EngineEvent[]): boolean {
  const caught = new Set<Tile>();
  for (const t of allTiles(state)) {
    if (t.owner !== p || !isConnected(state, t)) continue;
    for (const n of neighbours(state, t)) {
      if (n.terrain === "blocked") continue;
      if (isSheltered(n)) continue;                       // nests and tunnel mouths
      if (n.owner === p) continue;
      caught.add(n);
    }
  }
  for (const t of caught) strikeEffect(state, t, "fire", p, FIRE_TURNS, foe, events);
  return caught.size > 0;
}

/**
 * Army Ant — bordering garrisons are devoured into the colony.
 *
 * It eats whatever is standing next to it, not only the enemy: a wild guard and the neutral
 * hive are meat as well, and an enemy VEIN is destroyed outright — it holds no garrison, so
 * a percentage of it is a percentage of nothing and the bite fell straight through the one
 * thing on the board that cannot defend itself (PROJECT_GUIDE.md §4.4).
 *
 * Targets are snapshotted at cast time. Resolving while mutating let a tile captured by
 * the bite seed new targets, and the swarm cascaded across the whole map (PROJECT_GUIDE.md §5).
 */
function castSwarm(state: GameState, p: Player, mods: PlayerMods, events: EngineEvent[]): boolean {
  const enemy = otherPlayer(p);
  const targets: Array<{ from: Tile; into: Tile }> = [];

  for (const t of allTiles(state)) {
    if (isSheltered(t) || t.terrain === "blocked") continue;         // nests and tunnel mouths
    const vein = t.owner === enemy && t.struct === "vein";
    const meat = (t.owner === enemy || t.owner === null) && garrisonOf(t) > 0;
    if (!vein && !meat) continue;
    const into = neighbours(state, t).find((n) => n.owner === p && n.struct !== "nest");
    if (into) targets.push({ from: t, into });
  }

  for (const { from, into } of targets) {
    const previous = from.owner;
    // "Is this a hive tile?" nearly always means "is this the NEUTRAL hive?" (PROJECT_GUIDE.md §5a).
    const wildHive = !from.owner && isHiveTerrain(from);
    const had = garrisonOf(from);
    const bite = Math.max(1, Math.round(had * Math.min(0.50, SWARM_BITE * power(mods))));
    const hit = strike(from, bite);

    if (previous && !hit.lost && hit.wiped) {                        // a vein: nothing to eat
      events.push({ type: "veinPruned", at: { c: from.c, r: from.r }, owner: previous });
      continue;
    }
    if (!hit.lost) continue;

    into.soldiers += hit.lost;                                       // devoured, not just killed
    // TROOPS LANDING ON A VEIN PROMOTE IT (PROJECT_GUIDE.md §4.6), and a swarm devouring INTO one
    // is troops landing on it. Without this the colony grew a vein carrying a garrison —
    // a number on a tile the rules say holds none, which then ate the next bite as well
    // and climbed every cast. `promote` is the one function that owns the rule (§7).
    promote(into);
    events.push({
      type: "devoured",
      at: { c: from.c, r: from.r }, into: { c: into.c, r: into.r }, owner: p, count: hit.lost,
    });
    /*
     * Emptying the queen does NOT hand her over. The surge is a contest that has to be
     * walked into (§4.7) — claiming her here would grant it from an ability, and skip the
     * whole capture path.
     */
    if (hit.wiped && !wildHive) {
      from.owner = p;
      from.soldiers = 1;
      promote(from);
      events.push({ type: "capture", at: { c: from.c, r: from.r }, owner: p, from: "R", previous });
    }
  }
  return targets.length > 0;
}

/** Carpenter — the whole colony braces, and the frontline thickens. Veins are skipped. */
function castFortify(state: GameState, p: Player, mods: PlayerMods, events: EngineEvent[]): boolean {
  state.shield[p] = FORTIFY_TURNS + bonus(mods);
  for (const t of frontline(state, p)) {
    if (t.struct !== "stable" && t.struct !== "nest") continue;    // never a vein (PROJECT_GUIDE.md §4.5)
    const gained = Math.max(2, Math.round(t.soldiers * FORTIFY_GAIN * power(mods)));
    t.soldiers += gained;
    events.push({ type: "fortified", at: { c: t.c, r: t.r }, owner: p, gained });
  }
  return true;
}

/**
 * Bullet Ant — a scattershot barrage over the whole board, unreliable on purpose.
 * Your own tiles are immune, and no nest or tunnel mouth can be hit.
 */
function castVenom(state: GameState, p: Player, mods: PlayerMods, foe: PlayerMods, events: EngineEvent[]): boolean {
  const pool = allTiles(state).filter((t) => t.terrain !== "blocked" && !isSheltered(t));
  shuffle(state, pool);
  const hits = Math.max(8, Math.min(20, Math.round(pool.length * 0.10)));
  const turns = VENOM_TURNS + bonus(mods);

  for (const t of pool.slice(0, hits)) {
    if (t.owner === p) continue;                                    // never your own colony
    strikeEffect(state, t, "venom", p, turns, foe, events);
  }
  return true;                                                      // the barrage always launches
}

/**
 * Demon — terror pheromone. Mobile enemy garrisons within reach flee directly away.
 *
 * A panicked garrison RUNS: one tile at a time, along a single axis, stopping the moment it
 * is clear of the colony that scared it, hits something it cannot cross, or has run the
 * ability's reach. The port inherited a walk that stepped DIAGONALLY (nothing else on this
 * board does), passed straight through rocks, walls and the caster's own tiles, and measured
 * "am I clear yet?" against the caster's whole colony — so a single far-flung outpost could
 * drag a garrison seven tiles across the map out of a three-tile ability. It read as a
 * teleport rather than a rout.
 *
 * Flee relocates garrisons ONLY. It must never prune veins or break structure: doing so
 * destroyed trails and detached units (PROJECT_GUIDE.md §5). Veins, tunnels, resources, nests and
 * hive tiles cannot be pushed.
 *
 * A CUT-OFF TILE CASTS NO FEAR. `mine` was every tile this colony owned, connected or not,
 * and both halves of the ability measure against it — which enemy garrisons panic, and
 * which way each of them runs. So one stranded outpost on the far side of the board,
 * producing nothing and defending nothing (§4.2), panicked a garrison nowhere near the
 * colony and shoved it in a direction that made no sense from anything the player could
 * see. That is most of what "terror is bugged" was.
 */
function castFlee(state: GameState, p: Player, mods: PlayerMods, events: EngineEvent[]): boolean {
  const enemy = otherPlayer(p);
  const reach = FLEE_REACH + bonus(mods);
  const mine = allTiles(state).filter((t) => t.owner === p && isConnected(state, t));
  if (!mine.length) return false;

  const distanceToMe = (c: number, r: number): number => {
    let best = 99;
    for (const t of mine) best = Math.min(best, Math.abs(c - t.c) + Math.abs(r - t.r));
    return best;
  };
  const canLandOn = (c: number, r: number): boolean => {
    const t = tileAt(state, c, r);
    if (!t) return false;
    if (t.terrain === "blocked" || isHiveTerrain(t)) return false;
    if (t.owner === p || t.struct === "nest") return false;
    // A wild garrison holds its ground: running onto one left the tile owned by the fleeing
    // colony with a neutral garrison still sitting on it, which is not a state that exists.
    if (t.guard > 0) return false;
    // A leaf wall stops everything (PROJECT_GUIDE.md §4.3), and being pushed is no exception.
    if (blockedByEnemyLeaf(state, t, enemy)) return false;
    return true;
  };

  const fleers = allTiles(state).filter((t) => {
    if (t.owner !== enemy || isSheltered(t)) return false;
    if (t.struct === "vein") return false;                          // trails stay put
    if (isHiveTerrain(t) || t.terrain === "blocked") return false;
    if (t.terrain === "resource") return false;                     // dug-in resources can't be pushed
    return distanceToMe(t.c, t.r) <= reach;
  });
  if (!fleers.length) return false;

  const sources = new Set(fleers.map((t) => `${t.c},${t.r}`));
  const placements = new Map<string, number>();

  for (const e of fleers) {
    // Which way is "away": the axis it is most offset along from the nearest tile of mine.
    // One axis only — a garrison cutting diagonally across the board is the one movement
    // this game never makes. The direction is fixed before the run rather than recomputed
    // each step, or a colony with tiles on both sides sends it oscillating between them.
    let nearest = mine[0] as Tile;
    let best = 99;
    for (const t of mine) {
      const d = Math.abs(e.c - t.c) + Math.abs(e.r - t.r);
      if (d < best) { best = d; nearest = t; }
    }
    const dc = Math.sign(e.c - nearest.c), dr = Math.sign(e.r - nearest.r);
    const alongC = Math.abs(e.c - nearest.c) >= Math.abs(e.r - nearest.r);
    const first: [number, number] = alongC ? [dc || 1, 0] : [0, dr || 1];
    const second: [number, number] = alongC ? [0, dr] : [dc, 0];
    const usable = (d: [number, number]): boolean =>
      (d[0] !== 0 || d[1] !== 0) && canLandOn(e.c + d[0], e.r + d[1]);
    const dir = usable(first) ? first : (usable(second) ? second : null);

    // It runs at most as far as the fear reaches, and stops the moment it is clear of the
    // colony — a rout, not a teleport to the far side of the board.
    let tc = e.c, tr = e.r;
    if (dir) {
      for (let step = 0; step < reach; step++) {
        const nc = tc + dir[0], nr = tr + dir[1];
        if (!canLandOn(nc, nr)) break;
        tc = nc; tr = nr;
        if (distanceToMe(tc, tr) > reach) break;
      }
    }
    const k = `${tc},${tr}`;
    placements.set(k, (placements.get(k) ?? 0) + e.soldiers);
    // Read before anything is placed, so it describes the ground as the runner found it.
    const landing = tileAt(state, tc, tr);
    events.push({
      type: "fled",
      from: { c: e.c, r: e.r },
      to: tc === e.c && tr === e.r ? null : { c: tc, r: tr },
      owner: enemy,
      count: e.soldiers,
      claimed: landing?.owner !== enemy,
    });
  }

  // vacate every tile that actually emptied — but only garrisons, never structure
  for (const e of fleers) {
    if (placements.has(`${e.c},${e.r}`)) continue;
    e.owner = null; e.soldiers = 0; e.struct = null; e.guard = 0; e.hidden = false;
  }

  for (const [k, soldiers] of placements) {
    const parts = k.split(",");
    const t = tileAt(state, Number(parts[0]), Number(parts[1]));
    if (!t) continue;
    const base = t.owner === enemy && !sources.has(k) ? t.soldiers : 0;
    t.owner = enemy;
    t.soldiers = base + soldiers;
    promote(t);
    t.hidden = false;
  }
  return true;
}

/** Ghost — dig a gallery anywhere. The mouth is always connected, and its workers may march on. */
function castTunnel(state: GameState, p: Player, target: Coord | null, events: EngineEvent[]): boolean {
  let best: Tile | null = target ? tileAt(state, target.c, target.r) ?? null : null;

  if (!best) {
    // AI: a beachhead as close to the enemy nest as possible, but never on top of it.
    const foe = nestTile(state, otherPlayer(p));
    let bestDistance = Infinity;
    for (const v of tunnelTargets(state, p)) {
      const t = tileAt(state, v.c, v.r);
      if (!t) continue;
      if (!foe) { best ??= t; continue; }
      const d = Math.abs(t.c - foe.c) + Math.abs(t.r - foe.r);
      if (d < 1) continue;
      if (d < bestDistance) { bestDistance = d; best = t; }
    }
  }

  if (!best || best.owner !== null || best.guard > 0) return false;
  if (best.terrain !== "ground" && best.terrain !== "resource") return false;
  if (walledAgainst(state, best, p)) return false;         // no surfacing inside a wall
  if (!payWorkers(state, p, DIGGERS)) return false;                      // the diggers march from your own tiles

  best.owner = p;
  best.tunnel = true;
  best.struct = "stable";
  best.soldiers = DIGGERS;
  best.hidden = false;
  clearHarm(state, best.c, best.r);                        // dug through ground already burning
  events.push({ type: "tunnelDug", at: { c: best.c, r: best.r }, owner: p });
  return true;
}
