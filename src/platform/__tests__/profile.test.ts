import { describe, expect, it } from "vitest";
import { CHAMBER_MAX, SPECIES_LEVEL_MAX, chamberCost } from "../../engine";
import { MemoryStore } from "../storage";
import { ProfileStore, TOUR_VERSION, defaultProfile, modsFrom, normalise } from "../profile";
import { ROAD_CHAPTER_STOPS, ROAD_STOPS, stopColony } from "../road";
import { COLONY_START, grownColony, losses, winnings } from "../colony";

const store = (): ProfileStore => new ProfileStore(new MemoryStore());

describe("profile persistence", () => {
  it("round-trips through the store", () => {
    const kv = new MemoryStore();
    new ProfileStore(kv).update((p) => { p.name = "Milan"; p.mycel = 120; });
    expect(new ProfileStore(kv).get().name).toBe("Milan");
    expect(new ProfileStore(kv).get().mycel).toBe(120);
  });

  it("boots from an empty store", () => {
    expect(store().get().unlocked.length).toBeGreaterThan(0);
  });

  /** Saves outlive code. Garbage on disk must degrade to defaults, never crash the boot. */
  it("survives corrupt or hostile saved data", () => {
    const kv = new MemoryStore();
    kv.set("zombie-ants.profile", "{not valid json");
    expect(() => new ProfileStore(kv).get()).not.toThrow();

    for (const junk of [null, 42, "text", [], { unlocked: "nope" }, { stats: 5 }]) {
      const p = normalise(junk);
      expect(p.unlocked.length).toBeGreaterThan(0);
      expect(Number.isFinite(p.colony)).toBe(true);
      expect(Number.isFinite(p.stats.games)).toBe(true);
    }
  });

  it("clamps levels that would otherwise distort combat maths", () => {
    const p = normalise({
      hill: { royal: 999, gland: -4 },
      research: { fire: { reservoir: 99, mandible: NaN, cuticle: -2 } },
    });
    expect(p.hill.royal).toBe(CHAMBER_MAX.royal);
    expect(p.hill.gland).toBe(0);
    expect(p.research.fire?.level).toBe(SPECIES_LEVEL_MAX);
  });

  it("never leaves the player with nothing to field", () => {
    const p = normalise({ unlocked: [], lastSpecies: "demon" });
    expect(p.unlocked.length).toBeGreaterThan(0);
    expect(p.unlocked).toContain(p.lastSpecies);
  });
});

describe("mods", () => {
  /** PROJECT_GUIDE.md §4.8: the AI gets no anthill and no research, ever. */
  it("never gives the AI modifiers", () => {
    const s = store();
    s.update((p) => {
      p.hill.royal = 5; p.hill.brood = 5;
      p.research.fire = { level: SPECIES_LEVEL_MAX };
    });
    const mods = s.modsFor("fire");
    expect(mods.you.royal).toBe(5);
    expect(mods.you.researchLevel).toBe(SPECIES_LEVEL_MAX);
    for (const v of Object.values(mods.ai)) expect(v).toBe(0);
  });

  it("reads research per species, not globally", () => {
    const p = defaultProfile();
    p.research.fire = { level: 6 };
    expect(modsFrom(p, "fire").researchLevel).toBe(6);
    expect(modsFrom(p, "ghost").researchLevel).toBe(0);
  });
});

