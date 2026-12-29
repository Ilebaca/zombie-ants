/**
 * THE SHOP: four tabs, and in each a row of tall cards that slides sideways.
 *
 * Resources are the daily gift and the three things the game is played with. Chests are a surprise
 * and cost honey. Honey is bought, and Offers are the bundles, the Colony Pass and the Demon Ant.
 *
 * A card is the box a mode is chosen from: round corners, a hard black edge under it and its name
 * across the top, on one plain colour a shelf. The picture is the product and the green button is
 * the price.
 *
 * Every sale goes through a `PurchaseGateway` (platform/purchases.ts). On the web that is the demo
 * one, which grants without charging, and the screen says so.
 */
import {
  CHESTS, DAILY_GIFT, SHOP_PRODUCTS, TRAIT_TIERS, TRAIT_TIER, compact, tierOf,
} from "../platform";
import type { Chest, ProfileStore, Product, PurchaseGateway } from "../platform";
import { el, hudMark, redraw, screenEl, screenHeader, toast } from "./chrome";
import { chestPicture } from "./chest-art";
import { showChestOpen } from "./chest-open";
import { icon } from "./icons";
import { buildOdds, trimPct } from "./odds";
import { shelfArt } from "./shelf";
import { buildRail } from "./shop-rail";
import type { Rail } from "./shop-rail";
import { collecting } from "./collect";
import { traitEmblem } from "./trait-emblem";
import { showRewardReveal } from "./reward-reveal";
import "./shop.css";

