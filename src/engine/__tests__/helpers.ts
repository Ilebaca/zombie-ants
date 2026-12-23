import {
  actionTargets, allTiles, canActFrom, clearBoard, createGame, distance, nestTile, otherPlayer,
  rallyTargets, tile, travelTargets, tunnelTargets,
} from "../index";
import type { GameState, Move, Player, SpeciesId, Structure, Terrain } from "../index";
import type { MapId } from "../config";

/** A blank board with no colonies placed, for precise rule tests. */
export function blankGame(map: MapId = "small", species: Record<Player, SpeciesId> = { you: "fire", ai: "fire" }): GameState {
  // The hive's terrain stays: most rule tests want the middle of the map to be what the
  // real map has there, and the ones that do not clear it themselves.
  //
  // AND THE PLAYER ALWAYS MOVES FIRST HERE. A live match flips a coin for it
  // (`startsFirst`), and `canActFrom` gates every action on whose turn it is — so a test
  // board left to the coin would refuse half its own moves depending on the map's default
  // seed, which is a landmine rather than a test.
  return clearBoard(createGame({ map, species, first: "you" }), true);
}

export interface PlaceOpts {
  owner?: Player | null;
  struct?: Structure;
  soldiers?: number;
  terrain?: Terrain;
  guard?: number;
  tunnel?: boolean;
}

/** Put a tile in a precise state. Returns the tile. */
export function put(state: GameState, c: number, r: number, o: PlaceOpts) {
  const t = tile(state, c, r);
  if (o.terrain !== undefined) t.terrain = o.terrain;
  if (o.owner !== undefined) t.owner = o.owner;
  if (o.struct !== undefined) t.struct = o.struct;
  if (o.soldiers !== undefined) t.soldiers = o.soldiers;
  if (o.guard !== undefined) t.guard = o.guard;
  if (o.tunnel !== undefined) t.tunnel = o.tunnel;
  return t;
}

/** Corner coordinates well away from the central hive, so tests don't hit it by accident. */
export const CORNER = { c: 1, r: 1 };

/** Something legal to do, leaning towards fighting so the match goes somewhere. */
export function anyMove(state: GameState, rand: () => number): Move {
  const p = state.current;
  // Most of the time: march the biggest army at the enemy nest, so matches END.
  const foe = nestTile(state, otherPlayer(p));
  if (foe && rand() < 0.55) {
    const army = allTiles(state).filter((t) => t.owner === p && canActFrom(state, t))
      .sort((a, b) => b.soldiers - a.soldiers)[0];
    const to = army && actionTargets(state, army).filter((t) => distance(t, army) === 1)
      .sort((a, b) => distance(a, foe) - distance(b, foe))[0];
    if (army && to) return { do: "move", from: { c: army.c, r: army.r }, to };
  }
  if (rand() < 0.35 && state.cooldown[p] <= 0) {
    if (state.species[p] !== "ghost") return { do: "ability" };
    const spots = tunnelTargets(state, p);
    const at = spots[Math.floor(rand() * spots.length)];
    if (at) return { do: "ability", at: { c: at.c, r: at.r } };
  }
  if (rand() < 0.1) {
    const to = rallyTargets(state, p)[0];
    if (to) return { do: "rally", to: { c: to.c, r: to.r } };
  }
  const from = allTiles(state).filter((t) => t.owner === p && canActFrom(state, t));
  const src = from[Math.floor(rand() * from.length)];
  if (!src) return { do: "end" };
  const far = travelTargets(state, src);
  if (far.length && rand() < 0.3) {
    return { do: "travel", from: { c: src.c, r: src.r }, to: far[Math.floor(rand() * far.length)]! };
  }
  const near = actionTargets(state, src).filter((t) => distance(t, src) === 1);
  const to = near[Math.floor(rand() * near.length)];
  return to ? { do: "move", from: { c: src.c, r: src.r }, to } : { do: "end" };
}
