/**
 * THE LEADERBOARDS: who has the biggest colony, and who has climbed furthest in Infinite.
 *
 * Real players come from the server (server/people.ts). Until there are enough of them the
 * rest of the places are held by rival colonies, the computer's own, so that a new colony has
 * somebody to overtake from its first day. The rivals are the same on every phone, they grow
 * a little every day, and every real player who turns up takes one of their places.
 */
import { seeded } from "../engine";
import type { SpeciesId } from "../engine";
import { winnings } from "./colony";
import { makeRival } from "./matchmaking";
import { nameKey } from "./names";
import { LEAGUES, rankedScore, seasonBegan, seasonOf, startAfter } from "./ranked";
import type { Ranked } from "./ranked";

export type Board = "colony" | "climb" | "ranked";
/** Everything there ever was, or only this week: troops gained, and the best run, since Monday. */
export type Period = "all" | "week";

const DAY = 86_400_000, WEEK = 7 * DAY;
/** A Monday. A week is the same one everywhere, so it turns over at midnight UTC. */
const MONDAY = Date.UTC(2026, 11, 21);
/** When the week that `now` is in began. */
export const weekOf = (now: number = Date.now()): number => MONDAY + Math.floor((now - MONDAY) / WEEK) * WEEK;
/** Milliseconds of it left. */
export const weekLeft = (now: number = Date.now()): number => weekOf(now) + WEEK - now;

/** What a save keeps of the week it was last played in. */
export interface PlayedWeek {
  at: number;
  /** The colony when the week began. */
  from: number;
  /** The best run of Infinite in it. */
  climb: number;
}

/** What a player has to show on a board. Last week's numbers are nothing this week, and ranked is only ever this season's. */
export function scoreFor(
  board: Board, period: Period, p: { colony: number; climb: { best: number }; ranked: Ranked; week: PlayedWeek }, now: number = Date.now(),
): number {
  if (board === "ranked") return rankedScore(p.ranked, now);
  if (period === "all") return board === "colony" ? p.colony : p.climb.best;
  if (p.week.at !== weekOf(now)) return 0;
  return board === "colony" ? Math.max(0, p.colony - p.week.from) : p.week.climb;
}

export interface Standing {
  id: string;
  name: string;
  species: SpeciesId;
  avatar: string | null;
  score: number;
}

/** What the server says about one board, for the player who asked. */
export interface RealStandings {
  board: Board;
  period: Period;
  /** The best real players, best first. The player who asked may be one of them. */
  top: Standing[];
  /** How many real players are on this board at all, and how many are above whoever asked. */
  total: number;
  above: number;
  /** The names of rivals that real players have since taken. Those rivals are gone. */
  taken?: string[];
}

export interface Placed extends Standing { rank: number; me: boolean }

/** How many places a board shows. */
export const BOARD_SIZE = 100;
/** How many rivals there are while nobody else is. */
export const RIVALS = 90;

const SMALLEST = 130, BIGGEST = 3_200_000;
const FURTHEST = 2600;

interface Rival extends Omit<Standing, "score"> {
  colony: number;
  climb: number;
  /** Wins a day it comes out ahead by. Some have all but stopped playing. */
  pace: number;
  seed: number;
}

let made: Rival[] | null = null;
/** The rivals, in the order they give up their places last. */
function rivals(): readonly Rival[] {
  if (made) return made;
  const names = new Set<string>(), all: Array<Rival & { stays: number }> = [];
  for (let i = 0; i < RIVALS; i++) {
    const rand = seeded(i * 6007 + 41), size = 1 - i / (RIVALS - 1);
    const about = SMALLEST * (BIGGEST / SMALLEST) ** size;
    let one = makeRival(about, [], rand);
    while (names.has(one.name.toLowerCase())) one = makeRival(about, [], rand);
    names.add(one.name.toLowerCase());
    const skill = 0.5 * size + 0.5 * rand();
    all.push({
      id: `rival-${i}`, name: one.name, species: one.species, avatar: one.avatar ?? null,
      colony: Math.round(about * (0.93 + rand() * 0.14)),
      climb: rand() < 0.75 ? Math.round(30 + FURTHEST * skill ** 1.7) : 0,
      pace: rand() < 0.35 ? 0 : 0.05 + rand() * 0.45, seed: i,
      stays: rand(),
    });
  }
  made = all.sort((a, b) => b.stays - a.stays);
  return made;
}

