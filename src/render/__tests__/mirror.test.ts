/**
 * TWO COLONIES OF THE SAME ANT, TOLD APART.
 *
 * "For each specie we need to have a main color which we already have and a slightly
 * darker version for when same colonies play against each other so there is distinction.
 * Also for each player's perspective they will be the one with main color."
 *
 * Two rules, and the second is the one worth guarding: the darker twin is always the
 * OTHER side. Each device paints its own player in the colour that player chose, so
 * nobody ever has to play a colour that is not theirs.
 */
import { describe, expect, it } from "vitest";
import { SPECIES_COL, lookCol, mirrorPal, setFactionColor, shade, sharePalette } from "../palette";
import type { Look, SpeciesId } from "../../engine";

const vars = (): Record<string, string> => {
  const s = document.documentElement.style;
  return {
    you: s.getPropertyValue("--you"), ai: s.getPropertyValue("--ai"),
    youDark: s.getPropertyValue("--you-dark"), aiDark: s.getPropertyValue("--ai-dark"),
  };
};

describe("the darker twin", () => {
  it("is the same hue, carried down", () => {
    for (const id of Object.keys(SPECIES_COL) as SpeciesId[]) {
      const base = SPECIES_COL[id];
      const twin = mirrorPal(base);
      for (let i = 0; i < 3; i++) {
        const b = parseInt((base[i] as string).slice(1), 16);
        const t = parseInt((twin[i] as string).slice(1), 16);
        expect(t, `${id}[${i}] did not darken`).toBeLessThan(b);
      }
      // Far enough down to read across a board, not so far it turns black.
      expect(shade("#ffffff", 0.62)).toBe("#9e9e9e");
    }
  });

  it("never collides with the colour it is a twin of", () => {
    for (const id of Object.keys(SPECIES_COL) as SpeciesId[]) {
      expect(mirrorPal(SPECIES_COL[id])[0]).not.toBe(SPECIES_COL[id][0]);
    }
  });

  it("leaves anything that is not a hex colour alone", () => {
    expect(shade("rgba(0,0,0,.5)", 0.62)).toBe("rgba(0,0,0,.5)");
    expect(shade("#12345", 0.62)).toBe("#12345");
  });
});

describe("knowing when it is needed", () => {
  it("sees two colonies that would be painted the same", () => {
    expect(sharePalette("fire", "fire")).toBe(true);
    expect(sharePalette("fire", "ghost")).toBe(false);
  });

  it("asks about the PALETTE, not the species", () => {
    // A skin replaces a species' palette outright, so two of the same ant in different
    // skins already read apart and must not both be moved.
    const skin = { pal: ["#112233", "#223344", "#001122"] } as unknown as Look;
    expect(sharePalette("fire", "fire", skin), "a skinned colony was treated as a twin")
      .toBe(false);
    // ...and two different species that landed on one palette would still be moved.
    expect(sharePalette("fire", "ghost", null, { pal: lookCol("fire") } as unknown as Look))
      .toBe(true);
  });
});

describe("who moves", () => {
  it("leaves this player in their own colour and drops the other side", () => {
    setFactionColor("you", "fire");
    setFactionColor("ai", "fire", null, true);
    const v = vars();
    expect(v.you, "the player was recoloured").toBe(SPECIES_COL.fire[0]);
    expect(v.ai, "the opponent is the same colour as the player").not.toBe(v.you);
    expect(v.ai).toBe(mirrorPal(SPECIES_COL.fire)[0]);
    expect(v.aiDark, "the twin kept the other colony's shadow")
      .toBe(mirrorPal(SPECIES_COL.fire)[2]);
  });

  it("does nothing at all when the two already differ", () => {
    setFactionColor("you", "fire");
    setFactionColor("ai", "ghost", null, sharePalette("fire", "ghost"));
    expect(vars().ai, "a colony that needed no twin was darkened").toBe(SPECIES_COL.ghost[0]);
  });
});
