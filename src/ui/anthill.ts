/**
 * THE NEST, READ AS A SOIL PROFILE.
 *
 * It used to be a shaft: rooms alternating left and right of a drawn tunnel, each one a
 * button that opened a panel with the description, the comparison, the pips and the
 * price. Everything a player wanted was two taps away and the screen itself said only
 * "there are six rooms".
 *
 * Asked for directly: "it needs to be like we are looking at the layers of dirt ... they
 * have a name for each layer of the dirt ... each layer is a different upgrade type we
 * have ... block should also show immediately what the upgrade is and it should also
 * have button for upgrade immediately there."
 *
 * So: SIX HORIZONS, top to bottom (platform/catalogue.ts names them), each one a band of
 * soil with its upgrade cut into it. The level squares, what the next level buys and the
 * BUY BUTTON are all on the band — nothing a player acts on is behind a tap any more.
 * What is left for the popup is the description, which is the one thing that is read once
 * and never again, so it moved behind a `!` of its own.
 *
 * AND THE LAYERS OPEN DOWNWARD. The first chamber is open from the start and each one
 * below it waits for the one above to reach level 3 (`store.chamberUnlocked`). A locked
 * band is dimmed with a lock on it, which is the whole of what it says: a band that
 * listed a price it will not take is a control pretending to be one.
 */
import { groupSections } from "./groups";
import { chamberCost } from "../engine";
import { granaryHourPct } from "../platform";
import { CHAMBERS, CHAMBER_UNLOCK_AT, GRANARY_MAX, HORIZONS, compact } from "../platform";
import type { ChamberDef, GranaryState, Horizon, ProfileStore } from "../platform";
import { buyButton, el, pips, redraw, screenEl, screenHeader, toast } from "./chrome";
import { icon } from "./icons";
import { buildTraitSlots } from "./traits";
import { chamberArt } from "./anthill-art";
/** The open-state key for the granary. It has no ChamberId — it is not a chamber. */
const GRANARY = "granary";

export function buildAnthill(store: ProfileStore): HTMLElement {
  const root = screenEl("anthill");

  const render = (): void => {
    const profile = store.get();
    redraw(root);

    /*
     * THE WHOLE SCREEN IS THE SOIL, and the title's own band is the first layer of it.
     *
     * Asked for directly: "that whole top part before granary should feel also like
     * layer." It holds what every other screen's header holds — the title and the purse —
     * and the traits directly under it at the gap every screen keeps between a title and
     * its first content. It is the SURFACE: the ground a player is standing on before
     * any of it has been dug.
     *
     * The 420px meadow painting that used to be here is gone ("we dont need that
     * background image anymore"), and so is the excavation bar that sat on it ("remove
     * that excavation progress bar, we dont need that") — six bands that each show their
     * own squares are already the count, and a seventh figure summing them was the same
     * fact once more in smaller type.
     */
    const column = el("div", "hzs");

    const surface = el("section", "hz hz-surface");
    screenHeader(surface, { title: "Anthill", mycel: profile.mycel });
    /*
     * The traits are STANDALONE here: no "Traits" heading and no attack/defence/CDR
     * summary. Those three figures are a reading of the slots, and under a title with
     * nothing else between them they were the first thing on the screen — a table of
     * percentages where the screen is meant to open on the nest.
     */
    surface.appendChild(buildTraitSlots(store, { scope: "hill", standalone: true }));
    column.appendChild(surface);

    for (const horizon of HORIZONS) {
      const band = horizon.upgrade === GRANARY
        ? granaryBand(horizon, store.granary(), profile.mycel, profile.colony, {
          onBuy: () => {
            if (!store.buyGranary()) return;
            render();
            toast(root, `Granary → Lv ${store.get().granary}`, "hive");
          },
        })
        : chamberBand(horizon, store, {
          onBuy: (ch) => {
            if (!store.buyChamber(ch.id)) return;
            render();
            toast(root, `${ch.name} → Lv ${store.get().hill[ch.id] ?? 0}`, "hive");
          },
        });
      if (band) column.appendChild(band);
    }

    root.appendChild(column);
    groupSections(root);
  };

  render();
  return root;
}

/* ------------------------------------------------------------------- A BAND */