describe("progression", () => {
  it("grows the colony on a win and shrinks it on a loss, below the start too", () => {
    const s = store();
    expect(s.get().colony).toBe(COLONY_START);

    s.recordResult(true, "fire");
    // A colony starts at a hundred, so the first win pays the ordinary share of it —
    // fourteen troops — and the old floor under young colonies is gone (colony.ts).
    expect(s.get().colony).toBe(COLONY_START + winnings(COLONY_START));
    expect(s.get().stats.wins).toBe(1);

    for (let i = 0; i < 20; i++) {
      const before = s.get().colony;
      s.recordResult(false, "fire");
      expect(s.get().colony, `defeat ${i + 1} cost nothing`).toBeLessThan(before);
    }
    expect(s.get().colony).toBeLessThan(COLONY_START);
    // ...and it is still that size when the save is read back.
    expect(normalise(JSON.parse(JSON.stringify(s.get()))).colony).toBe(s.get().colony);
    expect(s.get().stats.games).toBe(21);
  });

  /** A match moves the colony by exactly what colony.ts prices it at, at any size. */
  it("pays a share of the colony, large or small", () => {
    const big = 100_000;
    expect(grownColony(big, true)).toBe(big + winnings(big));
    expect(grownColony(big, false)).toBe(big - losses(big));
    expect(winnings(COLONY_START), "the smallest win in the game pays nothing")
      .toBeGreaterThan(0);
  });

  /**
   * A win-heavy career has to actually reach the sizes the road and the ladder show.
   *
   * Two hundred wins is a few months at two or three matches a day, and it is where six
   * figures should land: the road's ninetieth rung is a hundred thousand troops.
   */
  it("climbs into six figures over a career", () => {
    let colony = COLONY_START;
    for (let i = 0; i < 200; i++) colony = grownColony(colony, true);
    expect(colony).toBeGreaterThan(1e5);
  });

  /**
   * A CAREER IS COUNTED FROM WHAT A MATCH DID. Every one of these was in the save shape and
   * nothing wrote it, so the profile screen would have reported a career of zeroes.
   */
  it("records the turns, the clock, the queens and the nests", () => {
    const s = store();
    s.recordResult(true, "fire", 40, { playedMs: 240_000, queens: 2, byNest: true });
    s.recordResult(false, "fire", 25, { playedMs: 120_000, queens: 1, byNest: false });

    const stats = s.get().stats;
    expect(stats.turns, "turns are not accumulated").toBe(65);
    expect(stats.playedMs, "the clock is not accumulated").toBe(360_000);
    expect(stats.queens).toBe(3);
    expect(stats.nests, "a nest was credited for a match that was not won by one").toBe(1);
  });

  /** Ground taken is counted as it happens, not at the end: a match is many captures. */
  it("folds captures into the career total", () => {
    const s = store();
    s.recordCaptures(4);
    s.recordCaptures(3);
    s.recordCaptures(0);
    expect(s.get().stats.conquered).toBe(7);
  });

  it("keeps the fastest WIN, and never a loss or an untimed match", () => {
    const s = store();
    s.recordResult(false, "fire", 10, { playedMs: 5_000 });
    expect(s.get().stats.bestMs, "a loss set the record").toBe(0);

    s.recordResult(true, "fire", 10, { playedMs: 0 });
    expect(s.get().stats.bestMs, "a match with no clock set the record").toBe(0);

    s.recordResult(true, "fire", 10, { playedMs: 300_000 });
    expect(s.get().stats.bestMs).toBe(300_000);
    s.recordResult(true, "fire", 10, { playedMs: 400_000 });
    expect(s.get().stats.bestMs, "a slower win took the record").toBe(300_000);
    s.recordResult(true, "fire", 10, { playedMs: 90_000 });
    expect(s.get().stats.bestMs).toBe(90_000);
  });

  it("buys a chamber only when affordable and uncapped", () => {
    const s = store();
    s.update((p) => { p.mycel = 0; });                // broke, which is where a profile starts
    expect(s.buyChamber("royal")).toBe(false);        // broke

    s.update((p) => { p.mycel = chamberCost(0); });
    expect(s.buyChamber("royal")).toBe(true);
    expect(s.get().hill.royal).toBe(1);
    expect(s.get().mycel).toBe(0);

    s.update((p) => { p.mycel = 1e6; });
    for (let i = 1; i < CHAMBER_MAX.royal; i++) expect(s.buyChamber("royal")).toBe(true);
    expect(s.get().hill.royal).toBe(CHAMBER_MAX.royal);
    expect(s.buyChamber("royal")).toBe(false);        // capped
  });

  it("does not spend currency on a refused purchase", () => {
    const s = store();
    s.update((p) => { p.mycel = 10; });
    expect(s.buyChamber("royal")).toBe(false);
    expect(s.get().mycel).toBe(10);
  });
});

