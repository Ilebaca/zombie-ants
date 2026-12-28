/**
 * WHAT A PLAYER BRINGS TO A MATCH AGAINST ANOTHER PLAYER.
 *
 * A phone sends the slice of its save that decides how it fights. It does NOT send the
 * result: the server puts the slice through `normalise`, which holds every level and slot
 * inside what the game allows, and works the numbers out itself with the same `modsFrom`
 * the phone uses. An edited save can claim to have earned things; it cannot claim more
 * than the game contains.
 */
import { combatPower, lookById } from "../../engine";
import type { PlayerMods, SpeciesId } from "../../engine";
import { modsFrom, normalise } from "../profile";
import type { Profile } from "../profile";
import type { Person } from "../friends";
import { SKINS } from "../skins";
import { scoreFor } from "../standings";
import { inSeason, rankedScore } from "../ranked";

export type Loadout = Pick<Profile,
  "name" | "avatar" | "avatars" | "colony" | "climb" | "ranked" | "week" | "pass" | "unlocked" | "hill" | "research" | "bag" | "wearing" | "look" | "skins">;

/** The slice of a save that goes with this colony. Spares and other benches stay home. */
export function loadoutFrom(profile: Readonly<Profile>, species: SpeciesId): Loadout {
  const benches = { hill: profile.wearing.hill ?? [], [species]: profile.wearing[species] ?? [] };
  const worn = new Set(Object.values(benches).flat());
  return {
    name: profile.name, avatar: profile.avatar, avatars: profile.avatars, colony: profile.colony, climb: profile.climb, ranked: profile.ranked, week: profile.week,
    pass: profile.pass, unlocked: profile.unlocked, hill: profile.hill,
    research: profile.research[species] ? { [species]: profile.research[species] } : {},
    bag: profile.bag.filter((item) => worn.has(item.uid)),
    wearing: benches, look: profile.look, skins: profile.skins,
  };
}

/** Everything a player is ranked by beside their colony. The week is when theirs began. */
export interface Scores {
  climb: number; week: number; weekColony: number; weekClimb: number;
  /** The season their ranked points are from, and the points: none until they have played in it. */
  season: number; ranked: number;
}

/** A loadout the server has read for itself. */
export interface Fighter {
  person: Omit<Person, "id">;
  /** What the leaderboards go by. */
  scores: Scores;
  mods: PlayerMods;
  power: number;
  level: number;
  look: string | null;
  /** What ranked puts them together by, played or not. */
  points: number;
}

/** Null when they have not unlocked the colony they are asking to field. */
export function readLoadout(raw: unknown, species: SpeciesId): Fighter | null {
  const profile = normalise(raw);
  if (!profile.unlocked.includes(species)) return null;
  const mods = modsFrom(profile, species), ranked = inSeason(profile.ranked);
  const worn = profile.look[species];
  return {
    person: { name: plainName(profile.name), avatar: profile.avatar, colony: profile.colony, species },
    scores: { climb: profile.climb.best, week: profile.week.at, weekColony: scoreFor("colony", "week", profile), weekClimb: scoreFor("climb", "week", profile), season: ranked.season, ranked: rankedScore(ranked) },
    points: ranked.points, mods, power: combatPower(species, mods).total, level: mods.researchLevel ?? 0,
    look: SKINS.on && worn && profile.skins.includes(worn) && lookById(worn)?.species === species ? worn : null,
  };
}

/** Words nobody should have to read on a stranger's nameplate, wherever they sit in one. */
const BARRED = /nigg|fagg|kike|spic\b|chink|retard|rapist|hitler|nazi|cunt|whore|slut|fuck|shit|penis|vagina|porn/i;

/**
 * A name another player is going to see: visible characters, one line, nothing barred.
 * Look-alike digits are read as the letters they stand for before the check.
 */
export function plainName(name: string): string {
  const shown = name.normalize("NFKC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 18).trim();
  const read = shown.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/[013457@$]/g, (d) => ({ 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" })[d] ?? d);
  return !shown || BARRED.test(read) ? "Commander" : shown;
}

