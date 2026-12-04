/**
 * THE SHOP'S PAINTED GOODS, ONE FILE PER PRODUCT.
 *
 * The design draws every shelf as a 70px painting — a chest for the daily gift, a heap of
 * larva that grows with the price, a pile of crystals, a pile of mycelium, the pass. Those
 * are artwork and there is nothing to derive them from, so this is the same table the
 * chrome's marks, the home artwork, the region grounds and the colony covers all are:
 * **the folder IS the table.** `src/ui/shelf/mycel-220.webp` IS the 220-mycelium tile, and
 * painting a shelf is dropping a file in.
 *
 * THE KEY IS THE PRODUCT ID WITH ITS DOT HYPHENATED (`mycel.220` → `mycel-220`), because a
 * dot in a filename is an extension to anything reading one — the glob's own name pattern
 * would stop at it, and so does half the tooling that will ever touch this folder.
 *
 * AND A MISSING FILE IS NOT A HOLE: `shelfArt` answers null and the caller falls back to
 * the currency's own chrome mark, which is already painted. That is what let this screen
 * land before any of the shelf artwork existed — a shop showing its currencies at 70px is
 * a shop mid-redesign, where a shop showing nine empty boxes is a broken one.
 */

/** What the build found, keyed by the hyphenated product id. */
const PAINTED: Record<string, string> = (() => {
  const found: Record<string, string> = {};
  const files = import.meta.glob<string>("./shelf/*.{webp,png}", {
    eager: true, query: "?url", import: "default",
  });
  for (const [path, url] of Object.entries(files)) {
    const name = /\/([\w-]+)\.(?:webp|png)$/.exec(path)?.[1];
    if (name) found[name] = url;
  }
  return found;
})();

/**
 * The name a product's painting is filed under — the ONE place the dot rule lives, so
 * the lookup and anything checking the folder cannot disagree about it.
 */
export const shelfKey = (id: string): string => id.replace(/\./g, "-");

/** How many shelves are painted. Nothing but a test reads this. */
export const shelfPainted = (): number => Object.keys(PAINTED).length;

/** The painting for a product id, or null where there is no file and the mark stands. */
export const shelfArt = (id: string): string | null => PAINTED[shelfKey(id)] ?? null;

/**
 * THE SAME PILE, PAINTED BIG — `src/ui/shelf-xl/`.
 *
 * The shop draws a shelf at 70px and the supplied artwork is 100 square, which is right
 * for that tile and for nothing else. The REWARD REVEAL is a full-screen moment with the
 * pile as its hero, up to 320 CSS pixels — 960 on a three-times phone, which is a
 * TENFOLD upscale of a hundred-pixel picture. Reported from a phone as the pop-up images
 * looking compressed; they are not compressed at all (they are lossless PNGs), they are
 * small, and no amount of re-encoding fixes a picture that does not have the pixels.
 *
 * So the big versions get a folder of their own, keyed exactly as the small ones are. It
 * is the same rule the colony covers follow with `covers/` and `covers-cut/`: two sets,
 * because the two boxes are not the same box, and dropping a file in is the whole change.
 *
 * THE FOLDER IS EMPTY. Until it is not, the reveal falls back to the small pile AND
 * stops blowing it up to fill the card (`reward-reveal.ts`) — a smaller picture is
 * better than a soft one, and the cap lifts by itself the day a file lands here. Paint
 * them at **1000 square** to cover the largest reveal on a three-times screen.
 */
const PAINTED_XL: Record<string, string> = (() => {
  const found: Record<string, string> = {};
  const files = import.meta.glob<string>("./shelf-xl/*.{webp,png}", {
    eager: true, query: "?url", import: "default",
  });
  for (const [path, url] of Object.entries(files)) {
    const name = /\/([\w-]+)\.(?:webp|png)$/.exec(path)?.[1];
    if (name) found[name] = url;
  }
  return found;
})();

/** How many big piles are painted. Nothing but a test reads this. */
export const shelfXlPainted = (): number => Object.keys(PAINTED_XL).length;

/** The big painting for a product id, or null where only the shop-sized one exists. */
export const shelfXl = (id: string): string | null => PAINTED_XL[shelfKey(id)] ?? null;
