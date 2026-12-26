/**
 * THE COPY CANNOT LIE ABOUT THE RULES.
 *
 * Every ability's description carried its own hand-typed copy of the numbers it describes,
 * and one of them was wrong for as long as the game existed: Venom Rain promised "10
 * troops/turn" while the engine took 7 — ported verbatim from the legacy build, wrong in
 * both, and invisible because nothing compared the sentence to the rule.
 *
 * The descriptions are built from `config.ts` now, so this file's job is to hold that they
 * still ARE: a future edit that types a number back into the prose is exactly the mistake
 * this is here to catch, and it would pass every other test in the suite.
 */
import { describe, expect, it } from "vitest";
import { SPECIES } from "../species";
import type { SpeciesId } from "../types";
import {
  ARMOUR_DEF, BUD_MIN, FIRE_BITE, FLEE_REACH, FORTIFY_DEF, FORTIFY_GAIN,
  FORTIFY_TURNS, GALLERY_GROWTH, GARDEN_GROWTH, BUD_SHARE, KEEP_TUNNEL, LEAF_TURNS, SWARM_BITE, VENOM_BITE, VENOM_TURNS, asPct, sharePct,
} from "../config";

const descOf = (id: SpeciesId): string => SPECIES[id].ability.desc;

describe("what an ability says it does", () => {
  /** The one that was wrong, named on its own so a regression reads as itself. */
  it("states Venom Rain's real bite, not the legacy build's", () => {
    expect(VENOM_BITE).toBe(4);
    expect(descOf("bullet")).toContain(`${VENOM_BITE} troops/turn`);
    expect(descOf("bullet"), "the legacy figure is back").not.toContain("10 troops/turn");
  });

  it("quotes the engine for every number a player counts with", () => {
    expect(descOf("ghost")).toContain(`${KEEP_TUNNEL} workers`);
    expect(descOf("pharaoh")).toContain(`${BUD_MIN}+ troops`);
    expect(descOf("leafcutter")).toContain(`${LEAF_TURNS} turns`);
    expect(descOf("leafcutter")).toContain(`+${asPct(ARMOUR_DEF)}% and grows ${GARDEN_GROWTH} more`);
    expect(descOf("ghost")).toContain(`${GALLERY_GROWTH} more troops a turn`);
    expect(descOf("pharaoh")).toContain(`${sharePct(BUD_SHARE)}% its size`);
    expect(descOf("fire")).toContain("one turn");
    expect(descOf("fire")).toContain(`${sharePct(FIRE_BITE)}% of their troops`);
    expect(descOf("army")).toContain(`${sharePct(SWARM_BITE)}% of their troops`);
    expect(descOf("carpenter")).toContain(`+${sharePct(FORTIFY_GAIN)}% garrison`);
    expect(descOf("carpenter")).toContain(`+${asPct(FORTIFY_DEF)}% for ${FORTIFY_TURNS} turns`);
    expect(descOf("bullet")).toContain(`for ${VENOM_TURNS} turns`);
    expect(descOf("demon")).toContain(`within ${FLEE_REACH} tiles`);
  });

  /**
   * THE REAL GUARD. Every check above would still pass if somebody typed the current value
   * back in as a literal — it only breaks on the day the constant is retuned, which is the
   * day nobody is looking at this file. So the numbers are MOVED and the copy has to move
   * with them: a description that does not follow is one that was hand-written again.
   */
  it("follows the constants when they are retuned, rather than restating them", async () => {
    const config = await import("../config");
    const cases: [SpeciesId, keyof typeof config, string][] = [
      ["bullet", "VENOM_BITE", " troops/turn"],
      ["pharaoh", "BUD_MIN", "+ troops"],
      ["ghost", "KEEP_TUNNEL", " workers"],
      ["demon", "FLEE_REACH", " tiles"],
    ];
    for (const [id, key, tail] of cases) {
      const value = config[key] as number;
      // The sentence must contain the live value and NOT the value either side of it —
      // a hard-typed number would keep matching one of those after a retune.
      expect(descOf(id), `${id} does not quote ${key}`).toContain(`${value}${tail}`);
      expect(descOf(id), `${id} looks hand-typed`).not.toContain(`${value + 1}${tail}`);
    }
  });

  /**
   * A BLURB IS ONE SENTENCE.
   *
   * It is the line under the colony's name on the Antarium's hero, and it ran to two —
   * "Balanced & territorial. The honest fighter." — where the second half mostly restated
   * the first in other words. One line, so the hero reads at a glance.
   *
   * The Demon Ant is the one that kept its SECOND half: its first was "Premium.", which
   * is already a tag printed above the name on the same card.
   */
  it("gives every colony a one-sentence blurb", () => {
    for (const species of Object.values(SPECIES)) {
      const blurb = species.blurb;
      expect(blurb.length, `${species.id} has no blurb`).toBeGreaterThan(0);
      expect(blurb.endsWith("."), `${species.id}'s blurb does not end in a full stop`)
        .toBe(true);
      // Exactly one full stop, and it is the last character: a second sentence puts one
      // anywhere earlier. "&" is fine; an abbreviation would not be, and none is used.
      expect(blurb.indexOf("."), `${species.id}'s blurb is two sentences: "${blurb}"`)
        .toBe(blurb.length - 1);
    }
  });

  it("gives every colony an ability with a name and a description", () => {
    for (const species of Object.values(SPECIES)) {
      expect(species.ability.name.length).toBeGreaterThan(0);
      expect(species.ability.desc.length).toBeGreaterThan(40);
      expect(species.ability.cooldown).toBeGreaterThan(0);
      // A description that still holds a template hole never got interpolated.
      expect(species.ability.desc).not.toContain("${");
    }
  });
});

/**
 * EVERY COLONY IS AN ANT, AND ITS NAME SAYS SO.
 *
 * Six of the eight always did — Fire Ant, Ghost Ant, Army Ant — and two were bare,
 * "Leafcutter" and "Carpenter", which reads as two kinds of thing in one list: a species
 * beside a trade. Reported as exactly that, and it is a rule rather than a pair of typos,
 * so it is held for whatever is added next rather than for the two that were fixed.
 */
describe("a colony's name", () => {
  it("names every colony as an ant", () => {
    for (const s of Object.values(SPECIES)) {
      expect(s.name, `${s.id} is not named as an ant`).toMatch(/\bAnt$/);
    }
  });
});
