/**
 * WHAT A NEW AREA BRINGS, read off the tables that decide it: nothing is listed here that
 * the game does not really open, and retuning one of them retunes this with it.
 */
import { GRANARY_LEVELS } from "./granary";
import { fieldOdds } from "./matchmaking";
import { REGION_CHAPTERS, regionOf, roadTraitTier } from "./road";
import { slotsOpen } from "./traits";
import type { TraitTier } from "./traits";

export interface AreaUnlocks {
  /** Faces on this stretch of the road. */
  avatars: number;
  /** More trait slots than the last area had. */
  slots: number;
  /** The level the granary can be dug to now, or null if that has not moved. */
  granary: number | null;
  /** Colonies that start turning up as opponents. */
  rivals: number;
  /** The rarity the Colony Pass pays its traits in now, or null if that has not moved. */
  passTraits: TraitTier | null;
}

const granaryCeiling = (chapter: number): number =>
  GRANARY_LEVELS.filter((l) => l.chapter <= chapter).length;

/** What is open in chapter `to` that was not on arriving in the area `from` belongs to. */
export function areaUnlocks(from: number, to: number, granary: number): AreaUnlocks {
  const before = (regionOf(from) - 1) * REGION_CHAPTERS + 1;
  const ceiling = granaryCeiling(to);
  const fielded = (chapter: number): number => Object.keys(fieldOdds(chapter)).length;
  return {
    avatars: REGION_CHAPTERS,
    slots: slotsOpen(to) - slotsOpen(before),
    granary: ceiling > granaryCeiling(before) && ceiling > granary ? ceiling : null,
    rivals: fielded(to) - fielded(before),
    passTraits: roadTraitTier(to) === roadTraitTier(before) ? null : roadTraitTier(to),
  };
}
