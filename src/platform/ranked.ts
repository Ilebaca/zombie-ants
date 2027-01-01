/**
 * RANKED: the 9x9 for points instead of troops, over a season of three months.
 *
 * THE LADDER is eight leagues of three divisions and Divine at the end, which has no top. It is
 * 10,000 points long and a win is always worth the same, so it can be counted in the head; what
 * changes on the way up is what a defeat costs. That is the whole of the difficulty curve:
 *
 *   a defeat costs a quarter of a win in Bronze and four fifths of one in Divine, so an even
 *   record climbs everywhere, quickly at the bottom and slowly at the top.
 *
 * Somebody who wins as often as each league expects of them (`target`) needs about 450 matches to
 * reach Divine: five a day for a season. Two a day end it in Crimson. `ranked.test.ts` plays
 * whole seasons and holds the numbers to that.
 *
 * NOBODY FALLS OUT OF A LEAGUE. A division can be lost and a league cannot, so a bad evening has
 * an end to it and every league reached is a thing finished.
 *
 * Both ends import this: the phone keeps its own points, and the server puts people together by
 * them (server/lobby.ts). Pure arithmetic, and the only clock in it is the one handed to it.
 */
import { chapterOf } from "./road";

export type LeagueId = "bronze" | "silver" | "gold" | "emerald" | "sapphire" | "crimson" | "eternal" | "mycelium" | "divine";

export interface League {
  id: LeagueId;
  name: string;
  /** Where it starts. */
  from: number;
  /** How long each of its divisions is. Divine has none. */
  divisions: readonly number[];
  /** What a defeat costs here. */
  loss: number;
  /** How often a player should be winning here. Computer opponents are picked to make it so. */
  target: number;
  /** The weakest computer opponent met here, however often the player loses (`strength`). */
  least: number;
}

const TABLE: ReadonlyArray<readonly [LeagueId, string, readonly number[], number, number, number]> = [
  ["bronze", "Bronze", [150, 200, 250], 20, 0.70, -0.5],
  ["silver", "Silver", [250, 250, 250], 30, 0.68, -0.45],
  ["gold", "Gold", [300, 350, 350], 38, 0.66, -0.38],
  ["emerald", "Emerald", [400, 400, 400], 46, 0.64, -0.35],
  ["sapphire", "Sapphire", [450, 450, 500], 52, 0.62, -0.2],
  ["crimson", "Crimson", [500, 500, 500], 56, 0.58, 0],
  ["eternal", "Eternal", [550, 550, 600], 60, 0.54, 0.25],
  ["mycelium", "Mycelium", [600, 600, 650], 62, 0.51, 0.45],
  ["divine", "Divine", [], 64, 0.50, 0.6],
];

export const LEAGUES: readonly League[] = TABLE.reduce<League[]>((all, [id, name, divisions, loss, target, least]) => {
  const last = all[all.length - 1];
  const from = last ? last.from + last.divisions.reduce((a, b) => a + b, 0) : 0;
  return [...all, { id, name, from, divisions, loss, target, least }];
}, []);

export const DIVINE = LEAGUES.length - 1;
/** What a win pays, in every league. */
export const RANKED_WIN = 80;
/** The most a match is worth more or less for who it was against, and how far apart that takes. */
const SWING = 20, SWING_OVER = 1000;
/** More than anybody could have. A save that says so is not believed past it. */
export const RANKED_MOST = 200_000;

/** Which league these points are in, as a place in `LEAGUES`. */
export function leagueAt(points: number): number {
  let at = 0;
  while (at < DIVINE && points >= (LEAGUES[at + 1] as League).from) at++;
  return at;
}

export interface Place {
  league: League;
  /** Its place in `LEAGUES`. */
  at: number;
  /** 1 to 3, the third being the highest. Divine is always 1. */
  division: number;
  /** Where this division starts, and where the next begins. Divine goes on for ever. */
  from: number;
  to: number;
}

export function placeOf(points: number): Place {
  const at = leagueAt(points), league = LEAGUES[at] as League;
  let from = league.from, division = 1;
  for (const wide of league.divisions.slice(0, -1)) {
    if (points < from + wide) break;
    from += wide;
    division++;
  }
  const wide = league.divisions[division - 1];
  return { league, at, division, from, to: wide === undefined ? Infinity : from + wide };
}

