/**
 * THE NEST: one room under another, and everything about each of them on the screen.
 *
 * It was drawn as the layers of the soil, a colour each, until the colours were asked off it;
 * `HORIZONS` still orders them. The level squares, what the next level buys and the BUY BUTTON
 * are all there, so nothing a player acts on is behind a tap.
 *
 * AND THE ROOMS OPEN DOWNWARD. The first chamber is open from the start and each one
 * below it waits for the one above to reach level 3 (`store.chamberUnlocked`). A locked
 * one is a card with a lock on it: a room that listed a price it will not take is a control
 * pretending to be one.
 */
import { groupSections } from "./groups";
import { chamberCost } from "../engine";
import { granaryHourPct } from "../platform";
import { CHAMBERS, CHAMBER_UNLOCK_AT, GRANARY_MAX, HORIZONS, compact } from "../platform";
import type { ChamberDef, Cue, GranaryState, Horizon, ProfileStore } from "../platform";
import { buyButton, el, pips, redraw, screenEl, screenHeader } from "./chrome";
import { icon } from "./icons";
import { LEVEL_UP_MS, ROOM_OPENS_MS, levelUp, recently } from "./level-up";
import { say } from "./says";
import { buildTraitSlots } from "./traits";
import { chamberArt } from "./anthill-art";
/** The open-state key for the granary. It has no ChamberId — it is not a chamber. */
const GRANARY = "granary";
const GRANARY_SAYS = "Your colony grows by itself, even when you are not playing, and each level makes it grow faster. "
  + "Collect the new ants on the home screen. It stops when 5% of your colony is waiting there.";

export function buildAnthill(store: ProfileStore, play: (cue: Cue) => void = () => {}): HTMLElement {
  const root = screenEl("anthill");
  const levelled = recently(), opened = recently();

  const render = (): void => {
    const profile = store.get();
    redraw(root);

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
            levelled.now(GRANARY);
            play("levelUp");
            render();
          },
        })
        : chamberBand(horizon, store, {
          onBuy: (ch) => {
            const shut = CHAMBERS.filter((c) => !store.chamberUnlocked(c.id));
            if (!store.buyChamber(ch.id)) return;
            levelled.now(ch.id);
            play("levelUp");
            for (const c of shut) {
              if (!store.chamberUnlocked(c.id)) continue;
              opened.now(c.id);
              play("unlock");
            }
            render();
          },
        });
      if (band) column.appendChild(band);
    }

    root.appendChild(column);
    groupSections(root);
    for (const band of Array.from(column.querySelectorAll<HTMLElement>("[data-chamber]"))) {
      const id = band.dataset.chamber ?? "";
      levelUp(band.querySelector(".pips"), levelled.since(id, LEVEL_UP_MS));
      opens(band, opened.since(id, ROOM_OPENS_MS));
    }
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

/** The room this one's third level has just opened: its lock goes, and it grows into what it is. */
function opens(band: HTMLElement, since: number | null): void {
  const head = band.querySelector<HTMLElement>(".hz-head"), card = band.querySelector<HTMLElement>(".hz-block");
  const above = CHAMBERS[CHAMBERS.findIndex((c) => c.id === band.dataset.chamber) - 1];
  if (since === null || !head || !card || !above) return;
  band.style.setProperty("--since", `${Math.round(since)}ms`);
  band.style.setProperty("--head", `${head.offsetHeight}px`);
  band.style.setProperty("--card", `${card.offsetHeight}px`);
  const lock = el("div", "hz-unlock"), marks = el("span", "hz-locks");
  lock.setAttribute("aria-hidden", "true");
  marks.append(icon("lock", 26), icon("unlock", 26));
  lock.append(marks, el("span", undefined, `${above.name} Lv ${CHAMBER_UNLOCK_AT}`));
  card.appendChild(lock);
  band.classList.add("opens");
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
  band.appendChild(bandHead(chamberArt[ch.id], ch.icon, ch.name, ch.desc, lv, ch.max));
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

/** The room's picture, its name and the mark that says what it does, on one line above the card. */
function bandHead(art: string | undefined, mark: string, name: string, does: string, level: number, max: number): HTMLElement {
  const head = el("div", "hz-head");
  const picture = (size: number): HTMLElement => {
    if (!art) {
      const drawn = el("span", "hz-art hz-art--drawn");
      drawn.appendChild(icon(mark, size));
      return drawn;
    }
    const img = el("img", "hz-art");
    img.src = art;
    img.alt = "";
    img.decoding = "async";
    img.width = 48;
    img.height = 48;
    return img;
  };
  // The mark and the popup the ant picker has, asked for directly.
  const info = el("button", "setup-info hz-info", "!");
  info.type = "button";
  info.setAttribute("aria-label", `What the ${name} does`);
  info.onclick = () => {
    say(info, { title: name, body: does, over: `Level ${level} of ${max}`, colour: "var(--gold)", art: picture(56) },
      () => info.focus({ preventScroll: true }));
  };
  head.append(picture(26), el("b", "hz-nm", name), info);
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
   * hour — a hundredth at level one, a twenty-fifth at level ten — and the limit
   * is 5% of the colony whatever the level.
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
  band.appendChild(bandHead(undefined, "granary", "Granary", GRANARY_SAYS, g.level, GRANARY_MAX));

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