/*
 * THE "LEVEL n / max" CAPTION LIVED HERE and lasted one build ("remove level note"). The
 * squares already say how far along a room is, and a line of words saying it again was
 * the second thing on a band whose whole point is that nothing on it is spare.
 */

/** What a layer shows instead of an upgrade: the lock, and what opens it. */
function lockOver(need: ChamberDef): HTMLElement {
  const box = el("div", "hz-lock");
  box.appendChild(icon("lock", 26));
  box.appendChild(el("span", undefined, `${need.name} Lv ${CHAMBER_UNLOCK_AT}`));
  return box;
}

interface BandHandlers { onBuy: (ch: ChamberDef) => void }

/**
 * ONE CHAMBER, WHOLE, ON ITS OWN LAYER.
 *
 * The art, the name, the squares, what the next level buys and the price are all here —
 * "block should also show immediately what the upgrade is and it should also have button
 * for upgrade immediately there". The squares are the species page's, which is the one
 * this was asked to look like.
 */
function chamberBand(h: Horizon, store: ProfileStore, on: BandHandlers): HTMLElement | null {
  const at = CHAMBERS.findIndex((c) => c.id === h.upgrade);
  const ch = CHAMBERS[at];
  // A horizon naming an upgrade that is not in the table draws nothing rather than
  // throwing: the two lists are edited by hand and a half-renamed one is a blank layer,
  // not a blank screen (`anthill.test.ts` holds that they match).
  if (!ch) return null;
  const profile = store.get();
  const lv = profile.hill[ch.id] ?? 0;
  const maxed = lv >= ch.max;
  const open = store.chamberUnlocked(ch.id);
  const cost = chamberCost(lv);

  const band = el("section", "hz hz-" + h.code.toLowerCase()
    + (open ? "" : " locked") + (maxed ? " maxed" : ""));
  band.dataset.chamber = ch.id;

  const above = at > 0 ? CHAMBERS[at - 1] : undefined;
  if (!open && above) {
    band.appendChild(lockOver(above));
    return band;
  }

  /*
   * THE PICTURE AND THE NAME ABOVE, THE CARD BELOW — the layout was handed over as a
   * drawing and this is it. The card is the app's standard block: the squares run its
   * full width and under them a dark strip holds the stat with the price beside it.
   *
   * What that buys is that everything a player compares between rooms — how far along,
   * what it does, what the next step costs — is inside one rectangle, in the same place
   * on every layer.
   *
   * NO UPGRADE BADGE ON A BAND ("no need for upgrade tag on the icons"): a green button
   * with a figure on it already says the level can be bought. The Anthill TAB still
   * wears one, which is the job that mark has — telling a player about a screen they are
   * not looking at.
   */
  band.appendChild(bandHead(chamberArt[ch.id], ch.icon, ch.name));
  const card = el("div", "hz-block");
  card.appendChild(pips(lv, ch.max));
  card.appendChild(bandFoot(
    gainStrip(ch.gain.icon, ch.gain.label, ch.gain.at(lv), ch.gain.step(lv, ch.max)),
    buyButton({
      icon: "mycel", cost, maxed,
      affordable: profile.mycel >= cost,
      onBuy: () => on.onBuy(ch),
    }),
  ));
  band.appendChild(card);
  return band;
}

/** The room's picture and its name, on one line above the card. */
function bandHead(art: string | undefined, mark: string, name: string): HTMLElement {
  const head = el("div", "hz-head");
  if (art) {
    const img = el("img", "hz-art");
    img.src = art;
    img.alt = "";
    img.decoding = "async";
    img.width = 48;
    img.height = 48;
    head.appendChild(img);
  } else {
    const drawn = el("span", "hz-art hz-art--drawn");
    drawn.appendChild(icon(mark, 26));
    head.appendChild(drawn);
  }
  head.appendChild(el("b", "hz-nm", name));
  return head;
}

/** The stat strip and the price, side by side under the squares. */
function bandFoot(gain: HTMLElement, buy: HTMLElement): HTMLElement {
  const foot = el("div", "hz-foot");
  foot.append(gain, buy);
  return foot;
}

interface GranaryHandlers { onBuy: () => void }

