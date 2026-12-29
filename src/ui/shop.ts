/**
 * THE SHOP: three tabs, and in each a row of tall cards that slides sideways.
 *
 * Resources are the daily gift, honey, and the three things the game is played with. Chests are a
 * surprise and cost honey. Offers are the bundles, the Colony Pass and the Demon Ant.
 *
 * A card is the box a mode is chosen from: round corners, a hard black edge under it and its name
 * across the top, on one plain colour a shelf. The picture is the product and the green button is
 * the price.
 *
 * Every sale goes through a `PurchaseGateway` (platform/purchases.ts). On the web that is the demo
 * one, which grants without charging, and the screen says so.
 */
import {
  CHESTS, DAILY_GIFT, SHOP_PRODUCTS, compact, onSale, savingOf,
} from "../platform";
import type { Chest, Grant, ProfileStore, Product, PurchaseGateway } from "../platform";
import { SPECIES } from "../engine";
import { el, hudMark, screenEl, screenHeader, toast } from "./chrome";
import { chestPicture } from "./chest-art";
import { showChestOpen } from "./chest-open";
import { buildOdds } from "./odds";
import { shelfArt } from "./shelf";
import { SPECIES_SCREEN_BACKGROUNDS, speciesCoverFor } from "./species-covers";
import { buildRail } from "./shop-rail";
import type { Rail } from "./shop-rail";
import { collecting } from "./collect";
import { traitEmblem } from "./trait-emblem";
import { showRewardReveal } from "./reward-reveal";
import "./shop.css";

export type ShopTab = "resources" | "chests" | "offers";
const TABS: readonly (readonly [ShopTab, string])[] = [
  ["resources", "Resources"], ["chests", "Chests"], ["offers", "Offers"],
];

/** What the Shop can be opened at, and the tab and the card that is. */
export type ShopPlace = "larva" | "offers";
const PLACES: Record<ShopPlace, { tab: ShopTab; card: string }> = {
  larva: { tab: "resources", card: "larva.3" }, offers: { tab: "offers", card: "species.demon" },
};
const doors = new WeakMap<Element, (place: ShopPlace) => void>();
/** Turn a Shop that is on the glass to something in it. */
export const shopTo = (root: Element, place: ShopPlace): void => doors.get(root)?.(place);

/** What a currency is called on its card. */
const CALLED: Record<string, string> = { mycel: "Mycelium", pheromone: "Crystals", brood: "Larva", honey: "Honey" };

function picture(product: { id: string; icon: string }): HTMLElement {
  const painted = shelfArt(product.id);
  if (!painted) {
    const mark = hudMark(product.icon, 160);
    mark.classList.add("sc-art");
    return mark as HTMLElement;
  }
  const img = el("img", "sc-art") as HTMLImageElement;
  img.src = painted;
  img.alt = "";
  img.draggable = false;
  return img;
}

/** "40–80", or the one number when there is only one. */
const span = ([least, most]: readonly [number, number]): string => least === most ? String(least) : `${least}–${most}`;