describe("a brand-new profile", () => {
  it("has nothing to spend", () => {
    // A colony earns its first chamber from a match. The legacy build's 120-mycelium
    // welcome grant is gone deliberately, so the Anthill's first visit has a point.
    for (const p of [defaultProfile(), store().get(), normalise({}), normalise(null)]) {
      expect(p.mycel).toBe(0);
      expect(p.pheromone).toBe(0);
    }
  });

  /**
   * normalise() runs over every profile including the default one, so a fallback of its
   * own — a bare zero, an empty string — silently overrides whatever the default profile
   * says a new player starts with. It must fall back to the DEFAULT, field for field.
   */
  it("falls back to the default profile's values, never to its own", () => {
    const base = defaultProfile();
    const fresh = normalise({});
    const fields = [
      "name", "colony", "mycel", "pheromone", "xp", "tourSeen",
      "lastSpecies", "lastShape", "difficulty", "pass",
    ] as const;
    for (const key of fields) expect(fresh[key], key).toEqual(base[key]);
  });

  /**
   * A SAVE OUTLIVES THE LADDER IT WAS WRITTEN ON. Players on the live build have a trophy
   * count and road claims keyed by trophy amount ("f500"); both have to land somewhere
   * sensible, because a save that converts badly is a career that reads as wiped.
   */
  it("converts a save from the trophy ladder", () => {
    const old = normalise({ trophies: 600, roadClaimed: ["f500", "p750"] });
    // The trophy count becomes troops rather than being thrown away.
    expect(old.colony).toBe(600);
    // ...and the claims come back as rung indices, so nothing on the lower road pays twice.
    expect(old.roadClaimed.every((k) => Number(k.slice(1)) <= ROAD_STOPS)).toBe(true);
    expect(old.roadClaimed).toContain(`f${ROAD_CHAPTER_STOPS}`);
    expect(old.roadClaimed.length).toBeGreaterThan(0);
    // Everything marked claimed is ground the converted colony has actually reached.
    for (const key of old.roadClaimed) {
      expect(stopColony(Number(key.slice(1))), key).toBeLessThanOrEqual(old.colony);
    }
  });

  it("keeps index-keyed claims from a save written after the rebrand", () => {
    expect(normalise({ colony: 5000, roadClaimed: ["f2", "p3"] }).roadClaimed)
      .toEqual(["f2", "p3"]);
  });

  it("still takes a saved balance over the default", () => {
    expect(normalise({ mycel: 7 }).mycel).toBe(7);
    expect(normalise({ mycel: 0 }).mycel).toBe(0);
    expect(normalise({ mycel: -5 }).mycel).toBe(0);
    expect(normalise({ mycel: "lots" }).mycel).toBe(defaultProfile().mycel);
  });
});

/**
 * A SAVE FROM THE BUILD THAT HAD THE WEAVER ANT.
 *
 * A colony was removed from the game (PROJECT_GUIDE.md, EIGHT COLONIES) and no migration was
 * written for it, on the argument that `normalise` is the trust boundary and already
 * drops anything it cannot name. That is a claim about somebody's save, so it is held
 * here rather than asserted in a comment: a player who had bought the Weaver, was
 * fielding it, wore one of its skins and carried one of its traits must come back with a
 * colony they can play — never a crash, and never an empty profile.
 */
describe("a save that names a colony the game no longer has", () => {
  const old = {
    name: "Old Hand", colony: 12_000, mycel: 500, pheromone: 300,
    unlocked: ["leafcutter", "fire", "carpenter", "weaver"],
    lastSpecies: "weaver",
    look: { weaver: "we_silk", fire: "fi_b" },
    skins: ["we_silk", "we_verdigris"],
    research: { weaver: { reservoir: 3, mandible: 2, carapace: 1 }, fire: { reservoir: 1 } },
    bag: [
      { uid: "t1", def: "weaver.silk", tier: "rare" },           // a Weaver trait
      { uid: "t2", def: "carpenter.excavate", tier: "rare" },    // a Carpenter one
      { uid: "t3", def: "u.mandible", tier: "common" },          // and a universal one
    ],
    bench: { weaver: ["t1", null, null, null, null] },
  };

  it("keeps the colonies that still exist and drops the one that does not", () => {
    const p = normalise(old);
    expect(p.unlocked, "the Weaver came back").not.toContain("weaver");
    expect(p.unlocked).toContain("fire");
    expect(p.unlocked).toContain("carpenter");
    expect(p.unlocked.length).toBeGreaterThan(0);
  });

  it("leaves the player fielding a colony they actually own", () => {
    const p = normalise(old);
    expect(p.unlocked, "fielding a colony that is not owned").toContain(p.lastSpecies);
  });

  it("drops the removed colony's skins, traits and research", () => {
    const p = normalise(old);
    expect(p.skins).not.toContain("we_silk");
    expect(p.skins).not.toContain("we_verdigris");
    expect(p.bag.some((i) => i.def === "weaver.silk"), "a Weaver trait survived").toBe(false);
    expect(p.bag.some((i) => i.uid === "t2" && i.def === "u.mandible"), "a good trait was thrown away").toBe(true);
    expect(p.bag.some((i) => i.def === "u.mandible"), "a universal trait was thrown away").toBe(true);
    expect(Object.keys(p.research)).not.toContain("weaver");
  });

  /** Everything the save still had a right to keep. */
  it("keeps the career it had", () => {
    const p = normalise(old);
    expect(p.name).toBe("Old Hand");
    expect(p.colony).toBe(12_000);
    expect(p.mycel).toBe(500);
    expect(p.pheromone).toBe(300);
    expect(p.research.fire?.level).toBe(2);
  });

  /** And a store built on it opens, which is the thing the player actually experiences. */
  it("opens as a playable store", () => {
    const kv = new MemoryStore();
    kv.set("za.profile.v2", JSON.stringify(old));
    const s = new ProfileStore(kv);
    expect(s.get().unlocked.length).toBeGreaterThan(0);
    expect(s.isUnlocked(s.get().lastSpecies)).toBe(true);
  });
});