export type ShopTab = "resources" | "chests" | "honey" | "offers";
const TABS: readonly (readonly [ShopTab, string])[] = [
  ["resources", "Resources"], ["chests", "Chests"], ["honey", "Honey"], ["offers", "Offers"],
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
    render(Math.max(0, shelf(next).findIndex((c) => c.dataset.product === card || c.dataset.chest === card)));
  };

  const render = (at = rail?.at() ?? 0): void => {
    redraw(root);
    screenHeader(root, { title: "Shop" });
    const body = el("div", "screenbody shopbody shopwrap");
    body.id = "shopBody";

    const tabs = el("div", "shoptabs");
    tabs.setAttribute("role", "tablist");
    for (const [id, name] of TABS) {
      const b = el("button", "shoptab" + (id === tab ? " on" : ""), name);
      b.dataset.tab = id;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(id === tab));
      b.onclick = () => { if (id !== tab) open(id); };
      tabs.appendChild(b);
    }
    rail = buildRail(shelf(tab), at);
    body.append(tabs, rail.el);
    // How much there is to spend, where something is sold for it. Everything else here is money.
    if (tab === "chests" || tab === "honey") root.querySelector(".screentop")?.appendChild(purse());
    if (tab === "offers") body.appendChild(restoreRow());
    if (!gateway.live) {
      body.appendChild(el("p", "shopnote-test", "Test shop. Nothing is charged."));
    }
    root.appendChild(body);
  };

  const purse = (): HTMLElement => {
    const { honey } = store.get(), chip = el("div", "honeychip");
    chip.append(hudMark("honey", 22), el("b", undefined, honey >= 10_000 ? compact(honey) : String(honey)));
    chip.setAttribute("aria-label", `${honey} honey`);
    return chip;
  };

  const of = (...kinds: string[]): Product[] => SHOP_PRODUCTS.filter((p) => kinds.includes(p.kind === "currency" ? p.icon : p.kind));
  const shelf = (id: ShopTab): HTMLElement[] => {
    if (id === "chests") return CHESTS.map(chestCard);
    if (id === "honey") return of("honey").map(card);
    if (id === "offers") return of("pass", "species", "bundle").map(card);
    // The gift, because it is free, and then a shelf at a time.
    return [giftCard(), ...["pheromone", "mycel", "brood"].flatMap((mark) => of(mark)).map(card)];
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
      one.append(mark === "trait" ? traitEmblem("attack", "rare") : hudMark(mark, 22), el("b", undefined, says));
      one.setAttribute("aria-label", `${says} ${name}`);
      box.appendChild(one);
    }
    return box;
  };

  const card = (product: Product): HTMLElement => {
    const owned = isOwned(product), { grant } = product, sold = product.kind === "species" ? grant.species : undefined;
    const box = blank(product.title ?? CALLED[product.icon] ?? "", product.kind === "currency" ? product.icon : product.kind);
    box.dataset.product = product.id;
    if (product.ribbon) box.appendChild(el("span", "sc-ribbon", product.ribbon));
    if (sold) box.style.setProperty("--card-colour", tierOf(sold).fill);
    box.appendChild(picture(product));
    if (product.kind === "currency") {
      const n = (grant.mycel ?? 0) + (grant.pheromone ?? 0) + (grant.larva ?? 0) + (grant.honey ?? 0);
      box.appendChild(el("b", "sc-amount", String(n)));
    } else if (product.kind === "bundle") {
      box.appendChild(amounts([
        ["mycel", String(grant.mycel ?? 0), "mycelium"], ["pheromone", String(grant.pheromone ?? 0), "crystals"],
      ]));
      if (grant.pass) box.appendChild(el("p", "sc-sub", "And the Colony Pass"));
    } else if (product.sub) box.appendChild(el("p", "sc-sub", product.sub));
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
    const stop = store.chestStop(chest.id), odds = el("div", "ck-odds"), go = el("button", "cta buyask-yes");
    odds.appendChild(el("p", "ck-h", chest.traits === 1 ? "Chances for the trait" : "Chances for each trait"));
    for (const id of TRAIT_TIERS.filter((t) => chest.odds[t] > 0)) {
      const row = el("div", "ck-row");
      row.style.setProperty("--tier", TRAIT_TIER[id].colour);
      row.append(el("i"), el("span", undefined, TRAIT_TIER[id].name), el("b", undefined, `${trimPct(chest.odds[id])}%`));
      odds.appendChild(row);
    }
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
        open("honey", of("honey").find((p) => (p.grant.honey ?? 0) >= short)?.id);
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

  /** A pass or a colony you already hold is not for sale twice. */
  const isOwned = (product: Product): boolean => {
    const profile = store.get();
    if (product.grant.pass && product.kind === "pass") return profile.pass;
    if (product.grant.species) return profile.unlocked.includes(product.grant.species);
    return false;
  };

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
        if (result.grant) store.applyGrant(result.grant);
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

  /**
   * PUT BACK WHAT WAS ALREADY BOUGHT — and Apple requires the button in so many words:
   * "you should make sure you have a restore mechanism for any restorable in-app purchases".
   *
   * It sits under Unlocks because those are the two things it can restore. It says so, too:
   * currency is consumable and is spent, no store hands it back, and a button that implied
   * otherwise would be the shop promising something it cannot do.
   *
   * It matters here more than in most games. A colony lives in `localStorage` on one device
   * (platform/backup.ts), so a player who reinstalls has genuinely paid for something the
   * game can no longer see — and without this their only route out is a support email.
   */
  const restoreRow = (): HTMLElement => {
    const box = el("div", "restorerow");
    const go = el("button", "restorebtn") as HTMLButtonElement;
    go.type = "button";
    go.id = "shopRestore";
    go.append(icon("granary", 15), el("span", undefined, "Restore purchases"));
    go.onclick = () => restore(go);
    box.append(go, el("div", "restorenote",
      "Brings back the Colony Pass and any colony you have bought. Mycelium, pheromone crystals and "
      + "larva are spent as you use them and cannot be restored."));
    return box;
  };

  const restore = (btn: HTMLButtonElement): void => {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    void gateway.restore()
      .then((result) => {
        // A restore that found nothing is not a failure — it is the commonest answer, and
        // the note the gateway wrote is the honest thing to show.
        if (!result.ok || !result.grant) {
          toast(root, result.note ?? "Nothing to restore.", "warn");
          return;
        }
        store.applyGrant(result.grant);
        render();
        toast(root, "Your purchases are back.", "hive");
      })
      .catch(() => toast(root, "The store could not be reached.", "bad"))
      .finally(() => { busy = false; btn.disabled = false; });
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
