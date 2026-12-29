import { describe, expect, it } from "vitest";
import { SPECIES_LEVEL_MAX, SPECIES, chamberCost, researchCost } from "../../engine";
import type { SpeciesId } from "../../engine";
import { MemoryStore } from "../storage";
import { BAG_MAX, ProfileStore, normalise } from "../profile";
import { traitDef } from "../traits";
import { COLONY_START } from "../colony";
import { CHAMBERS, RESEARCH_TOTAL_MAX, SPECIES_ORDER, SPECIES_UNLOCK, TIERS, tierOf } from "../catalogue";
import {
  REGION_CHAPTERS, ROAD_CHAPTERS, ROAD_CHAPTER_STOPS, ROAD_FIRST, ROAD_GROWTH, ROAD_LAST, ROAD_STOPS, freeReward, isChapterEnd, passReward,
  rewardFor, roadColony, roadKey, roadStops, rungOfChapter, stopColony, stopReached,
} from "../road";
import type { RoadReward } from "../road";

/** A profile with nothing banked — the starting grant would mask "cannot afford" cases. */
const store = (): ProfileStore => {
  const s = new ProfileStore(new MemoryStore());
  s.update((p) => { p.mycel = 0; p.pheromone = 0; });
  return s;
};
const rich = (mycel = 100000, pheromone = 100000): ProfileStore => {
  const s = store();
  s.update((p) => { p.mycel = mycel; p.pheromone = pheromone; });
  return s;
};

