import { describe, expect, it } from "vitest";
import { CHAMBER_MAX, NEUTRAL_MODS, SPECIES, combatPower } from "../../engine";
import type { SpeciesId } from "../../engine";
import { campaignOpponent } from "../campaign-ai";
import type { CampaignOpponent } from "../campaign-ai";
import { TRAIT_TIERS, combine, slotsOpen, totalsOf, traitDef } from "../traits";
import type { TraitTier } from "../traits";
import { ROAD_CHAPTER_STOPS, stopColony } from "../road";
import { modsFrom, ProfileStore } from "../profile";
import { MemoryStore } from "../storage";

const ALL = Object.keys(SPECIES) as SpeciesId[];
/** A player at this chapter with this much of everything, 0 to 1. */
const player = (chapter: number, much: number, species: SpeciesId = "fire"): ProfileStore => {
  const s = new ProfileStore(new MemoryStore()), n = Math.round(10 * much), slots = Math.round(slotsOpen(chapter) * much);
  s.update((p) => {
    p.colony = stopColony((chapter - 1) * ROAD_CHAPTER_STOPS + 2);
    p.research[species] = { level: n } as never;
    for (const room of Object.keys(CHAMBER_MAX)) (p.hill as Record<string, number>)[room] = n;
    const tier = TRAIT_TIERS[Math.min(4, Math.floor(much * 5))] as TraitTier;
    p.bag = ["hill", species].flatMap((bench) => Array.from({ length: slots }, (_, i) => ({
      uid: `${bench}${i}`, tier, def: ["u.mandible", "u.cuticle", "u.gland"][i % 3] as string,
    })));
    p.wearing = { hill: [], [species]: [] };
    for (const bench of ["hill", species] as const) p.wearing[bench] = p.bag.filter((b) => b.uid.startsWith(bench)).map((b) => b.uid);
  });
  return s;
};
const upgrades = (bot: CampaignOpponent): number => (bot.mods.researchLevel ?? 0)
  + Object.keys(CHAMBER_MAX).reduce((n, room) => n + bot.mods[room as keyof typeof CHAMBER_MAX], 0);

