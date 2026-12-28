/**
 * THE COMPUTER OPPONENT, for when there is nobody to play (platform/online/service.ts).
 *
 * It should be as hard to predict as a person. So everybody is made up on the spot, about
 * the player's own size: there is no list to come round again. Skill and equipment are
 * assigned by campaignOpponent when the match opens.
 */

import type { SpeciesId } from "../engine";
import { FREE_AVATARS, AVATAR_IDS } from "./avatars";
import { SPECIES_ORDER, tierOf } from "./catalogue";
import { COLONY_START } from "./colony";
import type { MatchLog } from "./history";
import { REGION_CHAPTERS, chapterOf } from "./road";
import { nameKey } from "./names";
import { rivalName } from "./rival";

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
  /** Ranked points, when that is what is being played for. */
  points?: number;
}

/** The longest a search goes on for before the computer sits down. */
export const SEARCH_MS = 5000;

/** How many different faces go past while the search runs. */
export const REEL = 20;

/** By this chapter every colony is as likely as any other. */
const ALL_EVEN = 16;

/**
 * How likely each colony is to be fielded against a player in this chapter.
 *
 * The three everybody starts with are always even. Rare and exceptional colonies turn up
 * once the first area is behind the player, a third of the time to begin with, and are met
 * as often as anything else later, the way they would be among players who had bought them.
 * The Demon is only ever sold, so meeting one means meeting a person.
 */
export function fieldOdds(chapter: number): Partial<Record<SpeciesId, number>> {
  const grown = Math.min(1, Math.max(0, (chapter - REGION_CHAPTERS - 1) / (ALL_EVEN - REGION_CHAPTERS - 1)));
  const odds: Partial<Record<SpeciesId, number>> = {};
  for (const id of SPECIES_ORDER) {
    const tier = tierOf(id).k;
    if (tier === "uncommon") odds[id] = 1;
    else if (chapter > REGION_CHAPTERS && tier === "rare") odds[id] = 0.5 + 0.5 * grown;
    else if (chapter > REGION_CHAPTERS && tier === "exceptional") odds[id] = 0.25 + 0.75 * grown;
  }
  return odds;
}

type Met = Pick<MatchLog, "foe" | "foeName">;

/**
 * Somebody about this colony's size. `met` is who the player has fought, newest first:
 * nobody meets the same colony twice running, or a name they still remember.
 */
export function makeRival(colony: number, met: readonly Met[] = [], rand: () => number = Math.random): Opponent {
  const chapter = chapterOf(colony);
  const field = (Object.entries(fieldOdds(chapter)) as Array<[SpeciesId, number]>)
    .filter(([id]) => id !== met[0]?.foe);
  let roll = rand() * field.reduce((sum, [, odds]) => sum + odds, 0);
  const species = (field.find(([, odds]) => (roll -= odds) < 0) ?? field[0] as [SpeciesId, number])[0];

  const known = new Set(met.slice(0, 20).map((log) => log.foeName));
  let name = rivalName(rand);
  for (let i = 0; i < 20 && known.has(name); i++) name = rivalName(rand);

  // Faces are found, so a small colony wears what everybody has. Never a skin: a colony met
  // on the board has to be known by its own colours.
  const faces = rand() < Math.min(0.85, 0.15 + chapter * 0.05) ? AVATAR_IDS : FREE_AVATARS;
  return {
    name, species, human: false,
    colony: Math.max(COLONY_START, Math.round(colony * 0.75 * (1.35 / 0.75) ** rand())),
    avatar: faces[Math.floor(rand() * faces.length)] as string,
  };
}

/** Everybody going past while the search runs, and nobody going past twice. */
export function reelOf(colony: number, rand: () => number = Math.random): Opponent[] {
  const passing = new Map<string, Opponent>();
  while (passing.size < REEL) {
    const rival = makeRival(colony, [], rand);
    passing.set(rival.name, rival);
  }
  return [...passing.values()];
}

/** How many are made up when somebody can say which of their names are real players'. */
const SPARES = 8;

/**
 * Seats a computer opponent once the wait is over. `signal` is the player walking away from it.
 * `taken` says which names belong to people: the computer never goes by one of those.
 */
export class LocalMatchmaker {
  constructor(
    private wait = SEARCH_MS, private rand: () => number = Math.random,
    private taken?: (names: string[]) => Promise<readonly string[]>,
  ) {}

  find(colony: number, signal?: AbortSignal, met: readonly Met[] = []): Promise<Opponent> {
    const rivals = Array.from({ length: this.taken ? SPARES : 1 }, () => makeRival(colony, met, this.rand));
    const asked = this.taken?.(rivals.map((r) => r.name)) ?? Promise.resolve([]);
    const free = asked.then((names) => {
      const people = new Set(names.map(nameKey));
      return rivals.find((r) => !people.has(nameKey(r.name))) ?? rivals[0] as Opponent;
    });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { void free.then(resolve); }, this.wait);
      signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("search cancelled", "AbortError"));
      });
    });
  }
}
