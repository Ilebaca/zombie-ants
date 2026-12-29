/**
 * CHESTS AND HONEY. What a chest is worth is measured against the shop's own prices, so a change
 * to either one that makes a chest a swindle, or the shelves pointless, fails here.
 */
import { describe, expect, it } from "vitest";
import {
  CHESTS, HONEY_CHAPTERS, HONEY_STOP, MemoryStore, PROFILE_KEY, ProfileStore, SHOP_PRODUCTS, TRAIT_TIERS, chestById,
  normalise, rewardFor, roadKey, roadStops, rollChest, tierOdds,
} from "../index";
import type { Chest, Profile, TraitTier } from "../index";

const euros = (price: string): number => Number(price.replace(/[^\d.]/g, ""));
/** What a euro buys of one thing at the middle pack of its shelf. */
const rate = (what: "mycel" | "pheromone" | "larva"): number => {
  const pack = SHOP_PRODUCTS.filter((p) => p.kind === "currency" && p.grant[what])[1]!;
  return pack.grant[what]! / euros(pack.price);
};
/** Honey by itself, which is what a chest is priced against. */
const honeyPacks = SHOP_PRODUCTS.filter((p) => p.kind === "currency" && p.grant.honey);
const middle = ([least, most]: readonly [number, number]): number => (least + most) / 2;
/** A trait is worth the larva it takes to see one of its kind, and no more than twenty for the rarest. */
const trait = (tier: TraitTier): number => Math.min(20, 20 / tierOdds(tier)) / rate("larva");
/** What is in a chest on average, at the shelves' own prices, for each euro of honey it costs. */
const worth = (chest: Chest): number => {
  const pack = honeyPacks.find((p) => p.grant.honey === chest.price)!;
  const traits = chest.traits * TRAIT_TIERS.reduce((sum, t) => sum + (chest.odds[t] / 100) * trait(t), 0);
  return (middle(chest.mycel) / rate("mycel") + middle(chest.pheromone) / rate("pheromone")
    + middle(chest.larva) / rate("larva") + traits) / euros(pack.price);
};
const rich = (honey = 5000): ProfileStore => {
  const store = new ProfileStore(new MemoryStore());
  store.update((p) => { p.honey = honey; p.colony = 5000; });
  return store;
};
/** The same numbers every time. */
const dice = (seed = 7): (() => number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("what a chest is worth", () => {
  it("is more than the shelves would give for the same money, and more again the dearer it is", () => {
    const values = CHESTS.map(worth);
    expect(values[0], values.map((v) => v.toFixed(2)).join(" ")).toBeGreaterThan(1.05);
    for (const [i, v] of values.entries()) if (i) expect(v, values.map((x) => x.toFixed(2)).join(" ")).toBeGreaterThan(values[i - 1]!);
    expect(values.at(-1), "nobody would buy anything else").toBeLessThan(1.6);
  });

  it("has a pack of honey for each chest, to the drop", () => {
    const packs = honeyPacks.map((p) => p.grant.honey);
    expect(packs).toEqual(CHESTS.map((c) => c.price));
  });

  it("gets better in every way from one chest to the next", () => {
    for (const [i, chest] of CHESTS.entries()) {
      expect(TRAIT_TIERS.reduce((sum, t) => sum + chest.odds[t], 0), chest.name).toBeCloseTo(100, 9);
      const last = CHESTS[i - 1];
      if (!last) continue;
      for (const what of ["mycel", "pheromone", "larva"] as const) expect(chest[what][0], `${chest.name} ${what}`).toBeGreaterThan(last[what][0]);
      expect(chest.traits).toBeGreaterThan(last.traits);
      expect(chest.odds.mythic).toBeGreaterThan(last.odds.mythic);
    }
  });
});

describe("what comes out of one", () => {
  it("keeps to what is printed on it", () => {
    for (const chest of CHESTS) {
      const random = dice(), seen: Record<string, number> = {}, n = 6000;
      const low = { mycel: 1e9, pheromone: 1e9, larva: 1e9 }, high = { mycel: 0, pheromone: 0, larva: 0 };
      for (let i = 0; i < n; i++) {
        const roll = rollChest(chest, random);
        expect(roll.traits).toHaveLength(chest.traits);
        for (const what of ["mycel", "pheromone", "larva"] as const) {
          low[what] = Math.min(low[what], roll[what]);
          high[what] = Math.max(high[what], roll[what]);
        }
        for (const t of roll.traits) seen[t.tier] = (seen[t.tier] ?? 0) + 1;
      }
      for (const what of ["mycel", "pheromone", "larva"] as const) expect([low[what], high[what]], `${chest.name} ${what}`).toEqual([...chest[what]]);
      for (const t of TRAIT_TIERS) {
        const share = ((seen[t] ?? 0) / (n * chest.traits)) * 100;
        if (!chest.odds[t]) expect(share, `${chest.name} gave a ${t}`).toBe(0);
        else expect(Math.abs(share - chest.odds[t]), `${chest.name} ${t}`).toBeLessThan(2);
      }
    }
  });

  it("is paid for and handed over in one go, with nothing for the colony in it", () => {
    const store = rich(), before = store.get(), colony = before.colony;
    const prize = store.openChest("angel", dice())!;
    const after = store.get();
    expect(after.honey).toBe(5000 - 120);
    expect([after.mycel, after.pheromone, after.larva]).toEqual([prize.mycel, prize.pheromone, prize.larva]);
    expect(after.bag.slice(0, 4)).toEqual(prize.traits);
    expect(new Set(after.bag.map((t) => t.uid)).size).toBe(after.bag.length);
    expect(after.colony, "troops are not for sale").toBe(colony);
    store.openChest("worker", dice(9));
    expect(new Set(store.get().bag.map((t) => t.uid)).size).toBe(5);
  });

  it("costs nothing when it cannot be opened", () => {
    for (const [store, id, why] of [
      [rich(9), "worker", "honey"], [rich(), "golden", "closed"],
    ] as const) {
      const { honey } = store.get();
      expect(store.chestStop(id)).toBe(why);
      expect(store.openChest(id)).toBeNull();
      expect(store.get().honey).toBe(honey);
    }
    const full = rich();
    full.update((p) => { p.bag = Array.from({ length: 298 }, (_, i) => ({ uid: `x${i}`, def: "u.mandible", tier: "common" as const })); });
    expect(full.chestStop("soldier")).toBeNull();
    expect(full.chestStop("royal")).toBe("bag");
    expect(full.openChest("royal")).toBeNull();
    expect(full.get().honey).toBe(5000);
    expect(rich(10).chestStop("worker"), "exactly enough is enough").toBeNull();
  });
});

describe("honey", () => {
  it("is free now and then on the road, on a card of its own, and nowhere else", () => {
    const paid = roadStops().filter((s) => s.free?.honey);
    expect(paid.map((s) => s.chapter)).toEqual([...HONEY_CHAPTERS]);
    for (const s of paid) expect(s.free).toEqual({ honey: HONEY_STOP });
    expect(2 * HONEY_STOP).toBe(chestById("worker")!.price);
    expect(paid.length, "that is not a few").toBeLessThan(10);
    expect(roadStops().some((s) => s.pass?.honey)).toBe(false);
  });

  it("is claimed off the road, once", () => {
    const stop = roadStops().find((s) => s.free?.honey)!, store = rich(0), key = roadKey("free", stop.index);
    store.update((p) => { p.colony = stop.colony; });
    expect(store.claimRoad(key)).toBe(true);
    expect(store.claimRoad(key)).toBe(false);
    expect(store.get().honey).toBe(HONEY_STOP);
  });

  it("is owed to a save that was past it before there was any, and only the once", () => {
    const stops = roadStops().slice(0, 23), claimed = stops.map((s) => roadKey("free", s.index));
    const old = { v: 1, colony: stops.at(-1)!.colony, roadClaimed: [...claimed, claimed[9]] } as unknown as Partial<Profile>;
    expect(claimed.filter((k) => rewardFor(k)?.honey)).toHaveLength(2);
    expect(normalise(old).honey).toBe(2 * HONEY_STOP);
    // It is written down from then on, so spending it does not bring it back.
    const kv = new MemoryStore();
    kv.set(PROFILE_KEY, JSON.stringify(old));
    const store = new ProfileStore(kv);
    store.openChest("worker");
    expect(store.get().honey).toBe(0);
    expect(new ProfileStore(kv).get().honey).toBe(0);
  });
});