describe("the computer opponent's things", () => {
  it("has nothing against a player who has nothing", () => {
    for (let seed = 1; seed < 20; seed++) {
      const other = campaignOpponent(1, "army", player(1, 0).fielding("fire"), seed * 7919);
      expect(other.mods).toEqual({ ...NEUTRAL_MODS, researchLevel: 0 });
      expect([...other.traits.hill, ...other.traits.species]).toEqual([]);
    }
    const bot = campaignOpponent(1, "leafcutter", player(1, 0).fielding("fire"), 7);
    expect(bot.control).toEqual({ version: 1, chapter: 1, skill: 0 });
  });

  /** What the upgrades are worth, over the colony with nothing. */
  const earned = (bot: CampaignOpponent, species: SpeciesId): number => bot.power.total - combatPower(species, NEUTRAL_MODS).total;
  const shares = (chapter: number, much: number, species: SpeciesId, n = 40): number[] => {
    const mine = player(chapter, much).fielding("fire"), own = combatPower("fire", mine.mods).total - combatPower("fire", NEUTRAL_MODS).total;
    return Array.from({ length: n }, (_, k) => earned(campaignOpponent(chapter, species, mine, k * 104729), species) / own);
  };

  it("has earned about what the player has, whatever either of them fields", () => {
    for (const [chapter, much] of [[6, 0.3], [12, 0.5], [25, 0.7], [40, 0.9]] as const) {
      for (const species of ALL) for (const share of shares(chapter, much, species, 12)) {
        expect(share, `${species} in chapter ${chapter}`).toBeGreaterThan(0.55);
        expect(share, `${species} in chapter ${chapter}`).toBeLessThan(1.12);
      }
    }
  });

  it("shows the colony in the number: the same upgrades on a stronger one read higher", () => {
    const mine = player(20, 0.6).fielding("fire");
    const middle = (species: SpeciesId): number =>
      Array.from({ length: 40 }, (_, k) => campaignOpponent(20, species, mine, k * 104729).power.total).reduce((a, b) => a + b) / 40;
    expect(middle("leafcutter") - middle("army")).toBeGreaterThan(60);
  });

  it("has less than a new player, and more or less than an old one", () => {
    const early = shares(2, 0.4, "leafcutter"), late = shares(50, 0.7, "leafcutter");
    expect(Math.max(...early)).toBeLessThan(0.97);
    expect(Math.min(...early)).toBeLessThan(0.8);
    expect(Math.min(...late)).toBeLessThan(0.95);
    expect(Math.max(...late)).toBeGreaterThan(1.03);
  });

  it("has research, rooms and traits of its own, about as many as the player and never the same twice", () => {
    const mine = player(20, 0.5).fielding("fire"), seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const bot = campaignOpponent(20, "carpenter", mine, seed * 7919);
      seen.add(JSON.stringify([bot.mods, bot.traits]));
      expect(bot.mods.researchLevel).toBeGreaterThan(1);
      expect(bot.mods.researchLevel).toBeLessThan(9);
      expect(upgrades(bot)).toBeGreaterThan(18);
      expect(upgrades(bot)).toBeLessThan(42);
      expect(bot.traits.hill.length).toBeGreaterThan(0);
      expect(bot.traits.species.length).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(30);
  });

  it("is the same opponent however often it is asked about", () => {
    const mine = player(20, 0.5).fielding("fire");
    expect(campaignOpponent(20, "ghost", mine, 99)).toEqual(campaignOpponent(20, "ghost", mine, 99));
  });

  it("owns nothing a player could not, and is rated on exactly what it plays with", () => {
    for (const [chapter, much] of [[1, 0.1], [7, 0.4], [18, 0.6], [50, 1]] as const) {
      const mine = player(chapter, much).fielding("fire");
      for (const species of ALL) {
        const bot = campaignOpponent(chapter, species, mine, chapter * 31);
        expect(bot.mods.researchLevel).toBeLessThanOrEqual(10);
        for (const [room, max] of Object.entries(CHAMBER_MAX)) expect(bot.mods[room as keyof typeof CHAMBER_MAX]).toBeLessThanOrEqual(max);
        for (const bench of [bot.traits.hill, bot.traits.species]) {
          expect(bench.length).toBeLessThanOrEqual(slotsOpen(chapter));
          expect(bench.every((t) => !!traitDef(t.def))).toBe(true);
          if (chapter < 5) expect(bench.every((t) => t.tier === "common" || t.tier === "uncommon")).toBe(true);
        }
        const totals = combine(totalsOf(bot.traits.hill), totalsOf(bot.traits.species));
        expect([bot.mods.atkPct, bot.mods.defPct, bot.mods.boonPct]).toEqual([totals.atkPct, totals.defPct, totals.luckPct]);
        expect(bot.power).toEqual(combatPower(species, bot.mods));
      }
    }
  });

  it("plays by the chapter, whatever it owns", () => {
    const weak = campaignOpponent(50, "fire", player(50, 0).fielding("fire"), 3), strong = campaignOpponent(50, "fire", player(50, 1).fielding("fire"), 3);
    expect(weak.control).toEqual(strong.control);
    expect(campaignOpponent(NaN, "fire", player(1, 0).fielding("fire"), 3).control.chapter).toBe(1);
  });

  it("rates equipped active traits but not inventory, money, cosmetics or passive storage", () => {
    const s=new ProfileStore(new MemoryStore());
    const initial=s.powerFor("fire").total;
    s.update(p=>{p.mycel=999999;p.pheromone=999999;p.granary=7;p.bag=[{uid:"one",def:"u.mandible",tier:"mythic"}];});
    expect(s.powerFor("fire").total).toBe(initial);
    s.update(p=>{p.wearing.hill=["one"];});
    expect(s.powerFor("fire").total).toBeGreaterThan(initial);
    expect(s.powerFor("fire")).toEqual(combatPower("fire",modsFrom(s.get(),"fire")));
  });
});
