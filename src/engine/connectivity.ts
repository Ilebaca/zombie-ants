import { allTiles, isHiveTerrain, neighbours, nestTile, otherPlayer, razeTile } from "./board";
import { key } from "./types";
import type { EngineEvent, GameState, Player, Tile } from "./types";

/**
 * SUPPLY LINES (PROJECT_GUIDE.md §4.2)
 *
 * A tile is active only if a chain of same-owner tiles — captured tiles OR veins — links it
 * back to that player's nest. A part detached from the queen goes inactive: no production,
 * no income.
 *
 * Tunnel galleries are their own roots: they link back underground and can never be cut off.
 */
export function connectedSet(state: GameState, p: Player): Set<string> {
  const found = new Set<string>();
  const nest = nestTile(state, p);
  const stack: Tile[] = [];

  if (nest) {
    found.add(key(nest.c, nest.r));
    stack.push(nest);
  }

  // Every gallery mouth is an independent root.
  for (const t of allTiles(state)) {
    if (t.owner === p && t.tunnel) {
      const k = key(t.c, t.r);
      if (!found.has(k)) { found.add(k); stack.push(t); }
    }
  }

  while (stack.length) {
    const t = stack.pop() as Tile;
    for (const n of neighbours(state, t)) {
      if (n.owner !== p) continue;
      const k = key(n.c, n.r);
      if (!found.has(k)) { found.add(k); stack.push(n); }
    }
  }
  return found;
}

/**
 * Rebuild the connectivity cache. Call after EVERY action and immediately after effects
 * tick — venom or fire that destroys a connector must deactivate the far side at once.
 */
export function recomputeConnectivity(state: GameState): void {
  state.conn.you = connectedSet(state, "you");
  state.conn.ai = connectedSet(state, "ai");
}

export function isConnected(state: GameState, t: Tile): boolean {
  if (!t.owner) return false;
  if (isHiveTerrain(t)) return true;   // the shared objective is never "cut off"
  if (t.tunnel) return true;           // galleries link back underground
  return state.conn[t.owner].has(key(t.c, t.r));
}

/**
 * DANGLING VEINS COLLAPSE (PROJECT_GUIDE.md §4.5)
 *
 * Two rules, and it took real matches to learn that one of them was not enough.
 *
 * A vein needs at least two same-owner colony neighbours: it is a connector, and a
 * connector with one end joined to nothing is a stub. When it loses an anchor the trail
 * unwinds back to the nearest captured tile, junctions surviving because they keep two or
 * more neighbours.
 *
 * But that rule is LOCAL, and veins can satisfy it by holding on to each other: a loop has
 * two neighbours at every vein whether it leads anywhere or not. First it was a loop cut off
 * from the colony; then, from a real match, one still hanging off it, left behind when the
 * tile it had led to was taken. The attacker had won that ground and it was still spoken for.
 * So a vein must also be ON THE WAY from one captured tile to another (`leads`), and not
 * part of a bulge in the way there (`bulge`).
 *
 * All of it runs to a fixed point, because losing one vein can be what strands the next.
 * A trail a send has just laid is the shortest way between two captured tiles, so none of
 * it can take one of those away.
 *
 * NOTE: never call this from Flee — Flee relocates garrisons and must not break structure.
 */
export function pruneVeins(state: GameState, owner: Player, events: EngineEvent[] = []): EngineEvent[] {
  const destroy = (t: Tile): void => {
    events.push({ type: "veinPruned", at: { c: t.c, r: t.r }, owner });
    razeTile(t);
  };

  const veins = allTiles(state).filter((t) => t.owner === owner && t.struct === "vein");
  const near = (t: Tile): Tile[] => neighbours(state, t).filter((n) => n.owner === owner && (n.struct === "vein" || isCaptured(n)));

  let changed = veins.length > 0;
  while (changed) {
    changed = false;
    // The cheap rule to the end of what it can do, before the ones that have to look further.
    for (const t of veins) {
      if (t.struct === "vein" && near(t).length < 2) { destroy(t); changed = true; }
    }
    if (changed) continue;
    for (const t of veins) {
      if (t.struct !== "vein") continue;
      const gone = leads(t, near) ? bulge(t, near) : [t];
      for (const g of gone) { destroy(g); changed = true; }
    }
  }
  return events;
}

type Near = (t: Tile) => Tile[];
const isCaptured = (t: Tile): boolean => t.struct === "stable" || t.struct === "nest";

/** The shortest way along veins to a captured tile, that tile last, without setting foot on `not`. */
function wayOut(from: Tile, near: Near, not: Tile | null): Tile[] | null {
  const back = new Map<Tile, Tile | null>([[from, null]]);
  for (const cur of back.keys()) {                 // a Map is walked in the order it is filled
    for (const n of near(cur)) {
      if (n === not || back.has(n)) continue;
      back.set(n, cur);
      if (!isCaptured(n)) continue;
      const way: Tile[] = [];
      for (let t: Tile | null = n; t && t !== from; t = back.get(t) ?? null) way.unshift(t);
      return way;
    }
  }
  return null;
}

/**
 * Whether a vein has two ways out that share nothing, to two different captured tiles. If it
 * does not, some one tile is on every way out of it, and what is past that tile leads nowhere.
 */
function leads(vein: Tile, near: Near): boolean {
  if (near(vein).filter(isCaptured).length > 1) return true;
  const way = wayOut(vein, near, null);
  return !!way && way.every((t) => wayOut(vein, near, t) !== null);
}

/**
 * The bulge this vein is part of, if it is in one: a stretch of plain trail that comes back
 * to a vein beside the one it left. Whoever is walking it could have taken that one step.
 */
function bulge(vein: Tile, near: Near): Tile[] {
  const plain = (t: Tile): boolean => { const n = near(t); return n.length === 2 && !n.some(isCaptured); };
  if (!plain(vein)) return [];
  const stretch = [vein], ends: Tile[] = [];
  for (const first of near(vein)) {
    let last = vein, at = first;
    while (plain(at) && !stretch.includes(at)) {
      stretch.push(at);
      const on = near(at).find((n) => n !== last);
      if (!on) break;
      last = at;
      at = on;
    }
    ends.push(at);
  }
  const [a, b] = ends;
  return a && b && (a === b || near(a).includes(b)) ? stretch : [];
}

export function pruneAllVeins(state: GameState, events: EngineEvent[] = []): EngineEvent[] {
  pruneVeins(state, state.host, events);
  pruneVeins(state, otherPlayer(state.host), events);
  return events;
}
