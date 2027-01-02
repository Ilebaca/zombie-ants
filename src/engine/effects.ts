import { isHiveTerrain, neighbours, otherPlayer, razeTile, tileAt } from "./board";
import { FIRE_BITE, LEAF_TURNS, VENOM_BITE } from "./config";
import { recomputeConnectivity } from "./connectivity";
import { PERMANENT } from "./types";
import type { EngineEvent, GameState, Player, PlayerMods, Tile, TileEffect } from "./types";

// The bites live in `config.ts` now, beside the sentences that quote them — re-exported
// here because this is where every caller already looks for them.
export { VENOM_BITE, FIRE_BITE } from "./config";

/** Metapleural Gland softens fire, venom and hive damage by 5% per level. */
export const glandCut = (mods: PlayerMods): number => Math.max(0.25, 1 - mods.gland * 0.025);

/**
 * A VEIN TAKES NO ARMOUR (PROJECT_GUIDE.md §4.4, §4.6).
 *
 * Attacking an enemy vein captures it instantly — the combat path returns before `fight()`
 * is ever reached — so a defence bonus on one can never change a single outcome. What it
 * DOES do is draw: armour is a full-tile plate and a shield badge, so an armoured vein lit
 * a square over a trail that is drawn as a thin bar, and put a shield on the one tile in
 * the game that cannot defend itself.
 *
 * Two paths armour a tile and both have to ask: Fungal Garden armours the frontline at
 * cast time, and a leaf wall leaves armour behind when it withers — a wall is only ever
 * cast on EMPTY ground, but a travel may lay a trail across it before it does.
 *
 * Fortify already skipped veins for the same reason; this is the other half of that rule.
 */
export const takesArmour = (t: Tile): boolean => t.struct !== "vein";

/**
 * Strip armour a tile may no longer wear — called when a trail is laid across it.
 *
 * THE THIRD PATH, and the one the two add-site guards could not cover. Razing a tile does
 * NOT clear the effects on it, and that is deliberate: venom and fire keep burning ground
 * after whatever stood there is gone. Armour is the one effect that belongs to the
 * GARRISON rather than to the ground, so it outlived its tile — and a travel laying a
 * trail over that same square inherited a shield nobody cast there.
 */
export function stripArmour(state: GameState, c: number, r: number): void {
  state.effects = state.effects.filter(
    (e) => !(e.c === c && e.r === r && e.kind === "armor"),
  );
}

/**
 * Leaf walls stand AROUND a colony, never on it. A trail laid across one's own wall pushes
 * it out onto the open ground beside the trail, which is where a cast would have grown it
 * with the trail already there. Call it once the whole trail is down, or the wall is pushed
 * onto ground the trail is about to take.
 *
 * A permanent wall stays the one wall it was: the first piece takes it over and the rest are
 * ordinary, or crossing it would be a way past the cap (PROJECT_GUIDE.md §5).
 */
export function pushWall(state: GameState, under: Tile, owner: Player, events: EngineEvent[]): void {
  const wall = effectAt(state, under.c, under.r, "leaf");
  if (!wall || wall.owner !== owner) return;
  state.effects = state.effects.filter((e) => e !== wall);
  events.push({ type: "effectExpired", at: { c: under.c, r: under.r }, kind: "leaf" });

  const permanent = (t: Tile): boolean => (effectAt(state, t.c, t.r, "leaf")?.left ?? 0) >= PERMANENT;
  let left = wall.left;
  for (const n of neighbours(state, under)) {
    if (n.owner !== null || n.terrain !== "ground" || effectAt(state, n.c, n.r, "leaf")) continue;
    // They may pair and never cluster.
    const holds = left < PERMANENT || neighbours(state, n).filter(permanent).length < 2;
    const turns = holds ? left : LEAF_TURNS;
    addEffect(state, n.c, n.r, "leaf", owner, turns);
    events.push({ type: "effectApplied", at: { c: n.c, r: n.r }, kind: "leaf", owner, turns });
    if (turns >= PERMANENT) left = LEAF_TURNS;
  }
}

