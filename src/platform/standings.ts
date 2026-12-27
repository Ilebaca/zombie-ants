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
import { makeRival } from "./matchmaking";

export type Board = "colony" | "climb";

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
  /** The best real players, best first. The player who asked may be one of them. */
  top: Standing[];
  /** How many real players are on this board at all, and how many are above whoever asked. */
  total: number;
  above: number;
}

export interface Placed extends Standing { rank: number; me: boolean }

/** How many places a board shows. */
export const BOARD_SIZE = 100;
/** How many rivals there are while nobody else is. */
export const RIVALS = 90;

const DAY = 86_400_000;
/** The day the rivals' colonies below were counted. */
const COUNTED = Date.UTC(2026, 11, 27);
const SMALLEST = 130, BIGGEST = 3_200_000;
const FURTHEST = 2600, CLIMB_MOST = 3200;

interface Rival extends Omit<Standing, "score"> {
  colony: number;
  climb: number;
  /** How much of what it was it puts on in a day. Some have all but stopped playing. */
  growth: number;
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
      growth: rand() < 0.35 ? 0 : 0.0005 + rand() * 0.002,
      stays: rand(),
    });
  }
  made = all.sort((a, b) => b.stays - a.stays);
  return made;
}

/** One rival's score today. It moves every few hours, a little, and never goes down. */
function scoreOf(rival: Rival, board: Board, now: number): number {
  const days = Math.max(0, Math.floor((now - COUNTED) / (DAY / 8)) / 8);
  if (board === "colony") return Math.round(rival.colony * (1 + rival.growth * days));
  if (!rival.climb) return 0;
  return Math.min(CLIMB_MOST, rival.climb + Math.floor(days * rival.growth * 12) * 11);
}

/** A board as it stands: the places on it, and the player's own, on it or below it. */
export function placesOn(
  board: Board, me: Standing, real: RealStandings | null, now: number = Date.now(),
): { list: Placed[]; mine: Placed | null } {
  const held = rivals().slice(0, Math.max(0, RIVALS - (real?.total ?? 0)))
    .map((r): Standing => ({ id: r.id, name: r.name, species: r.species, avatar: r.avatar, score: scoreOf(r, board, now) }))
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