it("persists Impossible and grants upgrades only to that opponent", () => {
  const kv = new MemoryStore();
  const profile = new ProfileStore(kv);
  profile.update((p) => { p.difficulty = "impossible"; });
  const loaded = new ProfileStore(kv);
  expect(loaded.get().difficulty).toBe("impossible");
  const mods = loaded.modsFor("fire", "impossible");
  expect(mods.ai.royal).toBe(CHAMBER_MAX.royal);
  expect(mods.ai.cultivate).toBe(CHAMBER_MAX.cultivate);
  expect(mods.ai.researchLevel).toBe(SPECIES_LEVEL_MAX);
  expect(loaded.modsFor("fire", "hard").ai.royal).toBe(0);
});

describe("pending Home winnings", () => {
  it("persists already-credited wins until Home acknowledges them", () => {
    const kv = new MemoryStore();
    const s = new ProfileStore(kv);
    const before = s.get().colony;
    s.recordResult(true, "fire");
    const gain = s.get().colony - before;
    expect(gain).toBeGreaterThan(0);
    expect(s.get().pendingHomeGain).toEqual({ from: before, amount: gain });
    const restored = new ProfileStore(kv);
    expect(restored.get().pendingHomeGain).toEqual(s.get().pendingHomeGain);
    const paid = structuredClone(restored.get());
    expect(restored.acknowledgeHomeGain(paid.pendingHomeGain!)).toBe(true);
    expect(restored.get()).toEqual({ ...paid, pendingHomeGain: null });
    expect(new ProfileStore(kv).get().pendingHomeGain).toBeNull();
  });

  it("combines wins before Home, ignores losses and rejects a stale acknowledgement", () => {
    const s = store();
    const before = s.get().colony;
    s.recordResult(true, "fire");
    const first = { ...s.get().pendingHomeGain! };
    s.recordResult(true, "fire");
    expect(s.get().pendingHomeGain).toEqual({ from: before, amount: s.get().colony - before });
    const pending = { ...s.get().pendingHomeGain! };
    expect(s.acknowledgeHomeGain(first)).toBe(false);
    s.recordResult(false, "fire");
    expect(s.get().pendingHomeGain).toEqual(pending);
    const loss = store();
    loss.recordResult(false, "fire");
    expect(loss.get().pendingHomeGain).toBeNull();
  });

  it("stores an interrupted presentation without changing the credited balance", () => {
    const s = store();
    s.recordResult(true, "fire");
    const paid = s.get().colony;
    const receipt = { ...s.get().pendingHomeGain! };
    expect(s.acknowledgeHomeGain(receipt, 2)).toBe(true);
    expect(s.get().colony).toBe(paid);
    expect(s.get().pendingHomeGain).toEqual({ from: paid - 2, amount: 2 });
    s.reset();
    expect(s.get().pendingHomeGain).toBeNull();
  });

  /*
   * A RESET IS A NEW COLONY, NOT A NEW PLAYER — "when i reset the colony it should not
   * give me an option for the tutorial, only when i just create an account." Being walked
   * around the screens happened to the person, and somebody wiping their colony to start
   * over has not forgotten where the Anthill is. Settings replays it on purpose.
   */
  it("keeps the walkthrough settled through a reset", () => {
    const s = store();
    s.update((p) => { p.tourSeen = TOUR_VERSION; p.mycel = 5000; p.colony = 90_000; });
    s.reset();
    expect(s.get().tourSeen, "a reset colony is offered the tutorial again")
      .toBe(TOUR_VERSION);
    expect(s.get().mycel, "the reset kept the purse").toBe(0);
    expect(s.get().colony, "the reset kept the colony").toBe(COLONY_START);
    // ...and a brand-new account has not seen it.
    expect(new ProfileStore(new MemoryStore()).get().tourSeen)
      .toBeLessThan(TOUR_VERSION);
  });

  it("accepts older saves and discards malformed presentation data", () => {
    expect(normalise({ colony: 100 }).pendingHomeGain).toBeNull();
    // `from` below the starting colony is a save from a build whose colonies started
    // smaller, and there is no such colony to count up from now (colony.ts).
    for (const pendingHomeGain of [42, {}, { from: COLONY_START, amount: -1 },
      { from: NaN, amount: 2 }, { from: COLONY_START, amount: Infinity },
      { from: 0, amount: 5 }]) {
      expect(normalise({ pendingHomeGain }).pendingHomeGain).toBeNull();
    }
    expect(normalise({ pendingHomeGain: { from: 160.8, amount: 5.9 } }).pendingHomeGain)
      .toEqual({ from: 160, amount: 5 });
  });

  it("never queues phantom winnings at the stored colony cap", () => {
    const s = store();
    s.update((p) => { p.colony = 1e15; });
    s.recordResult(true, "fire");
    expect(s.get().colony).toBe(1e15);
    expect(s.get().pendingHomeGain).toBeNull();
  });
});