export function addEffect(
  state: GameState, c: number, r: number, kind: TileEffect["kind"], owner: Player, turns: number,
): TileEffect {
  const existing = state.effects.find((e) => e.c === c && e.r === r && e.kind === kind);
  if (existing) { existing.left = Math.max(existing.left, turns); return existing; }
  const effect: TileEffect = { c, r, kind, owner, left: turns };
  state.effects.push(effect);
  return effect;
}

/** Put out whatever is burning on a tile. */
export function clearHarm(state: GameState, c: number, r: number): void {
  state.effects = state.effects.filter((e) => !(e.c === c && e.r === r && (e.kind === "fire" || e.kind === "venom")));
}

export function effectAt(state: GameState, c: number, r: number, kind: TileEffect["kind"]): TileEffect | undefined {
  return state.effects.find((e) => e.c === c && e.r === r && e.kind === kind);
}

export interface Hit {
  /** Soldiers actually taken off the tile. */
  lost: number;
  /** The tile lost everything it had: a colony gave it up, a garrison is gone. */
  wiped: boolean;
}

/**
 * WHERE DAMAGE LANDS. Every ability that hurts a tile comes through here.
 *
 * One function because the tile can be four different things, and each of them was getting
 * its own arithmetic somewhere else in the file — which is how veins ended up immune to
 * everything, and how a wild garrison of one soldier ended up immortal.
 *
 *  - A VEIN dies outright. It holds no garrison at all, so a percentage of it is a
 *    percentage of nothing and the hit fell straight through the one thing on the board
 *    that cannot defend itself (PROJECT_GUIDE.md §4.4).
 *  - A tile somebody HOLDS loses soldiers, and is given up when they run out. The
 *    one-soldier floor is about what you may spend (§4.9), not about what can be killed.
 *  - A WILD GARRISON loses guards the same way, and the tile goes back to bare ground.
 *  - The NEUTRAL HIVE loses its garrison the same way. `!t.owner` is what keeps this off
 *    hive tiles a colony is holding — that terrain outlives its ownership (§5a), and a
 *    held tile takes damage through the ordinary path.
 *
 * Nothing here stops at one. A rounding rule that could never take the last soldier left
 * wild guards and hive tiles sitting at 1 forever, which is not a floor anyone designed.
 */
export function strike(t: Tile, amount: number): Hit {
  if (t.owner && t.struct === "vein") {
    razeTile(t);
    return { lost: 0, wiped: true };
  }
  if (amount <= 0) return { lost: 0, wiped: false };

  if (t.owner) {
    const before = t.soldiers;
    t.soldiers = Math.max(0, t.soldiers - amount);
    const wiped = t.soldiers <= 0;
    if (wiped) razeTile(t);
    return { lost: before - t.soldiers, wiped };
  }
  if (t.guard > 0) {
    const before = t.guard;
    t.guard = Math.max(0, t.guard - amount);
    return { lost: before - t.guard, wiped: t.guard === 0 };
  }
  if (isHiveTerrain(t) && t.soldiers > 0) {
    const before = t.soldiers;
    t.soldiers = Math.max(0, t.soldiers - amount);
    // Never "wiped": the queen's tile is still there when her garrison is gone, and the
    // renderer crumbles a wiped tile. Emptying her makes her takeable, not destroyed.
    return { lost: before - t.soldiers, wiped: false };
  }
  return { lost: 0, wiped: false };
}

/**
 * Ground no ability can touch: a nest, and a Ghost's tunnel mouth for as long as it is one
 * (PROJECT_GUIDE.md §4.1). It can still be marched on, and a mouth that is taken is an
 * ordinary tile from then on.
 */
export const isSheltered = (t: Tile): boolean => t.struct === "nest" || t.tunnel;

