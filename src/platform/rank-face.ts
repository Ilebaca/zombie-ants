/**
 * THE FACE A SEASON OF RANKED LEAVES BEHIND: the mask of the highest league reached in it, with the
 * season's number on it. `rank-3-gold` is Gold in the third. It is a file with nothing under it,
 * because the table of faces is read by nearly everything, the ladder included.
 */
import type { LeagueId } from "./ranked";

/** Every league there is a mask of, as `ranked.ts` has them. A test holds the two together. */
export const MASKS: readonly LeagueId[] =
  ["bronze", "silver", "gold", "emerald", "sapphire", "crimson", "eternal", "mycelium", "divine"];

export interface RankFace { season: number; league: LeagueId; name: string }

export function rankFace(id: string): RankFace | null {
  const [, season, which] = /^rank-([1-9]\d{0,2})-([a-z]+)$/.exec(id) ?? [], league = MASKS.find((m) => m === which);
  return season && league ? { season: Number(season), league, name: league.charAt(0).toUpperCase() + league.slice(1) } : null;
}
export const rankFaceId = (season: number, league: LeagueId): string => `rank-${season}-${league}`;