/** Divine has no divisions and no end, and so a step every so many points. */
export const DIVINE_STEP = 1000;
/** Which step this is, counted from the bottom: three to a league, and then Divine's. */
export function rungOf(points: number): number {
  const { league, at, division } = placeOf(points);
  return at * 3 + (at === DIVINE ? Math.floor((points - league.from) / DIVINE_STEP) : division - 1);
}
/** The league a step is in. */
export const leagueOf = (rung: number): League => LEAGUES[Math.min(DIVINE, Math.floor(rung / 3))] as League;

const NUMERALS = ["I", "II", "III"] as const;
export const numeral = (division: number): string => NUMERALS[division - 1] ?? "";
/** "Gold II", or plain "Divine". */
export const placeName = ({ league, division }: Place): string =>
  league.divisions.length ? `${league.name} ${numeral(division)}` : league.name;

/* ---------------------------------------------------------------------- THE SEASON */

/** The first one began a few days early, and runs to the end of March with the rest of its quarter. */
const FIRST = { year: 2027, opened: Date.UTC(2026, 11, 28) };
const quarters = (now: number): number => {
  const d = new Date(now);
  return (d.getUTCFullYear() - FIRST.year) * 4 + Math.floor(d.getUTCMonth() / 3);
};
/** Which season it is. Every one is a quarter of the year, the same one everywhere. */
export const seasonOf = (now: number = Date.now()): number => Math.max(1, quarters(now) + 1);
export const seasonBegan = (season: number): number => (season <= 1 ? FIRST.opened : Date.UTC(FIRST.year, (season - 1) * 3, 1));
/** Milliseconds of it left. */
export const seasonLeft = (now: number = Date.now()): number => Math.max(0, seasonBegan(seasonOf(now) + 1) - now);

/** How many leagues back a new season starts: a way up again, and never the whole of it. */
const STEP_BACK = 3;
export const startAfter = (points: number): number => (LEAGUES[Math.max(0, leagueAt(points) - STEP_BACK)] as League).from;

/* -------------------------------------------------------------------- A PLAYER'S OWN */

export interface Ranked {
  season: number;
  points: number;
  /** This season's. */
  games: number;
  wins: number;
  /**
   * How strong a computer opponent this player is met with. 0 plays like the first chapter's and 1
   * like the last one's; below that it is worse equipped as well, and above it better equipped
   * than the player (`kitOf`). It finds them as they play.
   * Null before the first match, when it is guessed from how far their colony has come.
   */
  strength: number | null;
  /** What the last season came to, and the highest step of it, until they have been told. */
  ended: { season: number; points: number; best: number } | null;
  /** The highest step reached this season (`rungOf`). What is under it has been won already. */
  best: number;
  /** Steps won and not taken yet, whatever season they are from (rank-prizes.ts). */
  owed: number[];
  /** The week they last played in, and how many they won in it. */
  week: { at: number; wins: number };
}

export const newRanked = (now: number = Date.now()): Ranked =>
  ({ season: seasonOf(now), points: 0, games: 0, wins: 0, strength: null, ended: null, best: 0, owed: [], week: { at: 0, wins: 0 } });

/** The same, in the season it is now. Whatever was missed in between is taken a season at a time. */
export function inSeason(r: Ranked, now: number = Date.now()): Ranked {
  const season = seasonOf(now);
  if (r.season >= season) return r;
  let { points } = r;
  for (let s = r.season; s < season && points > 0; s++) points = startAfter(points);
  return {
    ...newRanked(now), points, strength: r.strength, owed: r.owed, week: r.week, best: rungOf(points),
    ended: r.games ? { season: r.season, points: r.points, best: r.best } : r.ended,
  };
}

/** What they stand on the board with: nothing until they have played in this season. */
export const rankedScore = (r: Ranked, now: number = Date.now()): number => (r.season === seasonOf(now) && r.games ? r.points : 0);

/** What a match against somebody on `theirs` points does to these, before the floor under the league. */
export function swing(points: number, theirs: number | null, won: boolean): number {
  const gap = theirs === null || !Number.isFinite(theirs) ? 0 : Math.max(-1, Math.min(1, (theirs - points) / SWING_OVER));
  const by = Math.round(gap * SWING);
  return won ? RANKED_WIN + by : by - (LEAGUES[leagueAt(points)] as League).loss;
}

