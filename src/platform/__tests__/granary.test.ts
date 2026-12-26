/**
 * THE GRANARY: the colony grows while nobody is playing.
 *
 * What matters here is not the numbers themselves — those are tuning — but the two
 * promises they make. A level is worth a fixed number of HOURS PER WIN at any colony
 * size, so the sentence the player reads stays true from forty troops to five million;
 * and the store holds a tenth of the colony, so staying away stops paying.
 */
import { describe, expect, it } from "vitest";
import {
  GRANARY_LEVELS, GRANARY_MAX, GRANARY_STORE, granaryFillsIn, granaryFull, granaryLevel, granaryNext,
  granaryRate, granaryStored,
} from "../granary";
import { COLONY_START, standardWin } from "../colony";
import { chapterOf, ROAD_CHAPTERS, ROAD_CHAPTER_STOPS, stopColony } from "../road";
import { MemoryStore, ProfileStore } from "../index";

const HOUR = 3_600_000;
const T0 = 1_700_000_000_000;

describe("the granary rate", () => {
  // The whole point of pricing it in wins: a flat troops-per-hour would be generous at
  // forty and invisible at five million, and would need retuning whenever the win curve
  // moves. A day of level-1 foraging is one win, at EVERY size.
  it("pays one standard win per its own hours, at any colony size", () => {
    for (const colony of [COLONY_START, 500, 12_000, 1e6, 5e6]) {
      for (const lv of GRANARY_LEVELS) {
        const day = granaryRate(colony, lv.level) * lv.hours;
        expect(day).toBeCloseTo(standardWin(colony), 6);
      }
    }
  });

  it("gets faster with every level, never slower", () => {
    let last = 0;
    for (const lv of GRANARY_LEVELS) {
      const rate = granaryRate(10_000, lv.level);
      expect(rate).toBeGreaterThan(last);
      last = rate;
    }
  });

  it("clamps a level a save should not be carrying", () => {
    // LEVEL 0 IS THE UNDUG GRANARY now, not a save with a bad number in it: the room
    // starts at nothing like every other one in the nest. It forages nothing and holds
    // nothing, which is what the rest of the model reads off it.
    expect(granaryLevel(0).level).toBe(0);
    expect(granaryRate(10_000, 0)).toBe(0);
    expect(granaryFull(10_000, 0)).toBe(0);
    expect(granaryLevel(-3)).toBe(granaryLevel(0));
    expect(granaryLevel(1)).toBe(GRANARY_LEVELS[0]);
    expect(granaryLevel(99)).toBe(GRANARY_LEVELS[GRANARY_MAX - 1]);
    expect(granaryNext(GRANARY_MAX)).toBeNull();
    expect(granaryNext(1)).toBe(GRANARY_LEVELS[1]);
  });

  // Every level has to be reachable, and the last one has to still be worth reaching for
  // at the end of the road rather than ticked off in the first week.
  it("spreads its levels across the whole road", () => {
    expect(GRANARY_LEVELS[0]?.chapter).toBe(1);
    expect(GRANARY_LEVELS[GRANARY_MAX - 1]?.chapter).toBe(ROAD_CHAPTERS);
    for (let i = 1; i < GRANARY_MAX; i++) {
      expect(GRANARY_LEVELS[i]!.chapter).toBeGreaterThan(GRANARY_LEVELS[i - 1]!.chapter);
      expect(GRANARY_LEVELS[i]!.cost).toBeGreaterThan(GRANARY_LEVELS[i - 1]!.cost);
    }
  });
});

describe("the store", () => {
  it("fills at the rate", () => {
    const rate = granaryRate(10_000, 1);
    expect(granaryStored(10_000, 1, 3 * HOUR)).toBe(Math.floor(rate * 3));
  });

  // "Limit on passive unit production is too low. Should be 10% of total units count."
  it("stops at the cap however long you stay away", () => {
    expect(GRANARY_STORE).toBe(0.1);
    for (const [colony, full] of [[366, 36], [10_000, 1000], [5e6, 500_000]] as const) {
      for (const { level } of GRANARY_LEVELS) {
        expect(granaryFull(colony, level)).toBe(full);
        const fills = granaryFillsIn(colony, level, 0);
        expect(granaryStored(colony, level, fills / 2), "it was full half way").toBeLessThan(full);
        expect(granaryStored(colony, level, fills + HOUR)).toBe(full);
        expect(granaryStored(colony, level, 9000 * HOUR)).toBe(full);
        expect(granaryFillsIn(colony, level, fills)).toBe(0);
      }
    }
    expect(granaryFillsIn(10_000, 0, 0), "an undug store has nothing to wait for").toBe(0);
  });

  it("holds nothing at all for negative time", () => {
    expect(granaryStored(10_000, 1, -5 * HOUR)).toBe(0);
  });
});

