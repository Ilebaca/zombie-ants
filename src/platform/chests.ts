/**
 * SURPRISE CHESTS: five of them, bought with honey, each with some of everything in it.
 *
 * HONEY IS THE ONE THING THAT IS MOSTLY BOUGHT, and chests are what it is for. Nothing else in the
 * game is priced in it and nothing a player earns by playing can be turned into it, so what is
 * earned (mycelium, crystals, larva) keeps the prices it was tuned to. The one place it
 * is free is the Colony Road, a little every now and then (`HONEY_CHAPTERS`, road.ts), and a day
 * whose ten challenges were all cleared (`QUEST_SWEEP_BONUS`, quests.ts).
 *
 * WHAT ONE IS WORTH is measured against the shop's own shelves, in money, and held there by
 * `chests.test.ts`. Whoever wants one thing should buy that thing, and whoever is happy to be
 * surprised gets more for it, and more again from a dearer chest: 1.1 times the shelves at the
 * bottom and 1.4 at the top.
 *
 * WHAT IS NEVER IN ONE is troops. The colony is the score, on the road and on the leaderboard, and
 * the score is not for sale.
 */
import { TIER_IDS } from "../engine";
import { TRAITS } from "./traits";
import type { Drop, TraitTier } from "./traits";

export type ChestId = "worker" | "soldier" | "royal" | "demon" | "angel";
type Range = readonly [least: number, most: number];

export interface Chest {
  id: ChestId;
  name: string;
  /** In honey. */
  price: number;
  mycel: Range;
  pheromone: Range;
  larva: Range;
  /** How many traits, and what each of them can be, in a hundred. They are rolled one by one. */
  traits: number;
  odds: Readonly<Record<TraitTier, number>>;
}

export const CHESTS: readonly Chest[] = [
  {
    id: "worker", name: "Worker Chest", price: 10, mycel: [50, 90], pheromone: [20, 40], larva: [1, 1],
    traits: 1, odds: { common: 50, uncommon: 32, rare: 13, exceptional: 4, mythic: 1 },
  },
  {
    id: "soldier", name: "Soldier Chest", price: 25, mycel: [100, 180], pheromone: [35, 65], larva: [2, 4],
    traits: 2, odds: { common: 25, uncommon: 42, rare: 24, exceptional: 7.5, mythic: 1.5 },
  },
  {
    id: "royal", name: "Royal Chest", price: 55, mycel: [250, 450], pheromone: [100, 180], larva: [5, 9],
    traits: 3, odds: { common: 0, uncommon: 60, rare: 30, exceptional: 8, mythic: 2 },
  },
  {
    id: "demon", name: "Demon Chest", price: 120, mycel: [600, 1000], pheromone: [220, 380], larva: [12, 18],
    traits: 4, odds: { common: 0, uncommon: 30, rare: 48, exceptional: 17, mythic: 5 },
  },
  {
    id: "angel", name: "Angel Chest", price: 250, mycel: [1400, 2200], pheromone: [500, 900], larva: [24, 36],
    traits: 5, odds: { common: 0, uncommon: 0, rare: 60, exceptional: 28, mythic: 12 },
  },
];

export const chestById = (id: string): Chest | undefined => CHESTS.find((c) => c.id === id);

/** The least a trait in this chest can be. */
export const chestFloor = (chest: Chest): TraitTier => TIER_IDS.find((t) => chest.odds[t] > 0) ?? "common";

/** What came out of one, before it is anybody's. */
export interface ChestRoll { mycel: number; pheromone: number; larva: number; traits: Drop[] }

/** Anywhere in the range alike, both ends included, and in fives where the ends are. */
function between(random: () => number, [least, most]: Range): number {
  const step = least % 5 || most % 5 ? 1 : 5, steps = (most - least) / step;
  return least + step * Math.min(steps, Math.floor(random() * (steps + 1)));
}

export function rollChest(chest: Chest, random: () => number): ChestRoll {
  const tier = (): TraitTier => {
    let roll = random() * 100;
    for (const id of TIER_IDS) { roll -= chest.odds[id]; if (roll < 0) return id; }
    return chestFloor(chest);
  };
  return {
    mycel: between(random, chest.mycel), pheromone: between(random, chest.pheromone), larva: between(random, chest.larva),
    traits: Array.from({ length: chest.traits }, () => ({
      def: (TRAITS[Math.floor(random() * TRAITS.length)] ?? TRAITS[0] as (typeof TRAITS)[number]).id, tier: tier(),
    })),
  };
}