export const WEAKEST = -0.5, STRONGEST = 1.5;
/** How far one match moves the next opponent, and how much further while they are still a guess. */
const STEP = 0.07, FIRST_STEP = 0.35, GUESSING = 12;

/** How strong the next computer opponent is. */
export function strengthOf(r: Ranked, colony: number): number {
  const { least } = LEAGUES[leagueAt(r.points)] as League;
  const guess = Math.min(0.6, (chapterOf(colony) - 1) / 49);
  return Math.max(least, Math.min(STRONGEST, r.strength ?? guess));
}

/** What that strength is, as an opponent: how well it plays, and how much more or less it has. */
export const kitOf = (strength: number): { chapter: number; extra: number } => ({
  chapter: 1 + Math.round(Math.max(0, Math.min(1, strength)) * 49),
  extra: strength < 0 ? strength / 2 : Math.max(0, strength - 1),
});

/**
 * A finished match. The points are the league's rules. The strength goes up on a win by the share
 * of matches that should be lost here, and down on a defeat by the share that should be won: the
 * two only cancel out for somebody winning exactly as often as they should, whoever they are.
 */
export function rankedAfter(r: Ranked, won: boolean, theirs: number | null, colony: number): Ranked {
  const { from, target } = LEAGUES[leagueAt(r.points)] as League;
  const step = r.strength === null || r.games < GUESSING ? FIRST_STEP : STEP;
  const strength = strengthOf(r, colony) + step * (won ? 1 - target : -target);
  return {
    ...r, ended: null,
    points: Math.min(RANKED_MOST, Math.max(from, r.points + swing(r.points, theirs, won))),
    games: r.games + 1, wins: r.wins + Number(won),
    strength: Math.round(Math.max(WEAKEST, Math.min(STRONGEST, strength)) * 1000) / 1000,
  };
}

/** The last step, and more waiting to be taken than a player who never looked would have in years. */
const RUNGS = rungOf(RANKED_MOST), OWED_MOST = 200;

/** A save's own, whatever is in it. */
export function rankedOf(raw: unknown): Ranked {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Ranked>;
  const int = (v: unknown, max: number, or = 0): number =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : or;
  const points = int(r.points, RANKED_MOST), here = rungOf(points), week = (r.week && typeof r.week === "object" ? r.week : {}) as Partial<Ranked["week"]>;
  const ended = r.ended && typeof r.ended === "object"
    ? { season: int(r.ended.season, 1000), points: int(r.ended.points, RANKED_MOST), best: int(r.ended.best, RUNGS, rungOf(int(r.ended.points, RANKED_MOST))) } : null;
  // A save from before there was anything on the steps is owed every one it has climbed.
  const steps = typeof r.best === "number" ? (Array.isArray(r.owed) ? r.owed : []) : Array.from({ length: here }, (_, i) => i + 1);
  return {
    best: Math.max(here, int(r.best, RUNGS)),
    owed: steps.filter((s): s is number => Number.isInteger(s) && s >= 0 && s <= RUNGS).slice(-OWED_MOST),
    week: { at: int(week.at, 1e15), wins: int(week.wins, 1e5) },
    season: int(r.season, 1000), points, games: int(r.games, 1e6), wins: int(r.wins, 1e6),
    strength: typeof r.strength === "number" && Number.isFinite(r.strength) ? Math.max(WEAKEST, Math.min(STRONGEST, r.strength)) : null,
    ended: ended?.season ? ended : null,
  };
}

/** Where a computer opponent says it stands: somewhere about here. */
export const rivalPoints = (points: number, rand: () => number = Math.random): number =>
  Math.max(0, Math.round(points + (rand() - 0.5) * 500));

/**
 * How often to look for a person before the computer sits down. Two people win half each, so low
 * down, where everybody is meant to win more than they lose, some matches are the computer's.
 */
export const wantsPerson = (points: number, rand: () => number = Math.random): boolean =>
  rand() < Math.min(1, 0.5 + 0.1 * leagueAt(points));