/** What a tile has standing on it, whoever it belongs to. */
export const garrisonOf = (t: Tile): number => (t.owner ? t.soldiers : t.guard > 0 ? t.guard : t.soldiers);

/** The colony a fire or a cloud of venom is hurting on this tile: nobody, if it is its own. */
const hurts = (e: TileEffect, t: Tile): boolean => t.owner !== e.owner && (e.kind === "fire" || e.kind === "venom");

/**
 * One round of fire or venom, on whatever is standing there.
 *
 * A colony's gland softens it, and small garrisons are wiped out by fire entirely. Your OWN
 * fire still burns what isn't YOURS: wild garrisons and the neutral hive, which have no
 * research to soften it with. `t.owner` decides which, never the terrain: hive terrain stays
 * hive terrain after somebody captures it, and a colony's own fire once burned the hive tiles
 * it was holding. Venom does not choose its targets either (§4.1), so it lands on the wild
 * exactly as hard as on a colony.
 */
function bite(e: TileEffect, t: Tile, foe: PlayerMods, events: EngineEvent[]): void {
  const soft = t.owner ? glandCut(foe) : 1;
  const amount = t.owner && t.struct === "vein" ? 0
    : e.kind === "venom" ? Math.round(VENOM_BITE * soft)
    : t.owner && t.soldiers <= 5 ? t.soldiers
    : Math.max(1, Math.round(garrisonOf(t) * FIRE_BITE * soft));
  const { owner } = t, hit = strike(t, amount);
  if (!hit.lost && !hit.wiped) return;
  events.push({
    type: "effectDamage", at: { c: t.c, r: t.r }, kind: e.kind, lost: hit.lost, wiped: hit.wiped,
    owner,
  });
}

/**
 * Fire or venom lands on a tile, and hurts what is on it there and then. That is the first of
 * its `turns`. The rest are `tickEffects`', one at the start of every turn after it.
 */
export function strikeEffect(
  state: GameState, t: Tile, kind: "fire" | "venom", owner: Player, turns: number, foe: PlayerMods, events: EngineEvent[],
): void {
  const effect = addEffect(state, t.c, t.r, kind, owner, Math.max(1, turns - 1));
  // One that only ever bites once goes on burning for its round, and hurts nobody else.
  if (turns === 1) effect.struck = true;
  events.push({ type: "effectApplied", at: { c: t.c, r: t.r }, kind, owner, turns });
  bite(effect, t, foe, events);
}

/**
 * Resolve damage and age effects at the start of `p`'s turn.
 *
 * Connectivity is rebuilt at the end: an effect that destroys a connector must deactivate
 * everything behind it immediately, not next turn (PROJECT_GUIDE.md §4.2).
 */
export function tickEffects(
  state: GameState, p: Player, mods: PlayerMods, events: EngineEvent[] = [],
): EngineEvent[] {
  if (!state.effects.length) return events;
  for (const e of [...state.effects]) {
    const t = tileAt(state, e.c, e.r);
    // A colony is hurt at the start of its own turn, and the wild at the start of the caster's.
    if (t && !e.struck && hurts(e, t) && (t.owner ?? e.owner) === p) bite(e, t, mods, events);
  }

  // Age effects owned by p; permanent leaf walls never expire.
  for (const e of [...state.effects]) {
    if (e.owner !== p || e.left >= PERMANENT) continue;
    e.left--;
    if (e.left <= 0) {
      // A withered leaf wall leaves defensive armour behind on the tile — unless a trail
      // has since been laid across it, because a vein takes none (`takesArmour`).
      const under = tileAt(state, e.c, e.r);
      if (e.kind === "leaf" && under && takesArmour(under)) {
        addEffect(state, e.c, e.r, "armor", e.owner, LEAF_TURNS);
      }
      state.effects = state.effects.filter((x) => x !== e);
      events.push({ type: "effectExpired", at: { c: e.c, r: e.r }, kind: e.kind });
    }
  }

  recomputeConnectivity(state);
  return events;
}

export const otherOf = otherPlayer;