describe("collecting", () => {
  /*
   * DUG TO LEVEL ONE. The granary starts at zero now — five levels from nothing, like
   * every other room in the nest — so a store that forages at all is one somebody has
   * paid for. The undug case is its own test at the foot of this file.
   */
  const fresh = (): ProfileStore => {
    const store = new ProfileStore(new MemoryStore());
    store.update((p) => { p.granary = 1; });
    return store;
  };

  it("pays the store into the colony and restarts the clock", () => {
    const store = fresh();
    store.update((p) => { p.colony = 10_000; p.granaryAt = T0 - 4 * HOUR; });
    const before = store.get().colony;
    const owed = store.granary(T0).stored;
    expect(owed).toBeGreaterThan(0);
    expect(store.collectGranary(T0)).toBe(owed);
    expect(store.get().colony).toBe(before + owed);
    expect(store.granary(T0).stored).toBe(0);
  });

  // Rounding a part-troop down to zero AND restarting the clock would throw away every
  // partial hour — a young colony foraging a third of a troop an hour would bank nothing
  // for ever.
  it("does not restart the clock when there is nothing whole to carry", () => {
    const store = fresh();
    store.update((p) => { p.granaryAt = T0 - 60_000; });
    expect(store.collectGranary(T0)).toBe(0);
    expect(store.get().granaryAt).toBe(T0 - 60_000);
  });

  // A save from a build with no granary is owed the one payout that costs, and is correct
  // for ever after the first tap.
  it("reads a save that has never emptied it as full", () => {
    const store = fresh();
    store.update((p) => { p.colony = 10_000; p.granaryAt = 0; });
    expect(store.granary(T0).stored).toBe(granaryFull(10_000, 1));
  });

  // A device clock that moved backwards must read as empty, never as a negative store.
  it("reads a stamp in the future as empty", () => {
    const store = fresh();
    store.update((p) => { p.colony = 10_000; p.granaryAt = T0 + 50 * HOUR; });
    expect(store.granary(T0).stored).toBe(0);
  });
});

describe("digging it deeper", () => {
  const rich = (colony: number): ProfileStore => {
    const store = new ProfileStore(new MemoryStore());
    store.update((p) => {
      p.colony = colony; p.mycel = 99_999; p.granaryAt = T0;
      // Already dug once, so these are about the SECOND level and its chapter gate.
      p.granary = 1;
    });
    return store;
  };

  it("refuses a level the road has not reached", () => {
    const store = rich(COLONY_START);
    expect(chapterOf(COLONY_START)).toBeLessThan(GRANARY_LEVELS[1]!.chapter);
    expect(store.buyGranary(T0)).toBe(false);
    expect(store.get().granary).toBe(1);
    expect(store.get().mycel).toBe(99_999);
  });

  it("sells it once the chapter is open, and charges for it", () => {
    const store = rich(stopColony((GRANARY_LEVELS[1]!.chapter - 1) * ROAD_CHAPTER_STOPS + 1));
    expect(store.buyGranary(T0)).toBe(true);
    expect(store.get().granary).toBe(2);
    expect(store.get().mycel).toBe(99_999 - GRANARY_LEVELS[1]!.cost);
  });

  it("refuses it with the chapter open but the mycelium missing", () => {
    const store = rich(stopColony((GRANARY_LEVELS[1]!.chapter - 1) * ROAD_CHAPTER_STOPS + 1));
    store.update((p) => { p.mycel = GRANARY_LEVELS[1]!.cost - 1; });
    expect(store.buyGranary(T0)).toBe(false);
    expect(store.get().granary).toBe(1);
  });

  /**
   * AND THE FIRST LEVEL IS A PURCHASE LIKE ANY OTHER.
   *
   * It used to be free and dug from the start, so a new colony was already foraging.
   * "Granary should also have 5 levels, starting from 0" — level 0 is a hole, it stores
   * nothing however long the app is shut, and chapter 1 is the only gate on the first
   * level so the price is all that stands between a new player and a granary.
   */
  it("forages nothing until it is dug, and sells the first level at chapter one", () => {
    const store = new ProfileStore(new MemoryStore());
    store.update((p) => { p.colony = 10_000; p.mycel = 99_999; p.granaryAt = 0; });
    expect(store.get().granary, "a new colony starts with a granary").toBe(0);
    expect(store.granary(T0).stored, "an undug granary foraged anyway").toBe(0);
    expect(store.granary(T0).full).toBe(0);
    expect(store.collectGranary(T0), "an undug granary paid out").toBe(0);

    expect(GRANARY_LEVELS[0]!.chapter, "the first level waits for the road").toBe(1);
    expect(store.buyGranary(T0)).toBe(true);
    expect(store.get().granary).toBe(1);
    expect(store.get().mycel).toBe(99_999 - GRANARY_LEVELS[0]!.cost);
    expect(store.granary(T0).full, "a dug granary still holds nothing").toBeGreaterThan(0);
  });

  // Hours foraged at the old rate belong to the old rate. Levelling up on a full store
  // would pay them out at a speed that was not running when they were earned.
  it("empties the store at the OLD rate before it digs", () => {
    const colony = stopColony((GRANARY_LEVELS[1]!.chapter - 1) * ROAD_CHAPTER_STOPS + 1);
    const store = rich(colony);
    store.update((p) => { p.granaryAt = T0 - 10 * HOUR; });
    const owedAtOldRate = granaryStored(colony, 1, 10 * HOUR);
    expect(owedAtOldRate).toBeGreaterThan(0);
    expect(store.buyGranary(T0)).toBe(true);
    expect(store.get().colony).toBe(colony + owedAtOldRate);
    expect(store.granary(T0).stored).toBe(0);
  });

  it("stops at the top level", () => {
    const store = rich(5e6);
    store.update((p) => { p.granary = GRANARY_MAX; });
    expect(store.buyGranary(T0)).toBe(false);
  });
});