describe("collected troop presentation", () => {
  it("persists a count receipt atomically with the collected troops and preserves its source", () => {
    const s = store();
    s.update((p) => { p.colony = 1000; p.granaryAt = 1; p.granary = 1; });
    const before = s.get().colony;
    const got = s.collectGranary(8 * 3_600_000);
    expect(got).toBeGreaterThan(0);
    expect(s.get().colony).toBe(before + got);
    const receipt = { from: before, amount: got, source: "granary" as const };
    expect(s.get().pendingHomeGain).toEqual(receipt);
    const restored = new ProfileStore(s.slot.store, s.slot.key);
    expect(restored.get().pendingHomeGain).toEqual(receipt);
    restored.acknowledgeHomeGain(receipt, 1);
    expect(restored.get().pendingHomeGain).toEqual({ from: before + got - 1, amount: 1, source: "granary" });
    expect(restored.get().colony).toBe(before + got);
    expect(restored.collectGranary(8 * 3_600_000)).toBe(0);
  });

  it("keeps unshown match winnings when collection adds more troops", () => {
    const s = store();
    s.update((p) => { p.colony = 1000; p.granaryAt = 1; p.granary = 1; });
    s.recordResult(true, "fire");
    const before = s.get().pendingHomeGain!.from;
    s.collectGranary(8 * 3_600_000);
    expect(s.get().pendingHomeGain).toEqual({ from: before, amount: s.get().colony - before });
  });

  it("uses match flight mode if a win follows an unshown collection", () => {
    const s = store();
    s.update((p) => { p.colony = 1000; p.granaryAt = 1; p.granary = 1; });
    s.collectGranary(8 * 3_600_000);
    const before = s.get().pendingHomeGain!.from;
    s.recordResult(true, "fire");
    expect(s.get().pendingHomeGain).toEqual({ from: before, amount: s.get().colony - before });
  });
});

describe("unified research save migration", () => {
  it("starts all colonies at zero and keeps ownership independent from level", () => {
    const s = store();
    for (const value of Object.values(s.get().research)) expect(value?.level).toBe(0);
  });

  it("keeps the strongest old track and makes migration idempotent", () => {
    const p = normalise({ research: {
      fire: { reservoir: 1, mandible: 3, cuticle: 2 },
      carpenter: { reservoir: 5, mandible: 1, cuticle: 0 },
    } });
    expect(p.research.fire).toEqual({ level: 6 });
    expect(p.research.carpenter).toEqual({ level: 10 });
    expect(normalise(p).research).toEqual(p.research);
  });

  it("clamps new levels, rejects non-finite values and prefers the new field", () => {
    const p = normalise({ research: {
      fire: { level: 99 }, ghost: { level: NaN }, carpenter: { level: -4 },
      army: { level: 2.8 }, leafcutter: { level: 0, mandible: 5 },
    } });
    expect(p.research.fire?.level).toBe(10);
    expect(p.research.ghost?.level).toBe(0);
    expect(p.research.carpenter?.level).toBe(0);
    expect(p.research.army?.level).toBe(2);
    expect(p.research.leafcutter?.level).toBe(0);
  });

  it("persists the unified level through another store load", () => {
    const kv = new MemoryStore();
    const s = new ProfileStore(kv);
    s.update((p) => { p.pheromone = 1000; });
    s.buyResearch("fire");
    const loaded = new ProfileStore(kv);
    expect(loaded.get().research.fire?.level).toBe(1);
    expect(loaded.modsFor("fire").you.researchLevel).toBe(1);
  });
});
