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
import { CHAMBERS, CHAMBER_UNLOCK_AT, GRANARY_MAX, HORIZONS, compact } from "../platform";
import type { ChamberDef, ChamberId, GranaryState, Horizon, ProfileStore } from "../platform";
import { buyButton, el, pips, redraw, screenEl, screenHeader, toast } from "./chrome";
import { icon } from "./icons";
import { buildTraitSlots } from "./traits";
import { chamberArt } from "./anthill-art";
import { mountAnthillPopup } from "./anthill-popover";

/** The open-state key for the granary. It has no ChamberId — it is not a chamber. */
const GRANARY = "granary";

const GRANARY_DESC =
  "Harvester workers carry seed back around the clock and store it underground. "
  + "The brood eats whether or not the colony is at war, so the colony grows between matches.";

export function buildAnthill(store: ProfileStore): HTMLElement {
  const root = screenEl("anthill");
  let selected: string | null = null;
  let unmountPopup = (): void => {};

  const markSelection = (): void => {
    for (const band of Array.from(root.querySelectorAll<HTMLElement>(".hz"))) {
      const active = band.dataset.chamber === selected;
      band.classList.toggle("open", active);
      const button = band.querySelector<HTMLButtonElement>(".hz-why");
      button?.setAttribute("aria-expanded", String(active));
      if (active) button?.setAttribute("aria-controls", "hillChamberPopup");
      else button?.removeAttribute("aria-controls");
    }
  };

  const close = (): void => {
    const target = selected;
    selected = null;
    unmountPopup();
    unmountPopup = () => {};
    markSelection();
    root.querySelector<HTMLButtonElement>(`[data-chamber="${target}"] .hz-why`)
      ?.focus({ preventScroll: true });
  };

  /**
   * WHAT THE POPUP IS NOW: the description, and nothing else.
   *
   * Asked for directly — "pop up should be just description what is opened by clicking on
   * a classical exclamation mark icon that we need to add". Everything that used to live
   * in here is on the band, where it can be read and acted on without opening anything.
   */
  const openDetails = (id: string, focusClose = true): void => {
    unmountPopup();
    selected = id;
    markSelection();
    const anchor = root.querySelector<HTMLButtonElement>(`[data-chamber="${id}"] .hz-why`);
    if (!anchor) { close(); return; }
    const chamber = CHAMBERS.find((ch) => ch.id === id);
    const name = id === GRANARY ? "Granary" : chamber?.name;
    if (!name) { close(); return; }

    const panel = el("section", "hill-popup");
    panel.id = "hillChamberPopup";
    panel.dataset.chamber = id;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "hillPopupName");
    const header = el("div", "hill-popup-head");
    const title = el("h2", "hill-popup-name", name);
    title.id = "hillPopupName";
    const dismiss = el("button", "action-button secondary hill-popup-close");
    dismiss.type = "button";
    dismiss.setAttribute("aria-label", "Close chamber details");
    dismiss.appendChild(icon("cross", 16));
    dismiss.onclick = close;
    header.append(title, dismiss);
    const content = el("div", "hill-popup-content");
    content.appendChild(el("p", "chdesc",
      id === GRANARY || !chamber ? GRANARY_DESC : chamber.desc));
    panel.append(header, content);
    panel.addEventListener("dismiss-anthill-popup", close);
    unmountPopup = mountAnthillPopup(root, anchor, panel, close);
    if (focusClose) dismiss.focus({ preventScroll: true });
  };

  const toggle = (id: string): void => {
    if (selected === id) close();
    else openDetails(id);
  };

  const render = (): void => {
    unmountPopup();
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
        ? granaryBand(horizon, store.granary(), profile.mycel, {
          onWhy: () => toggle(GRANARY),
          onBuy: () => {
            if (!store.buyGranary()) return;
            render();
            toast(root, `Granary → Lv ${store.get().granary}`, "hive");
          },
        })
        : chamberBand(horizon, store, {
          onWhy: (id) => toggle(id),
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
    markSelection();
    if (selected) openDetails(selected, false);
  };

  render();
  return root;
}

/* ------------------------------------------------------------------- A BAND */

/** The `!` that opens the description, and nothing else. */
function whyButton(label: string, onClick: () => void): HTMLButtonElement {
  const why = el("button", "hz-why", "!") as HTMLButtonElement;
  why.type = "button";
  why.title = `About the ${label}`;
  why.setAttribute("aria-label", `About the ${label}`);
  why.setAttribute("aria-haspopup", "dialog");
  why.setAttribute("aria-expanded", "false");
  why.onclick = onClick;
  return why;
}

/** What a layer shows instead of an upgrade: the lock, and what opens it. */
function lockOver(need: ChamberDef): HTMLElement {
  const box = el("div", "hz-lock");
  box.appendChild(icon("lock", 26));
  box.appendChild(el("span", undefined, `${need.name} Lv ${CHAMBER_UNLOCK_AT}`));
  return box;
}

interface BandHandlers {
  onWhy: (id: ChamberId) => void;
  onBuy: (ch: ChamberDef) => void;
}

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

  const row = el("div", "hz-row");
  /*
   * NO UPGRADE BADGE ON A BAND — "no need for upgrade tag on the icons". It was on the
   * band's corner, then on the room's own picture, and it was redundant in both places
   * the moment the price moved onto the band: a green button with a figure on it already
   * says "you can buy this", and a blue arrow beside it says the same thing quieter. The
   * Anthill TAB still wears one, which is the job that mark has — telling a player about
   * a screen they are not looking at.
   */
  const pocket = el("span", "hz-pocket");
  const art = chamberArt[ch.id];
  if (art) {
    const img = el("img", "hz-art");
    img.src = art;
    img.alt = "";
    img.decoding = "async";
    img.width = 64;
    img.height = 64;
    pocket.appendChild(img);
  } else {
    const mark = el("span", "hz-art hz-art--drawn");
    mark.appendChild(icon(ch.icon, 30));
    pocket.appendChild(mark);
  }
  row.appendChild(pocket);

  const text = el("div", "hz-text");
  const top = el("div", "hz-top");
  top.append(el("b", "hz-nm", ch.name), whyButton(ch.name, () => on.onWhy(ch.id)));
  text.appendChild(top);
  text.appendChild(pips(lv, ch.max));
  // WHAT IT DOES NOW, or what the first level would buy. A layer nobody has dug has
  // nothing to report, so it reports what digging it is for instead.
  text.appendChild(el("div", "hz-eff", lv ? ch.effect(lv) : ch.effect(1)));
  row.appendChild(text);

  row.appendChild(buyButton({
    icon: "mycel", cost, maxed,
    affordable: profile.mycel >= cost,
    onBuy: () => on.onBuy(ch),
  }));
  band.appendChild(row);
  return band;
}

