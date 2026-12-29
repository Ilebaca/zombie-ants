/**
 * Infinite is worth playing well (tools/infinite.ts, where the full tables are): a few runs
 * of each kind of player, to catch a change that flattens them or lets one climb for ever.
 */
import { expect, it } from "vitest";
import { INFINITE, NEUTRAL_MODS, grow, startClimb } from "..";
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

/** How many times an enemy's size a colony is by these rows, that catches everything there is and never loses an ant. */
function perfect(rows: readonly number[], runs = 25): number[] {
  const at = rows.map(() => [] as number[]), last = rows.at(-1) as number;
  for (let i = 0; i < runs; i++) {
    const s = startClimb("fire", FULL, i * 7 + 1);
    grow(s, last);
    let troops = s.troops;
    for (let r = 2; r <= last; r++) {
      for (const tile of s.rows.get(r) ?? []) {
        troops += tile.gain * s.ants.forage;
        if (tile.kind === "double") troops *= 2;
      }
      const n = rows.indexOf(r);
      if (n >= 0) at[n]?.push(troops / (10 * INFINITE.growth ** r * (INFINITE.easy + r * INFINITE.harder + (r * INFINITE.steeper) ** 2)));
    }
  }
  return at.map((list) => list.sort((a, b) => a - b)[Math.floor(runs * 0.9)] as number);
}
it("is caught up with in the end by the enemies, however many times its troops are doubled", () => {
  const [early, middling, late, end] = perfect([100, 500, 1200, 2200]) as [number, number, number, number];
  expect(early).toBeGreaterThan(20);              // Worth going for, while it lasts.
  expect(middling).toBeLessThan(early / 2);
  expect(late).toBeLessThan(4);
  expect(end).toBeLessThan(1);
});
it("has the first doublings as often as ever, and never stops having them", () => {
  const count = (lo: number, hi: number): number => {
    let n = 0;
    for (let i = 0; i < 150; i++) {
      const s = startClimb("fire", NEUTRAL_MODS, i * 11 + 3);
      grow(s, hi);
      for (let r = lo; r <= hi; r++) n += (s.rows.get(r) ?? []).filter((tile) => tile.kind === "double").length;
    }
    return (150 * (hi - lo + 1)) / n;              // Rows to each of them.
  };
  expect(count(2, 30)).toBeLessThan(55);
  const far = count(280, 320);
  expect(far).toBeGreaterThan(90); expect(far).toBeLessThan(260);
});
