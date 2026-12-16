/**
 * THE SHOP'S PAINTED GOODS.
 *
 * The folder IS the table, the fifth time this app uses that rule — so the only thing
 * that can go wrong is a NAME, and a name that does not match is silent: the glob finds
 * the file, the lookup misses it, and the tile falls back to the chrome's mark exactly
 * as it does when nothing has been painted at all. A shelf that was painted and is not
 * being shown looks identical to one nobody has painted yet.
 *
 * So what is held here is the naming rule itself, from both ends: every product can be
 * painted, and every file in the folder is some product's.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SHOP_PRODUCTS } from "../../platform";
import { shelfArt, shelfKey } from "../shelf";

const DIR = resolve(__dirname, "..", "shelf");

/** The filename a product's painting has to carry, asked of the module itself — a
 *  second copy of the rule here would pass while the lookup used another one. */
const fileFor = (id: string): string => shelfKey(id);

describe("a shelf is painted by dropping a file in", () => {
  /**
   * THE DOT IS THE WHOLE TRAP. A product id is `mycel.220`, and a dot in a filename is
   * an extension to everything that will ever touch this folder — the glob's own name
   * pattern stops at it. So the key is hyphenated, and a file named after the id
   * verbatim would be found by the build and matched by nothing.
   */
  it("names every product with a key that carries no dot", () => {
    for (const p of SHOP_PRODUCTS) {
      expect(fileFor(p.id), `${p.id} cannot be painted`).toMatch(/^[\w-]+$/);
    }
  });

  /** A missing painting is not a hole — the caller draws the chrome's mark instead. */
  it("answers null for a shelf nobody has painted", () => {
    expect(shelfArt("no.such.product")).toBeNull();
  });

  /**
   * AND NOTHING SITS IN THE FOLDER DOING NOTHING. A file whose name is not a product's
   * is precached, downloaded and never shown; this is the only thing that would say so.
   * The daily gift is not in `SHOP_PRODUCTS` — it is free — so it is named here.
   */
  /**
   * EVERY CURRENCY SHELF IS PAINTED, AND AT THE SIZE IT WAS SUPPLIED AT.
   *
   * Two of the six — the cheapest crystal and the cheapest mycelium — had no painting
   * and fell back to the chrome mark, so the shop had four pictures and two coins. All
   * six were supplied together and all six are in the folder; this is what says so, and
   * what says they are the 400px originals rather than the 100px ones they replaced
   * ("keep them high res like they are, dont compress them"). The width comes out of the
   * PNG's own IHDR, so nothing has to decode an image to check it.
   */
  it("paints every currency shelf, at the resolution they were supplied at", () => {
    // The LARVA bundles are `kind: "currency"` too, and they are painted webps supplied
    // separately; the two spendable resources are the ones that carry a currency mark.
    const currency = SHOP_PRODUCTS.filter(
      (p) => p.icon === "mycel" || p.icon === "pheromone");
    expect(currency.length, "the currency shelves moved").toBe(6);
    for (const p of currency) {
      const file = resolve(DIR, `${fileFor(p.id)}.png`);
      expect(existsSync(file), `${p.id} has no painting`).toBe(true);
      const buf = readFileSync(file);
      expect(buf.readUInt32BE(16), `${p.id} is not the supplied resolution`).toBe(400);
    }
    // ...and the single coin the whole app wears is the same picture, same size.
    for (const mark of ["mycel", "pheromone"]) {
      const buf = readFileSync(resolve(DIR, "..", "hud", `${mark}.png`));
      expect(buf.readUInt32BE(16), `the ${mark} mark is not the supplied resolution`)
        .toBe(400);
    }
  });

  it("has a product for every file in the folder", () => {
    if (!existsSync(DIR)) return;             // nothing painted yet is a legal state
    const owned = new Set([...SHOP_PRODUCTS.map((p) => fileFor(p.id)), "daily-gift"]);
    const stray = readdirSync(DIR).filter((f) => /\.(?:webp|png)$/.test(f) && !owned.has(f.replace(/\.(?:webp|png)$/, "")));
    expect(stray, "these paintings are not any product's and will never be shown")
      .toEqual([]);
  });
});