interface GranaryHandlers { onWhy: () => void; onBuy: () => void }

/**
 * THE GRANARY'S LAYER, which is the one with a chapter on it as well as a price.
 *
 * Mycelium alone could be saved on day one, and the passive rate must not run ahead of
 * the colony that is meant to be earning it — so a level the road has not reached says
 * WHEN rather than offering a price it will not take.
 */
function granaryBand(
  h: Horizon, g: GranaryState, purse: number, on: GranaryHandlers,
): HTMLElement {
  const maxed = !g.next;
  const band = el("section", "hz hz-" + h.code.toLowerCase() + (maxed ? " maxed" : ""));
  band.dataset.chamber = GRANARY;

  const row = el("div", "hz-row");
  const pocket = el("span", "hz-pocket");
  const mark = el("span", "hz-art hz-art--drawn");
  mark.appendChild(icon("granary", 30));
  pocket.appendChild(mark);
  row.appendChild(pocket);

  const text = el("div", "hz-text");
  const top = el("div", "hz-top");
  top.append(el("b", "hz-nm", "Granary"), whyButton("Granary", on.onWhy));
  text.appendChild(top);
  text.appendChild(pips(g.level, GRANARY_MAX));
  text.appendChild(el("div", "hz-eff", rateLine(g.rate, g.def.lid)));
  row.appendChild(text);

  const waiting = !!g.next && g.chapter < g.next.chapter;
  row.appendChild(waiting && g.next
    ? el("span", "glock", `Chapter ${g.next.chapter}`)
    : buyButton({
      icon: "mycel",
      cost: g.next?.cost ?? 0,
      maxed,
      affordable: !!g.next && purse >= g.next.cost,
      onBuy: on.onBuy,
    }));
  band.appendChild(row);
  return band;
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

/**
 * What a level is worth, in the two numbers it actually moves.
 *
 * It used to read "+0.5 troops/hour · 12 a day", and the day figure was the rate times
 * twenty-four — which is only true for somebody who empties the store every time it
 * fills. What a player really carries in is one FULL STORE, so that is the second number,
 * with the hours it takes to fill beside it.
 */
const rateLine = (rate: number, lid: number): string =>
  `+${perHour(rate)}/h · ${compact(Math.floor(rate * lid))} a store (${lid}h)`;