/** What the rivals are called, for whoever knows which of those names a real player has. */
export const rivalNames = (): string[] => rivals().map((r) => r.name);

/** How far through the week `at` it is, a few hours at a time. */
const through = (at: number, now: number): number => Math.min(1, Math.max(0, Math.floor((now - at) / (DAY / 8)) / 56));

/** What a rival's colony puts on in a week, up to now. No two weeks are alike. */
function gained(rival: Rival, at: number, now: number): number {
  if (at < MONDAY) return 0;
  const rand = seeded(rival.seed * 131 + (at - MONDAY) / WEEK * 7907 + 5);
  return Math.round(winnings(rival.colony) * 7 * rival.pace * (0.3 + rand() * 1.4) * through(at, now));
}

/** A rival's best run this week, once the day it was made on has come. */
function ran(rival: Rival, at: number, now: number): number {
  const rand = seeded(rival.seed * 389 + (at - MONDAY) / WEEK * 6133 + 11), day = rand();
  return rand() < 0.7 && day * 0.85 < through(at, now) ? Math.round(rival.climb * (0.35 + rand() * 0.65)) : 0;
}

/** Where a rival ends a season: a crowd in the middle leagues, and a few past the top of them. */
function finish(rival: Rival, season: number): number {
  const rand = seeded(rival.seed * 211 + season * 4409 + 17);
  const top = (LEAGUES[LEAGUES.length - 1] as { from: number }).from;
  return Math.round(top * (0.08 + 1.25 * (0.6 * rival.climb / FURTHEST + 0.4 * rand()) ** 1.6));
}

/** A rival's ranked points: from where last season left it to where this one will, a few hours at a time. */
function rankedPoints(rival: Rival, now: number): number {
  const season = seasonOf(now), began = seasonBegan(season);
  const from = season > 1 ? startAfter(finish(rival, season - 1)) : 0, to = Math.max(from, finish(rival, season));
  const gone = Math.min(1, Math.max(0, Math.floor((now - began) / (DAY / 6)) / ((seasonBegan(season + 1) - began) / (DAY / 6))));
  return Math.round(from + (to - from) * gone ** 0.8);
}

/** One rival's score. All time is what it was counted at and every week since, so the two agree. */
function scoreOf(rival: Rival, board: Board, period: Period, now: number): number {
  if (board === "ranked") return rankedPoints(rival, now);
  const at = weekOf(now);
  if (board === "climb") return period === "all" ? rival.climb : ran(rival, at, now);
  if (period === "week") return gained(rival, at, now);
  let colony = rival.colony;
  for (let week = MONDAY; week <= at; week += WEEK) colony += gained(rival, week, now);
  return colony;
}

/** A board as it stands: the places on it, and the player's own, on it or below it. */
export function placesOn(
  board: Board, period: Period, me: Standing, real: RealStandings | null, now: number = Date.now(),
): { list: Placed[]; mine: Placed | null } {
  const people = new Set([me.name, ...(real?.taken ?? []), ...(real?.top ?? []).map((p) => p.name)].map(nameKey));
  const held = rivals().filter((r) => !people.has(nameKey(r.name))).slice(0, Math.max(0, RIVALS - (real?.total ?? 0)))
    .map((r): Standing => ({ id: r.id, name: r.name, species: r.species, avatar: r.avatar, score: scoreOf(r, board, period, now) }))
    .filter((r) => r.score > 0);
  const others = [...held, ...(real?.top ?? []).filter((p) => p.id !== me.id)];
  const playing = me.score > 0;
  const list = [...others, ...(playing ? [me] : [])]
    // Level with somebody, the player is above them: that is what catching up looks like.
    .sort((a, b) => b.score - a.score || Number(b === me) - Number(a === me) || (a.id < b.id ? -1 : 1))
    .map((one, i): Placed => ({ ...one, rank: i + 1, me: one === me }));
  const listed = list.find((p) => p.me);
  if (!listed) return { list: list.slice(0, BOARD_SIZE), mine: null };
  // Real players the server counted above but did not list are still above.
  const above = held.filter((r) => r.score > me.score).length + (real?.above ?? 0);
  const mine = { ...listed, rank: Math.max(listed.rank, above + 1) };
  return { list: list.slice(0, BOARD_SIZE).map((p) => (p.me ? mine : p)), mine };
}
