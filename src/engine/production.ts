import { GALLERY_GROWTH, GARDEN_GROWTH, PROD, chamberGain } from "./config";
import { allTiles, nestTile } from "./board";
import { isArmoured } from "./combat";
import { isConnected } from "./connectivity";
import { hiveBuffMultiplier } from "./hive";
import { turned } from "./weekend-rules";
import { recordedGrowthFactor } from "./record-rules";
import type { EngineEvent, GameState, Player, PlayerMods, Tile } from "./types";

/** Tiles that generate soldiers. Veins are infrastructure and produce NOTHING. */
function producers(state: GameState, p: Player): Tile[] {
  return allTiles(state).filter((t) => t.owner === p && (t.struct === "stable" || t.struct === "nest"));
}

/** Base output of a single tile, before the shared Hive multiplier. */
function tileOutput(state: GameState, t: Tile, mods: PlayerMods): number {
  const own = t.struct === "nest" ? PROD.nest
    : t.terrain === "resource"
      ? (PROD.resourceStable + chamberGain.cultivate(mods.cultivate)) * turned(state.rule).seams  // Fungal Cultivation
    : PROD.stable;
  return (own + abilityGrowth(state, t)) * turned(state.rule).growth;
}

/** Growth an ability has left on a tile: workers coming up a gallery, a garden behind its wall. */
export const abilityGrowth = (state: GameState, t: Tile): number =>
  (t.tunnel ? GALLERY_GROWTH : 0) + (isArmoured(state, t) ? GARDEN_GROWTH : 0);

/**
 * Income shown in the HUD. Detached tiles contribute nothing — being cut off from the
 * queen is the real cost of overextending (PROJECT_GUIDE.md §4.2).
 */
export function incomeOf(state: GameState, p: Player, mods: PlayerMods): number {
  let income = 0;
  for (const t of producers(state, p)) {
    if (!isConnected(state, t)) continue;
    income += tileOutput(state, t, mods);
  }
  if (state.hive.phase === "buff" && state.hive.owner === p) income *= hiveBuffMultiplier(state);
  income *= recordedGrowthFactor(state, p);
  return Math.round(income) + (nestTile(state, p) ? chamberGain.brood(mods.brood) : 0);
}

/**
 * Apply the shared tile rates. Fractional carry remains readable for archived positions.
 */
export function runProduction(
  state: GameState, p: Player, mods: PlayerMods, events: EngineEvent[] = [],
): EngineEvent[] {
  const rate = recordedGrowthFactor(state, p);
  const surge = state.hive.phase === "buff" && state.hive.owner === p ? hiveBuffMultiplier(state) : 1;
  let gained = 0;

  for (const t of producers(state, p)) {
    if (!isConnected(state, t)) continue;
    const growth = tileOutput(state, t, mods) * surge * rate;
    t.prodAcc += growth;
    const whole = Math.floor(t.prodAcc);
    if (whole > 0) { t.prodAcc -= whole; t.soldiers += whole; gained += whole; }
  }

  // Brood Nursery hatches replacements straight into the queen's chamber.
  const hatched = chamberGain.brood(mods.brood);
  if (hatched > 0) {
    const nest = nestTile(state, p);
    if (nest) { nest.soldiers += hatched; gained += hatched; }
  }

  if (gained > 0) events.push({ type: "production", owner: p, gained });
  return events;
}