describe("catalogue", () => {
  it("prices every species, and every starter at zero", () => {
    for (const id of Object.keys(SPECIES) as SpeciesId[]) {
      expect(SPECIES_UNLOCK[id], `${id} has no price`).toBeTypeOf("number");
      expect(SPECIES_UNLOCK[id]).toBeGreaterThanOrEqual(0);
    }
    // Whatever the profile hands out for free must cost nothing, or the Antarium would
    // offer to sell a species the player already owns.
    for (const id of store().get().unlocked) expect(SPECIES_UNLOCK[id]).toBe(0);
  });

  it("lists every species once by rarity, with earnable species in price order", () => {
    expect(SPECIES_ORDER.length).toBe(Object.keys(SPECIES).length);
    expect(new Set(SPECIES_ORDER).size).toBe(SPECIES_ORDER.length);
    const ranks = SPECIES_ORDER.map(id => TIERS.findIndex(tier => tier.k === tierOf(id).k));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    const prices = SPECIES_ORDER.filter(id => !SPECIES[id].premium).map(id => SPECIES_UNLOCK[id]);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  it("covers every chamber and research track the engine reads", () => {
    const chambers = CHAMBERS.map((c) => c.id).sort();
    expect(chambers).toEqual(["brood", "cultivate", "gland", "royal", "soldierCaste"]);
    expect(RESEARCH_TOTAL_MAX).toBe(SPECIES_LEVEL_MAX);
  });

  /**
   * EVERY LEVEL IS WORTH A FIGURE, and every figure MOVES. A chamber whose gain reads the
   * same at level 2 as at level 1 is a level the player paid for and cannot see.
   */
  it("gives every chamber a ladder that pays on its first level and on its last", () => {
    /*
     * TEN LEVELS, AND SOME OF THEM ARE FREE RIDES — "it's ok that some level give 0 so we
     * keep the balance". The rooms that count whole soldiers cannot halve a soldier, so
     * they pay every other level and the nest ends up near where five levels left it.
     *
     * What CANNOT happen is a room that opens on a purchase worth nothing, or one whose
     * last square — the dearest thing in the anthill — buys nothing either. So the ends
     * are held, the figures never go backwards, and wherever a level does pay there is a
     * green figure saying so.
     */
    for (const ch of CHAMBERS) {
      expect(ch.gain.icon.length, `${ch.id} has no mark`).toBeGreaterThan(0);
      expect(ch.gain.label.length, `${ch.id} does not say what it moves`).toBeGreaterThan(0);
      const read = (l: number): string => ch.gain.at(l);
      expect(read(1), `${ch.id} opens on a level worth nothing`).not.toBe(read(0));
      expect(read(ch.max), `${ch.id} ends on a level worth nothing`).not.toBe(read(ch.max - 1));
      for (let l = 0; l <= ch.max; l++) {
        expect(read(l).length, `${ch.id} level ${l} says nothing`).toBeGreaterThan(0);
        const step = ch.gain.step(l, ch.max);
        if (l >= ch.max) {
          expect(step, `${ch.id} at its cap still offers an increase`).toBeNull();
        } else if (read(l + 1) !== read(l)) {
          // A level that moves the figure has to SAY what it moves it by.
          expect(step?.length, `${ch.id} level ${l} pays but promises nothing`)
            .toBeGreaterThan(0);
        } else {
          // ...and one that does not must promise nothing: a green "+0" is worse than
          // silence, and a green "+1" that does not arrive is a lie.
          expect(step, `${ch.id} level ${l} promises a gain it does not pay`).toBeNull();
        }
      }
    }
  });
});

describe("buying chambers and research", () => {
  it("charges the listed price and raises the level", () => {
    const s = rich();
    const before = s.get().mycel;
    expect(s.buyChamber("royal")).toBe(true);
    expect(s.get().hill.royal).toBe(1);
    expect(s.get().mycel).toBe(before - chamberCost(0));
  });

  it("refuses what the player cannot afford, and spends nothing", () => {
    const s = store();                                   // a fresh profile is broke
    expect(s.buyChamber("royal")).toBe(false);
    expect(s.get().hill.royal ?? 0).toBe(0);
    expect(s.get().mycel).toBe(0);

    expect(s.buyResearch("fire")).toBe(false);
    expect(s.get().research.fire?.level).toBe(0);
    expect(s.get().mycel).toBe(0);
  });

  it("stops at the cap instead of charging for a level that does nothing", () => {
    // Deep enough pockets to max EVERY room: ten levels a room at the stretched prices
    // is 34,290 of mycelium each, so the old 100,000 ran out three rooms in and the
    // cap this holds was never reached.
    const s = rich(400_000);
    for (const ch of CHAMBERS) {
      for (let l = 0; l < ch.max; l++) expect(s.buyChamber(ch.id)).toBe(true);
      const banked = s.get().mycel;
      expect(s.buyChamber(ch.id)).toBe(false);
      expect(s.get().hill[ch.id]).toBe(ch.max);
      expect(s.get().mycel).toBe(banked);
    }
  });

  /**
   * PHEROMONE, NOT MYCELIUM — the split every other part of the game already stated.
   *
   * It charged mycelium for months, so mycelium bought the chambers, the colonies, the
   * granary and all twenty-seven research tracks while pheromone bought nothing whatever:
   * a currency in the top bar of every screen that was a number going up. The tour says
   * "spend pheromone on research", PROJECT_GUIDE.md §12 gives the two currencies this split, and
   * the economy model has always measured the research tree as the PHEROMONE sink.
   */
  it("pays for research in pheromone, which is the only thing pheromone buys", () => {
    const s = rich();
    const mycel = s.get().mycel;
    expect(s.buyResearch("fire")).toBe(true);
    expect(s.get().pheromone).toBe(100000 - researchCost(0));
    expect(s.get().mycel).toBe(mycel);
  });

  it("refuses a research level the player cannot pay for in pheromone", () => {
    const s = rich(100000, 0);
    expect(s.buyResearch("fire")).toBe(false);
    expect(s.get().research.fire?.level ?? 0).toBe(0);
    expect(s.get().mycel).toBe(100000);
  });

  it("keeps research per species — levelling Fire leaves Ghost untouched", () => {
    const s = rich();
    s.buyResearch("fire");
    expect(s.get().research.fire?.level).toBe(1);
    expect(s.get().research.ghost?.level).toBe(0);
  });

  it("caps research and feeds the capped level through to mods", () => {
    const s = rich();
    for (let l = 0; l < SPECIES_LEVEL_MAX; l++) expect(s.buyResearch("fire")).toBe(true);
    expect(s.buyResearch("fire")).toBe(false);
    expect(s.modsFor("fire").you.researchLevel).toBe(SPECIES_LEVEL_MAX);
    // The AI never sees a point of it (PROJECT_GUIDE.md §4.8).
    expect(s.modsFor("fire").ai.researchLevel).toBeUndefined();
  });
});

describe("species unlocks", () => {
  it("sells a locked species for its listed price", () => {
    const s = rich();
    expect(s.isUnlocked("army")).toBe(false);
    expect(s.unlockSpecies("army")).toBe(true);
    expect(s.isUnlocked("army")).toBe(true);
    expect(s.get().mycel).toBe(100000 - SPECIES_UNLOCK.army);
  });

  it("will not sell a premium species for soft currency", () => {
    const s = rich();
    expect(s.canUnlock("demon")).toBe(false);
    expect(s.unlockSpecies("demon")).toBe(false);
    expect(s.isUnlocked("demon")).toBe(false);
    // ...but the shop can still grant it outright.
    s.grantSpecies("demon");
    expect(s.isUnlocked("demon")).toBe(true);
  });

  it("never charges twice for the same species", () => {
    const s = rich();
    s.unlockSpecies("army");
    const banked = s.get().mycel;
    expect(s.unlockSpecies("army")).toBe(false);
    expect(s.get().mycel).toBe(banked);
    expect(s.get().unlocked.filter((id) => id === "army").length).toBe(1);
  });

  it("refuses a species the player cannot afford", () => {
    const s = store();
    expect(s.unlockSpecies("bullet")).toBe(false);
    expect(s.isUnlocked("bullet")).toBe(false);
  });
});

/**
 * THE ROAD COMPOUNDS, because the colony does. It used to be a hundred rungs two hundred
 * and fifty trophies apart — even spacing for an even ladder — and a colony that multiplies
 * would clear the whole thing in a few dozen matches and then have nowhere to go.
 */
describe("colony road layout", () => {
  it("runs from the first rung to the last, every one bigger than the last", () => {
    const stops = roadStops();
    expect(stops.length).toBe(ROAD_STOPS);
    /*
     * THE FIRST RUNG IS ONE ORDINARY STEP ABOVE A NEW COLONY — "then next reward should
     * be as close to a starting unit count as the one reward it to another. Same ratio."
     * It used to be typed in at a hundred while a colony started at forty, so the first
     * step of the road was two and a half times a step and every one after it was 4%.
     */
    expect(stops[0]?.colony).toBe(Math.round(ROAD_FIRST));
    // Within a percent of the ladder's own ratio, not to the digit: every rung is
    // rounded to three significant figures for the player to read.
    const step = (a: number, b: number): number => b / a;
    expect(step(COLONY_START, stops[0]!.colony),
      "the first reward is not one step from the starting colony")
      .toBeCloseTo(ROAD_GROWTH, 1);
    expect(step(stops[0]!.colony, stops[1]!.colony), "the rungs are not evenly spaced")
      .toBeCloseTo(ROAD_GROWTH, 1);
    // ...AND THE STEP IS A REAL ONE: "should be a bigger gap between rewards, at least a
    // double". It was 4.4% a rung at five checkpoints a chapter; two checkpoints is 11%.
    expect(ROAD_GROWTH - 1, "the rungs are back to a few troops apart")
      .toBeGreaterThan(2 * 0.044);
    // Rounded to three significant figures, so the last rung lands near rather than on.
    expect(stops[stops.length - 1]?.colony).toBeCloseTo(ROAD_LAST, -4);
    stops.forEach((stop, i) => {
      expect(stop.index).toBe(i + 1);
      if (i > 0) {
        expect(stop.colony, `rung ${i + 1} is not past rung ${i}`)
          .toBeGreaterThan((stops[i - 1] as { colony: number }).colony);
      }
    });
  });

  /**
   * The road has to end where a real career ends. It used to run to two trillion — the
   * shape of a flat compounding win rate — and the last chapter paid a hundred and
   * thirty-six billion troops for one victory (§8a).
   */
  it("ends at a size a career actually reaches", () => {
    const last = roadStops()[ROAD_STOPS - 1] as { colony: number };
    expect(last.colony).toBeGreaterThan(1e6);
    expect(last.colony, "the last rung is past what a career climbs to").toBeLessThan(5e7);
    expect(stopReached(50), "a new colony is already on a rung").toBe(0);
    expect(stopReached(ROAD_FIRST)).toBe(1);
    expect(stopReached(1e15), "a colony past the end is not on the last rung").toBe(ROAD_STOPS);
  });

  /*
   * A CHAPTER IS A PICTURE AND THEN A PURSE, on both tracks. With five checkpoints a
   * chapter there was room to mix the two currencies inside one chapter; with two there
   * is one currency card, and the MIX is across chapters — mycelium on the odd ones,
   * pheromone on the even ones (`freePurse`/`passPurse`), which the swap then shuffles
   * between neighbours so the two tracks never show the same thing side by side.
   */
  it("pays one picture and one purse a chapter, and both currencies along the road", () => {
    const stops = roadStops();
    for (const track of ["free", "pass"] as const) {
      const kinds = new Set<string>();
      for (let chapter = 1; chapter <= ROAD_CHAPTERS; chapter++) {
        const rows = stops.filter((stop) => stop.chapter === chapter);
        expect(rows).toHaveLength(ROAD_CHAPTER_STOPS);
        let purses = 0;
        for (const stop of rows) {
          const reward = stop[track];
          expect(reward, `${track} pays nothing in chapter ${chapter}`).toBeTruthy();
          const fields = Object.keys(reward!).filter((key) => reward![key as keyof RoadReward]);
          // ONE THING PER CARD, always: a card that pays two things reads as neither.
          expect(fields).toHaveLength(1);
          // Honey is the purse of the chapter that ends an area.
          expect(!!reward?.honey, `honey in chapter ${chapter} of the ${track} track`)
            .toBe(track === "free" && chapter % REGION_CHAPTERS === 0 && isChapterEnd(stop.index));
          if (reward?.mycel || reward?.pheromone || reward?.honey) {
            purses += 1;
            kinds.add(fields[0] as string);
          }
        }
        expect(purses, `chapter ${chapter} of the ${track} track is all currency`).toBe(1);
      }
      expect([...kinds].sort()).toEqual([...(track === "free" ? ["honey"] : []), "mycel", "pheromone"]);
    }
  });

  /**
   * THE FIFTH IS THE ONE THAT CLOSES THE CHAPTER, so it has to be worth visibly more than
   * the four before it — which is the whole reason a chapter is five checkpoints and not
   * five identical ones.
   */
  it("pays the chapter's last checkpoint several times what the others pay", () => {
    for (const stop of roadStops()) {
      const rung = rungOfChapter(stop.index);
      expect(isChapterEnd(stop.index)).toBe(rung === ROAD_CHAPTER_STOPS);
      if (rung !== 1) continue;
      const first = worth(freeReward(stop.index));
      const last = worth(freeReward(stop.index + ROAD_CHAPTER_STOPS - 1));
      expect(last, `chapter ${stop.chapter}'s last checkpoint is not the big one`)
        .toBeGreaterThan(first * 2);
    }
  });

  /**
   * AND WIDENING A CHAPTER DID NOT MULTIPLY THE ROAD'S INCOME.
   *
   * A chapter used to be two rungs with one free reward on it; it is five with a reward on
   * each. Paying each of the five what that single stop paid would have been two and a
   * half times the free track's lifetime income — through the band `economy.test.ts` holds
   * mycelium to, and measured by nothing else in the suite. The five SPLIT a purse, so the
   * totals below are the ones the two-rung road paid, to the troop.
   */
  it("pays over the whole road exactly what the two-rung road paid", () => {
    const total = (reward: (i: number) => RoadReward | null): RoadReward => {
      let mycel = 0, pheromone = 0, honey = 0;
      for (let i = 1; i <= ROAD_STOPS; i++) {
        mycel += reward(i)?.mycel ?? 0;
        pheromone += reward(i)?.pheromone ?? 0;
        honey += reward(i)?.honey ?? 0;
      }
      return { mycel, pheromone, honey };
    };
    expect(total(freeReward)).toEqual({ mycel: 5625 - 1225, pheromone: 1000 - 200, honey: 800 }); // the ten that end an area
    expect(total(passReward)).toEqual({ mycel: 7750, pheromone: 1400, honey: 0 });
  });

  it("keeps every old claim id tied to the original currency amount", () => {
    for (let index = 1; index <= ROAD_STOPS; index++) {
      const chapter = Math.ceil(index / ROAD_CHAPTER_STOPS);
      const rung = rungOfChapter(index);
      // The opener pays the chapter's picture — an avatar or a trait — and keeps its own
      // id; the closer pays the chapter's WHOLE purse, since it is the only currency
      // checkpoint left (road.ts).
      if (rung === 1) continue;
      for (const track of ["free", "pass"] as const) {
        const paid = chapter % 2 === 0
          ? (track === "free" ? 40 : 56)
          : (track === "free" ? 100 + chapter * 5 : 310);
        const original = chapter % 2 === 0 ? { pheromone: paid } : { mycel: paid };
        const reward = rewardFor(`${track === "free" ? "f" : "p"}${index}`);
        // But for the ten that became honey, which are the same ten that are shown as it.
        if (!reward?.honey) expect(reward).toEqual(original);
        else expect(track).toBe("free");
      }
    }
    for (const stop of roadStops()) {
      expect(rewardFor(roadKey("free", stop.index)), "a card pays something other than what it shows").toEqual(stop.free);
    }
    for (const track of ["free", "pass"] as const) {
      const keys = roadStops().map((stop) => roadKey(track, stop.index));
      expect(new Set(keys).size).toBe(ROAD_STOPS);
    }
  });

  /** What a reward is worth at all, for the comparisons above. */
  const worth = (r: RoadReward | null): number => (r?.mycel ?? 0) + (r?.pheromone ?? 0) + (r?.honey ?? 0);

  /**
   * A reward of nothing is a checkpoint that lied, and "nothing" is not the same as "no
   * currency" any more: one rung a chapter pays the chapter's AVATAR instead of a share
   * of the purse (`platform/avatars.ts`). So what is held is that every checkpoint hands
   * over SOMETHING — and that the avatar rungs are the only ones paying no currency, or
   * the test would pass against a purse that had quietly stopped splitting.
   */
  it("always pays something when it pays at all", () => {
    let faces = 0, traits = 0;
    for (const stop of roadStops()) {
      for (const r of [stop.free, stop.pass]) {
        if (!r) continue;
        const coin = worth(r);
        if (r.avatar) { faces++; expect(coin).toBe(0); }
        else if (r.trait) { traits++; expect(coin).toBe(0); }
        else expect(coin).toBeGreaterThan(0);
      }
      if (stop.free?.avatar) expect(stop.pass?.trait).toBeTypeOf("string");
      expect(stop.pass?.avatar).toBeUndefined();
    }
    expect(faces).toBe(ROAD_CHAPTERS);
    expect(traits).toBe(ROAD_CHAPTERS);
  });

  /**
   * A rung is named by its INDEX, not its size. On a geometric ladder the size is a
   * rounded number that a retune would move, and a claim key has to outlive that.
   */
  it("advances guaranteed trait rarities in ten-chapter stages", () => {
    const tiers = ["common", "uncommon", "rare", "exceptional", "mythic"];
    for (let chapter = 1; chapter <= ROAD_CHAPTERS; chapter++) {
      const index = (chapter - 1) * ROAD_CHAPTER_STOPS + 1;
      const expected = tiers[Math.floor((chapter - 1) / 10)];
      expect(passReward(index)?.trait).toBe(expected);
      expect(rewardFor(roadKey("pass", index))?.trait).toBe(expected);
      expect(freeReward(index)?.avatar).toBeTruthy();
    }
  });

  it("resolves a claim key back to the same reward the road showed", () => {
    for (const stop of roadStops()) {
      expect(rewardFor(roadKey("pass", stop.index))).toEqual(passReward(stop.index));
      expect(rewardFor(roadKey("free", stop.index))).toEqual(freeReward(stop.index));
      expect(roadColony(roadKey("free", stop.index))).toBe(stopColony(stop.index));
      expect(roadColony(roadKey("pass", stop.index))).toBe(stopColony(stop.index));
    }
    for (const junk of ["", "x100", "f", "fNaN", "f-250", "f0", "f999"]) {
      expect(rewardFor(junk), `"${junk}" paid something`).toBeNull();
    }
  });
});

describe("claiming colony road rewards", () => {
  it("does not repay a saved reward after its card moves to a different checkpoint", () => {
    const kv = new MemoryStore();
    const saved = new ProfileStore(kv);
    saved.update((p) => {
      p.colony = ROAD_LAST;
      p.pass = true;
      p.roadClaimed = ["f2", "p1"];
      p.mycel = 52;
    });
    const reloaded = new ProfileStore(kv);
    // The two ids moved to the neighbouring chapter's checkpoint — which one is the
    // swap's business (road.ts), not this test's; what is held is that the CLAIM followed
    // them and neither pays twice.
    const movedFree = roadStops().map((s2) => roadKey("free", s2.index)).indexOf("f2") + 1;
    const movedPass = roadStops().map((s2) => roadKey("pass", s2.index)).indexOf("p1") + 1;
    expect(movedFree, "the free reward is not on the road at all").toBeGreaterThan(0);
    expect(movedPass, "the pass reward is not on the road at all").toBeGreaterThan(0);
    expect(movedFree, "the free reward never moved").not.toBe(2);
    expect(reloaded.claimRoad("f2")).toBe(false);
    expect(reloaded.claimRoad("p1")).toBe(false);
    expect(reloaded.get().mycel).toBe(52);
  });

  const withColony = (n: number, pass = false): ProfileStore => {
    const s = store();
    s.update((p) => { p.colony = n; p.pass = pass; });
    return s;
  };
  /** Rung 4 is the first that pays on BOTH tracks, so one size serves every case here. */
  const RUNG = 4;
  const REACHED = stopColony(RUNG);

  it("grants a premium trait atomically without a second avatar, currency or larva cost", () => {
    const kv = new MemoryStore();
    const s = new ProfileStore(kv);
    s.update((p) => { p.colony = stopColony(3); p.pass = true; });
    const before = structuredClone(s.get());
    expect(s.claimRoad("f3")).toBe(true);
    const avatars = [...s.get().avatars];
    expect(s.claimRoad("p3", () => .99)).toBe(true);
    const item = s.get().bag[0]!;
    expect(item.tier).toBe("common");
    const def = traitDef(item.def)!;
    expect(def.species === null || before.unlocked.includes(def.species)).toBe(true);
    expect(s.get().avatars).toEqual(avatars);
    expect(s.get().bag).toHaveLength(before.bag.length + 1);
    expect(s.get().traitSeq).toBe(before.traitSeq + 1);
    expect(s.get().mycel).toBe(before.mycel);
    expect(s.get().pheromone).toBe(before.pheromone);
    expect(s.get().larva).toBe(before.larva);
    const loaded = new ProfileStore(kv);
    expect(loaded.get().bag).toEqual(s.get().bag);
    expect(loaded.claimRoad("p3", () => 0)).toBe(false);
    expect(loaded.get().bag).toEqual(s.get().bag);
  });

  it("randomizes the trait without rerolling the promised rarity", () => {
    for (const [chapter, tier] of [[1, "common"], [11, "uncommon"], [21, "rare"],
      [31, "exceptional"], [41, "mythic"]] as const) {
      const index = (chapter - 1) * ROAD_CHAPTER_STOPS + 1;
      const found: string[] = [];
      for (const roll of [0, .999]) {
        const kv = new MemoryStore();
        const s = new ProfileStore(kv);
        s.update((p) => { p.colony = stopColony(index); p.pass = true; });
        const key = roadKey("pass", index);
        expect(s.claimRoad(key, () => roll)).toBe(true);
        const item = s.get().bag[0]!;
        expect(item.tier).toBe(tier);
        const def = traitDef(item.def)!;
        expect(def.species === null || s.get().unlocked.includes(def.species)).toBe(true);
        found.push(item.def);
        const loaded = new ProfileStore(kv);
        expect(loaded.get().bag).toEqual(s.get().bag);
        expect(loaded.claimRoad(key, () => 1 - roll)).toBe(false);
        expect(loaded.get().bag).toHaveLength(1);
      }
      expect(new Set(found).size).toBe(2);
    }
  });

  it("leaves a full-bag trait reward unclaimed until there is space", () => {
    const s = withColony(stopColony(3), true);
    s.update((p) => {
      p.bag = Array.from({ length: BAG_MAX }, (_, i) => ({ uid: `t${i}`, def: "u.raid", tier: "common" }));
      p.traitSeq = BAG_MAX;
    });
    expect(s.canClaimRoad("p3")).toBe(false);
    expect(s.claimRoad("p3")).toBe(false);
    expect(s.get().roadClaimed).not.toContain("p3");
    s.update((p) => { p.bag.pop(); });
    expect(s.claimRoad("p3", () => 0)).toBe(true);
    expect(s.get().bag).toHaveLength(BAG_MAX);
    expect(s.get().bag[0]?.uid).toBe(`t${BAG_MAX}`);
  });

  it("preserves previously claimed premium avatar keys without paying a replacement twice", () => {
    const kv = new MemoryStore();
    const s = new ProfileStore(kv);
    s.update((p) => { p.colony = ROAD_LAST; p.pass = true; p.roadClaimed = ["p3"]; });
    const loaded = new ProfileStore(kv);
    expect(loaded.get().roadClaimed).toContain("p3");
    expect(loaded.claimRoad("p3")).toBe(false);
    expect(loaded.get().bag).toHaveLength(0);
  });

  it("pays a reached free reward exactly once", () => {
    const s = withColony(REACHED);
    const key = roadKey("free", RUNG);
    expect(s.canClaimRoad(key)).toBe(true);
    expect(s.claimRoad(key)).toBe(true);
    expect(s.get().mycel + s.get().pheromone).toBeGreaterThan(0);
    const banked = s.get().mycel + s.get().pheromone;
    expect(s.claimRoad(key)).toBe(false);
    expect(s.get().mycel + s.get().pheromone).toBe(banked);
  });

  it("will not pay a reward the player has not reached", () => {
    const s = withColony(REACHED - 1);
    expect(s.claimRoad(roadKey("free", RUNG))).toBe(false);
    expect(s.get().mycel).toBe(0);
  });

  it("locks the pass track until the pass is owned", () => {
    const s = withColony(REACHED);
    const key = roadKey("pass", RUNG);
    expect(s.claimRoad(key)).toBe(false);
    s.grantPass();
    expect(s.claimRoad(key)).toBe(true);
  });

  /** The colony shrinks on a loss. A banked reward must not be revoked or re-payable. */
  it("keeps a claim after losing troops, reloading and reaching the milestone again", () => {
    const memory = new MemoryStore();
    const s = new ProfileStore(memory);
    s.update((p) => { p.colony = REACHED; });
    const key = roadKey("free", RUNG);
    s.claimRoad(key);
    const banked = s.get().mycel + s.get().pheromone;
    s.update((p) => { p.colony = 0; });
    expect(s.get().roadClaimed).toContain(key);
    expect(s.claimRoad(key)).toBe(false);
    const loaded = new ProfileStore(memory);
    loaded.update((p) => { p.colony = REACHED; });
    expect(loaded.canClaimRoad(key)).toBe(false);
    expect(loaded.claimRoad(key)).toBe(false);
    expect(loaded.get().mycel + loaded.get().pheromone).toBe(banked);
  });

  it("survives a save carrying junk claim keys", () => {
    const p = normalise({ roadClaimed: ["f4", "f4", "nonsense", 7, null, "p4"] });
    expect(p.roadClaimed).toEqual(["f4", "p4"]);
  });

  it("persists claims across a reload", () => {
    const kv = new MemoryStore();
    const first = new ProfileStore(kv);
    first.update((p) => { p.colony = REACHED; });
    first.claimRoad(roadKey("free", RUNG));
    expect(new ProfileStore(kv).get().roadClaimed).toContain(roadKey("free", RUNG));
  });
});

it("rejects alternate spellings of road checkpoints so they cannot pay twice", () => {
  const profile = rich();
  profile.update((p) => { p.colony = ROAD_LAST; p.pass = true; });
  expect(profile.claimRoad("f1")).toBe(true);
  const balance = profile.get().mycel;
  for (const key of ["f01", "f1.0", "f1e0", "f+1", "f 1", "f1.5", "p01", "p1.5"]) {
    expect(rewardFor(key)).toBeNull();
    expect(profile.claimRoad(key)).toBe(false);
  }
  expect(profile.get().mycel).toBe(balance);
});

it("cannot research a species that is not owned", () => {
  const s = rich();
  const before = s.get().pheromone;
  expect(s.buyResearch("bullet")).toBe(false);
  expect(s.get().pheromone).toBe(before);
  expect(s.get().research.bullet?.level).toBe(0);
});
