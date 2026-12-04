# Big resource piles

The same paintings as `../shelf/`, at the size the **reward reveal** actually draws them.

The supplied shop art is **100 x 100** — right for the 70px shop tile and an 8x blow-up
in the full-screen reveal, which was reported from a phone as the pop-ups looking
compressed. They are not compressed; they are small.

- **Same filename as in `../shelf/`** (the product id with its dot hyphenated):
  `mycel-1500.png`, `pher-900.png`. A name that does not match is SILENT — the reveal
  falls back to the small pile exactly as it does with an empty folder.
- **Paint them 1000 x 1000**, which covers the largest reveal on a three-times screen.
- `.png` or `.webp`. A PNG is lossless and these are flat illustrations, so it is the
  safer choice; a WebP at q90+ is fine too.

Dropping a file in is the whole change: `src/ui/reward-reveal.ts` prefers it, and the
small-art cap on the card lifts by itself.
