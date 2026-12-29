/**
 * THE HATCH'S ODDS, AS A PANEL THAT CAN STAND ANYWHERE.
 *
 * It began inside the hatch screen, where a player rolls — which is the right place for it
 * and, on its own, is not where BOTH STORES require it to be. Google Play and Apple say the
 * same thing in almost the same words: an app offering randomised virtual items for purchase
 * must disclose the odds of each outcome *prior to purchase*. The purchase here is LARVA,
 * and larva is bought in the shop, two screens away from the panel that says what a larva is
 * worth. So the panel had to become a thing rather than a closure.
 *
 * It is derived, never restated: `tierOdds()` reads the same weights the roll uses, so a
 * printed chance cannot drift from the real one. That was already the rule (PROJECT_GUIDE.md — the
 * odds are printed on the screen); this only gives it a second home.
 *
 * Five ROWS rather than a sentence, because the order is the message: the colours run from
 * the outcome that turns up most to the one that almost never does, and a player reads the
 * shape of that before they read any number on it.
 */
import { HATCH_AVATAR_CHANCE, HATCH_AVATAR_TIERS, TRAIT_TIER, TRAIT_TIERS, tierOdds } from "../platform";
import type { TraitTier } from "../platform";
import { TIERS } from "../engine";
import { el } from "./chrome";

/** A whole number where it is one, a decimal only where the figure needs it. */
export const trimPct = (pct: number): string =>
  pct >= 10 || Number.isInteger(pct) ? String(Math.round(pct)) : pct.toFixed(1);

/**
 * Build the panel: a larva's chances, or a chest's when they are handed in.
 *
 * `heading` is what the screen calls it, and an EMPTY one draws no heading at all.
 *
 * THE HATCH PASSES NOTHING, and the SHOP must always pass something. On the hatch the
 * panel sits under a button that says Hatch, beside a purse counting larva, on a screen
 * titled "Lucky hatch" — "Chances" there was a label on the only thing it could be the
 * chances of, and the line it took is room the screen needed once a second button went
 * under the first. In the SHOP it is a row of percentages under a PRICE, and a
 * disclosure with no subject is worse than none: that is the store requirement this
 * panel exists for (§ LOOT BOX ODDS GO BEFORE THE PURCHASE), so the heading is what
 * carries it there. `store-policy.test.ts` holds the shop's.
 */
export function buildOdds(heading = "", chances?: Readonly<Record<TraitTier, number>>): HTMLElement {
  const box = el("div", "hatchodds");
  if (heading) box.appendChild(el("div", "ho-h", heading));
  /*
   * THE FIVE SIT IN THEIR OWN ROW.
   *
   * They used to be children of the panel itself, beside the heading and the note — which
   * works while the panel is a stack and cannot work once the five are a GRID, because a
   * heading and a two-line note would be cells in it. One wrapper, and the panel stays a
   * column of three things: what it is, the five, and what else to know.
   */
  const rows = el("div", "ho-rows"), tiers = TRAIT_TIERS.filter((id) => !chances || chances[id] > 0);
  rows.style.setProperty("--tiers", String(tiers.length));
  for (const id of tiers) {
    const tier = TRAIT_TIER[id];
    const row = el("div", "ho-row");
    row.style.setProperty("--tier", tier.colour);
    row.append(
      el("span", "ho-dot"),
      el("span", "ho-n", tier.name),
      el("span", "ho-p", `${trimPct(chances ? chances[id] : tierOdds(id))}%`),
    );
    rows.appendChild(row);
  }
  box.appendChild(rows);
  // What follows is about a larva.
  if (chances) return box;
  const avatarNames = HATCH_AVATAR_TIERS
    .filter((_, i) => i === 0 || i === HATCH_AVATAR_TIERS.length - 1)
    .map((t) => TIERS[t].name).join("–");
  const note = el("div", "ho-note");
  note.append(
    el("span", "ho-line", `${avatarNames}: ${100 - HATCH_AVATAR_CHANCE}% traits · ${HATCH_AVATAR_CHANCE}% avatars.`),
    el("span", "ho-line", "Common, Exceptional and Mythic: traits only."),
    el("span", "ho-line", "Completed avatar pools pay same-rarity traits."),
  );
  box.appendChild(note);
  return box;
}
