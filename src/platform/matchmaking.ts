/**
 * THE COMPUTER OPPONENT, for when there is nobody to play (platform/online/service.ts).
 *
 * After its wait it seats a bot from the roster for the player's own chapter. A bot has a
 * name, a colony and a portrait like anyone else; its skill and equipment are assigned by
 * campaignOpponent when the match opens.
 *
 * The roster is GENERATED, not typed out: twenty per chapter across the road's fifty is a
 * thousand names, and a table that long is a thousand chances to leave one stale when the
 * road is retuned. It is derived from the chapter number instead, so the same chapter
 * always fields the same twenty and a player meets a familiar ladder rather than noise.
 */

import { seeded } from "../engine";
import type { SpeciesId } from "../engine";
import { ROAD_CHAPTERS, ROAD_CHAPTER_STOPS, chapterOf, stopColony } from "./road";
import { RIVAL_NAMES, rivalAvatar } from "./rival";

/** Who is across the board: what the plate says, and what the board is dressed in. */
export interface Opponent {
  name: string;
  colony: number;
  species: SpeciesId;
  /** Player identity, independent of the species being fielded. */
  avatar?: string | null;
  /** False for a bot the search seated when nobody answered. */
  human: boolean;
  /** What a person brought with them. A bot's are worked out when its match opens. */
  power?: number;
  level?: number;
  look?: string | null;
}

/** How long the search waits for a person before it seats a bot. */
export const SEARCH_MS = 5000;

/** How many bots stand in for each chapter of the road. */
export const BOTS_PER_CHAPTER = 20;

/**
 * The twenty who play this chapter.
 *
 * Their colonies are spread across the chapter's OWN band — from its first rung to the
 * next chapter's — so a player matched here meets someone their own size, which is what a
 * ranked ladder would serve them and what makes the plate on the board mean anything.
 */
export function botsForChapter(chapter: number): Opponent[] {
  const at = Math.max(1, Math.min(ROAD_CHAPTERS, Math.round(chapter)));
  const low = stopColony((at - 1) * ROAD_CHAPTER_STOPS + 1);
  const high = stopColony(at * ROAD_CHAPTER_STOPS + 1);
  const rand = seeded(0x9e3779b9 ^ (at * 0x85ebca6b));

  const out: Opponent[] = [];
  for (let i = 0; i < BOTS_PER_CHAPTER; i++) {
    const stem = RIVAL_NAMES[Math.floor(rand() * RIVAL_NAMES.length)] as string;
    const tag = 11 + Math.floor(rand() * 89);
    const roster: SpeciesId[] = at === 1 ? ["fire"]
      : at < 8 ? ["fire", "leafcutter", "carpenter"]
        : at < 16 ? ["fire", "leafcutter", "carpenter", "ghost", "pharaoh"]
          : ["fire", "leafcutter", "carpenter", "ghost", "pharaoh", "army", "bullet"];
    const species = roster[Math.floor(rand() * roster.length)] as SpeciesId;
    out.push({
      name: `${stem}${tag}`,
      colony: Math.round(low + (high - low) * rand()),
      species,
      avatar: rivalAvatar(`${stem}${tag}`),
      human: false,
    });
  }
  return out;
}

/** Seats a bot once the wait is over. `signal` is the player walking away from it. */
export class LocalMatchmaker {
  constructor(private wait = SEARCH_MS, private pick = Math.random) {}

  find(colony: number, signal?: AbortSignal): Promise<Opponent> {
    const roster = botsForChapter(chapterOf(colony));
    const bot = roster[Math.floor(this.pick() * roster.length)] as Opponent;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(bot), this.wait);
      signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("search cancelled", "AbortError"));
      });
    });
  }
}