export function buildShop(store: ProfileStore, gateway: PurchaseGateway): HTMLElement {
  const root = screenEl("shop");
  let tab: ShopTab = "resources", rail: Rail | null = null;
  /** Guards against a second tap while a purchase is in flight. */
  let busy = false;

  const open = (next: ShopTab, card = ""): void => {
    tab = next;
    render();
    const at = Array.from(rail?.el.children ?? []).findIndex((c) => (c as HTMLElement).dataset.product === card);
    rail?.to(Math.max(0, at));
  };

  /*
   * BUILT ONCE, AND NEVER AGAIN. A tab goes down and another comes up as a switch in Settings does,
   * and that takes the same two buttons being there before and after.
   */
  screenHeader(root, { title: "Shop" });
  const body = el("div", "screenbody shopbody shopwrap"), tabs = el("div", "shoptabs"), coins = el("div", "honeychip");
  body.id = "shopBody";
  tabs.setAttribute("role", "tablist");
  for (const [id, name] of TABS) {
    const b = el("button", "action-button secondary shoptab");
    b.type = "button";
    b.dataset.tab = id;
    b.setAttribute("role", "tab");
    b.append(id === "chests" ? chestPicture("worker", "hudmark") : hudMark(id === "offers" ? "star" : "pheromone", 26),
      el("span", undefined, name));
    b.onclick = () => { if (id !== tab) open(id); };
    tabs.appendChild(b);
  }
  body.appendChild(tabs);
  if (!gateway.live) body.appendChild(el("p", "shopnote-test", "Test shop. Nothing is charged."));
  root.querySelector(".screentop")?.appendChild(coins);
  root.appendChild(body);

  const render = (): void => {
    for (const b of Array.from(tabs.querySelectorAll<HTMLElement>(".shoptab"))) {
      const on = b.dataset.tab === tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      if (!on) continue;
      // The one that is on is never half off the glass.
      const gap = (tabs.firstElementChild as HTMLElement).offsetLeft;
      tabs.scrollLeft = Math.min(b.offsetLeft - gap, Math.max(tabs.scrollLeft, b.offsetLeft + b.offsetWidth + gap - tabs.clientWidth));
    }
    // Whatever was bought, the row stays where it was.
    const left = rail?.el.scrollLeft ?? 0, was = rail?.el;
    rail = buildRail(shelf(tab));
    if (was) was.replaceWith(rail.el); else tabs.after(rail.el);
    rail.el.scrollLeft = left;
    // How much there is to spend, where something is sold for it. Everything else here is money.
    const { honey } = store.get();
    coins.hidden = tab !== "chests";
    coins.replaceChildren(hudMark("honey", 22), el("b", undefined, honey >= 10_000 ? compact(honey) : String(honey)));
    coins.setAttribute("aria-label", `${honey} honey`);
  };

  const of = (...kinds: string[]): Product[] => SHOP_PRODUCTS.filter((p) => kinds.includes(p.kind === "currency" ? p.icon : p.kind));
  const shelf = (id: ShopTab): HTMLElement[] => {
    if (id === "chests") return CHESTS.map(chestCard);
    if (id === "offers") {
      // What can still be bought, and then the pass and the ant that are theirs already.
      const has = store.get(), all = of("bundle", "pass", "species");
      return [...all.filter((p) => onSale(p, has)), ...all.filter((p) => p.kind !== "bundle" && !onSale(p, has))].map(card);
    }
    // The gift, because it is free, and then a shelf at a time.
    return [giftCard(), ...["honey", "pheromone", "mycel", "brood"].flatMap((mark) => of(mark)).map(card)];
  };

  /** The box, its name across the top, and nothing in it yet. */
  const blank = (name: string, look: string): HTMLElement => {
    const box = el("article", `scard is-${look}`);
    box.appendChild(el("h2", "sc-name", name));
    return box;
  };
  const amounts = (list: readonly (readonly [mark: string, says: string, name: string])[]): HTMLElement => {
    const box = el("div", "sc-holds");
    for (const [mark, says, name] of list) {
      const one = el("span", "sc-hold");
      const sold = { ant: "species.demon", pass: "pass.trophy" }[mark];
      one.append(mark === "trait" ? traitEmblem("attack", "rare") : sold ? picture({ id: sold, icon: "star" }) : hudMark(mark, 22),
        ...(says ? [el("b", undefined, says)] : []));
      one.setAttribute("aria-label", `${says} ${name}`.trim());
      box.appendChild(one);
    }
    return box;
  };

  /** What is in a pack, in the order the shop's own list has it: what it is for comes first. */
  const inPack = (grant: Grant): (readonly [string, string, string])[] => (Object.keys(grant) as (keyof Grant)[]).map((key) =>
    key === "species" ? ["ant", grant.species ? SPECIES[grant.species].name : "", ""]
      : key === "pass" ? ["pass", "Pass", ""]
        : [key === "larva" ? "brood" : key, String(grant[key] ?? 0), (CALLED[key === "larva" ? "brood" : key] ?? "").toLowerCase()]);

  const card = (product: Product): HTMLElement => {
    const owned = !onSale(product, store.get()), { grant } = product, ant = grant.species;
    const box = blank(product.title ?? CALLED[product.icon] ?? "",
      product.kind === "currency" ? product.icon : product.id.replace(".", "-"));
    box.dataset.product = product.id;
    const saving = product.kind === "bundle" ? savingOf(product) : 0;
    const ribbon = saving ? `SAVE ${saving}%` : product.ribbon;
    if (ribbon) box.appendChild(el("span", "sc-ribbon", ribbon));
    // An ant is shown whole, on the ground it stands on in the Antarium, and that goes on down the card.
    const scene = ant ? speciesCoverFor(ant) : null;
    if (ant && scene) {
      const whole = el("img", "sc-scene") as HTMLImageElement;
      whole.src = scene;
      whole.alt = "";
      whole.draggable = false;
      box.style.setProperty("--card-colour", SPECIES_SCREEN_BACKGROUNDS[ant]);
      box.appendChild(whole);
    } else box.appendChild(picture(product));
    if (product.kind === "currency") {
      const n = (grant.mycel ?? 0) + (grant.pheromone ?? 0) + (grant.larva ?? 0) + (grant.honey ?? 0);
      const amount = el("div", "sc-amount");
      amount.append(hudMark(product.icon, 28), el("b", undefined, String(n)));
      box.appendChild(amount);
    } else if (product.kind === "bundle") box.appendChild(amounts(inPack(grant)));
    // What the pass pays along the road, in kind and not in figures: none of it is handed over here.
    else if (product.kind === "pass") box.appendChild(amounts([["mycel", "", "Mycelium"], ["pheromone", "", "Crystals"], ["trait", "", "Traits"]]));
    // What a larva can turn into is said where larva is sold, before it is paid for.
    if (grant.larva) {
      const odds = el("button", "sc-odds", "See chances");
      odds.type = "button";
      odds.onclick = () => ask("Larva", [buildOdds("What a larva can hatch")]);
      box.appendChild(odds);
    }
    const buy = el("button", "buybar" + (owned ? " off" : ""), owned ? "Owned" : product.price);
    buy.disabled = owned;
    if (!owned) buy.onclick = () => purchase(product);
    box.appendChild(buy);
    return box;
  };

  const giftCard = (): HTMLElement => {
    const ready = store.dailyGiftReady(), box = blank("Daily gift", "gift");
    const holds = amounts([
      ["pheromone", String(DAILY_GIFT.pheromone), "crystals"], ["mycel", String(DAILY_GIFT.mycel), "mycelium"],
    ]);
    const take = el("button", "buybar " + (ready ? "free" : "off"), ready ? "FREE" : hoursLeft());
    take.title = "Daily gift";
    take.setAttribute("aria-label", "Daily gift");
    take.disabled = !ready;
    take.onclick = () => {
      const land = collecting(root, store), from = holds.getBoundingClientRect();
      if (!store.claimDailyGift()) return;
      render();
      land(() => from);
    };
    box.append(picture({ id: "daily.gift", icon: "gift" }), holds, take);
    return box;
  };

  /* ------------------------------------------------------------------- CHESTS */

  /** A price in honey, on whatever button has it. */
  const inHoney = (button: HTMLElement, price: number, before = ""): void => {
    if (before) button.append(el("span", undefined, before));
    button.append(hudMark("honey", 24), el("span", undefined, String(price)));
  };

  const chestCard = (chest: Chest): HTMLElement => {
    const box = blank(chest.name, chest.id), buy = el("button", "buybar");
    box.dataset.chest = chest.id;
    inHoney(buy, chest.price);
    buy.setAttribute("aria-label", `${chest.name}, ${chest.price} honey`);
    buy.onclick = () => askChest(chest);
    box.append(chestPicture(chest.id, "sc-art"), amounts(inside(chest)), buy);
    return box;
  };
  const inside = (chest: Chest): readonly (readonly [string, string, string])[] => [
    ["trait", String(chest.traits), chest.traits === 1 ? "trait" : "traits"], ["brood", span(chest.larva), "larva"],
    ["mycel", span(chest.mycel), "mycelium"], ["pheromone", span(chest.pheromone), "crystals"],
  ];

  /** What can be in it and how likely, and only then the button that pays. */
  const askChest = (chest: Chest): void => {
    const stop = store.chestStop(chest.id), go = el("button", "cta buyask-yes");
    const odds = buildOdds(chest.traits === 1 ? "Chances for the trait" : "Chances for each trait", chest.odds);
    if (stop === "honey") go.textContent = "Get honey";
    else if (stop) { go.textContent = stop === "bag" ? "Trait bag is full" : "Closed"; go.disabled = true; }
    else inHoney(go, chest.price, "Open");
    const close = ask(chest.name, [chestPicture(chest.id, "ck-art"), amounts(inside(chest)), odds], go);
    go.onclick = () => {
      // A second tap on a button that is already gone must not pay for a second chest.
      go.onclick = null;
      close();
      if (stop === "honey") {
        // The smallest pack that covers what is missing.
        const short = chest.price - store.get().honey;
        open("resources", of("honey").find((p) => (p.grant.honey ?? 0) >= short)?.id);
        return;
      }
      const land = collecting(root, store), prize = store.openChest(chest.id);
      if (!prize) return;
      render();
      showChestOpen(root, chest, prize, () => land(() => null));
    };
  };

  /** A sheet over the Shop. Back, the cross and the dark round it all put it away. */
  const ask = (title: string, inner: readonly HTMLElement[], go?: HTMLElement): (() => void) => {
    const host = root.closest<HTMLElement>("#app") ?? root, wrap = el("div", "buyask shopask"), box = el("div", "buyask-card");
    const from = document.activeElement, no = el("button", go ? "btn buyask-no" : "cta buyask-no", go ? "Cancel" : "OK");
    const row = el("div", "buyask-row");
    row.append(no, ...(go ? [go] : []));
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", title);
    box.append(el("h2", "buyask-h", title), ...inner, row);
    wrap.appendChild(box);
    const close = (): void => {
      wrap.remove();
      if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
    wrap.onclick = (e) => { if (e.target === wrap) close(); };
    wrap.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    no.onclick = close;
    host.appendChild(wrap);
    queueMicrotask(() => { if (wrap.isConnected) (go ?? no).focus({ preventScroll: true }); });
    return close;
  };

  /* ------------------------------------------------------------------- MONEY */

  const purchase = (product: Product): void => {
    if (busy) return;
    busy = true;
    void gateway.buy(product.id)
      .then((result) => {
        if (!result.ok) {
          toast(root, result.note ?? "That purchase did not go through.", "bad");
          return;
        }
        const land = collecting(root, store);
        if (result.grant) store.applyGrant(result.grant, product.once ? product.id : undefined);
        render();
        // What was bought to spend is seen to arrive; only what was unlocked is announced.
        land(() => null);
        if (result.grant?.species) showRewardReveal(root, [{ kind: "species", species: result.grant.species }]);
        else if (result.grant?.pass) toast(root, "Colony Pass unlocked", "hive");
        if (result.note) toast(root, result.note, "warn");
      })
      .catch(() => toast(root, "The store could not be reached.", "bad"))
      .finally(() => { busy = false; });
  };

  const hoursLeft = (): string => {
    const ms = 864e5 - (Date.now() - store.get().freeAt);
    const h = Math.max(0, Math.floor(ms / 36e5));
    const m = Math.max(0, Math.floor((ms % 36e5) / 6e4));
    return `${h}h ${m}m`;
  };

  doors.set(root, (place) => open(PLACES[place].tab, PLACES[place].card));
  render();
  return root;
}