/**
 * THE GRANARY'S LAYER, which is the one with a chapter on it as well as a price.
 *
 * Mycelium alone could be saved on day one, and the passive rate must not run ahead of
 * the colony that is meant to be earning it — so a level the road has not reached says
 * WHEN rather than offering a price it will not take.
 */
function granaryBand(
  h: Horizon, g: GranaryState, purse: number, colony: number, on: GranaryHandlers,
): HTMLElement {
  const maxed = !g.next;
  const band = el("section", "hz hz-" + h.code.toLowerCase() + (maxed ? " maxed" : ""));
  band.dataset.chamber = GRANARY;

  /*
   * THE GRANARY'S FIGURE IS A PERCENTAGE, AND IT IS PER HOUR — "granary is not of a win
   * per store. Should be small flat percentage of what it generates per hour."
   *
   * A store is a thing that happens to a player who stays away; the RATE is the thing
   * the upgrade buys. So the strip reads the share of one win this room forages every
   * hour — a hundredth at level one, a twenty-fifth at level ten — and the lid stays
   * underneath, deciding how much is still waiting when they come back.
   *
   * And it is named for WHERE IT LANDS, not for what it is a fraction of: "granary is
   * not of a win, it's just per hour, it's collected here where it says foraging." The
   * home screen's pill reads "+0.3/h FORAGING", so this strip says Foraging too — one
   * word carried between two screens beats a sentence explaining a ratio.
   *
   * A percentage rather than a troop count because the rate is scaled by the colony
   * (granary.ts): "+15/h" was a flat figure that quietly re-scaled, which is a flat
   * figure as far as anybody reading it is concerned.
   */
  const now = granaryHourPct(g.level);
  const waiting = !!g.next && g.chapter < g.next.chapter;
  band.appendChild(bandHead(undefined, "granary", "Granary"));

  const card = el("div", "hz-block");
  card.appendChild(pips(g.level, GRANARY_MAX));
  card.appendChild(bandFoot(
    gainStrip("swords", "Foraging/h", `${now.toFixed(1)}%`,
      g.next ? `+${(granaryHourPct(g.next.level) - now).toFixed(1)}%` : null),
    // A level the road has not reached says WHEN, not "you cannot afford it": the price
    // is not standing in the way, and showing it as unaffordable would be a lie.
    waiting && g.next
      ? el("span", "glock", `Chapter ${g.next.chapter}`)
      : buyButton({
        icon: "mycel",
        cost: g.next?.cost ?? 0,
        maxed,
        affordable: !!g.next && purse >= g.next.cost,
        onBuy: on.onBuy,
      }),
  ));
  band.appendChild(card);
  return band;
}

/**
 * WHAT A LEVEL IS ACTUALLY WORTH, on a strip inside that card.
 *
 * Asked for directly: "under it should be dedicated full width area for what is actually
 * increased. We need a bold simple icon on the left and nmbered value next to it. In the
 * value it should show +1 for example, in our main font in green, showing how much is
 * the increase."
 *
 * It was a grey sentence inside the row, beside a name and a price, and it read as the
 * small print. A line of its own, under the squares and the same width as them, is what
 * a player actually compares between rooms.
 */
function gainStrip(
  mark: string, label: string, value: string, step: string | null,
): HTMLElement {
  const strip = el("div", "hz-gain");
  const tile = el("span", "hz-gain-ic");
  tile.appendChild(icon(mark, 24));
  strip.append(tile, el("b", "hz-gain-v", value));
  // THE GREEN FIGURE IS THE INCREASE, never the total: it is the only number on the
  // screen that answers "what does this button actually buy me". A capped room has no
  // next level, so there is nothing green to say.
  if (step) strip.appendChild(el("b", "hz-gain-up", step));
  // ...and the name of the stat comes LAST, after the figures it belongs to, which is
  // how the drawing has it: the number is what a player is reading for and the words
  // are what tell them which number it is.
  strip.appendChild(el("span", "hz-gain-k", label));
  return strip;
}

/**
 * Troops an hour, at a size that runs from a third of one to thousands.
 *
 * A fraction has to survive being written down or the first level reads as "+0/h" and
 * looks broken; past ten troops the decimal is noise and the figure needs compacting like
 * every other colony number does.
 */
export const perHour = (rate: number): string =>
  rate >= 10 ? compact(Math.round(rate)) : rate.toFixed(1);

