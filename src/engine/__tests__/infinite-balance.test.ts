/**
 * Infinite is worth playing well (tools/infinite.ts, where the full tables are): a few runs
 * of each kind of player, to catch a change that flattens them or lets one climb for ever.
 */
import { expect, it } from "vitest";
import { NEUTRAL_MODS } from "..";
import type { PlayerMods, SpeciesId } from "..";
import { BOTS, FULL, HALF, run } from "../../../tools/infinite";

const middle = (bot: string, mods: PlayerMods, species: SpeciesId = "fire", runs = 11): number =>
  Array.from({ length: runs }, (_, i) => run(species, mods, i * 7919 + 1, BOTS[bot]!, 600).best).sort((a, b) => a - b)[runs >> 1]!;

it("takes better play further, and does not turn anybody away at the door", () => {
  const thumb = middle("random", NEUTRAL_MODS), glance = middle("careful", NEUTRAL_MODS, "fire", 61), thought = middle("good", NEUTRAL_MODS, "fire", 21);
  expect(thumb).toBeLessThan(15);
  expect(glance).toBeGreaterThan(thumb * 1.8);
  expect(thought).toBeGreaterThan(glance * 1.4);
}, 30_000);

it("makes upgrades count, without making anybody unstoppable", () => {
  const none = middle("good", NEUTRAL_MODS), half = middle("good", HALF), full = middle("good", FULL);
  expect(half).toBeGreaterThan(none * 1.15);
  expect(full).toBeGreaterThan(none * 1.5);
  expect(full).toBeLessThan(400);
}, 30_000);
