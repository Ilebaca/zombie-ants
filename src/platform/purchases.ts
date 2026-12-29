/**
 * The purchase layer.
 *
 * Everything the shop can sell is described here as data, and every sale goes through a
 * `PurchaseGateway`. There are two implementations in play:
 *
 *   DemoGateway  — grants immediately, takes no money. What the web build runs, and what
 *                  makes the whole flow testable today.
 *   (later)      — RevenueCat, inside the Capacitor build. It implements this same
 *                  interface, so the shop screen and the grant code never change.
 *
 * The split matters: the shop UI must never know whether money changed hands. It asks the
 * gateway to buy a product id and applies whatever the result says was granted.
 *
 * LARVA IS SOLD NOW. It was left out for as long as the lucky hatch did not exist, because
 * nothing here may sell a currency the game cannot spend. The hatch is built, larva is what
 * feeds it, and it is the only thing larva buys.
 */
import type { SpeciesId } from "../engine";

/** What a product hands over when it completes. */
export interface Grant {
  mycel?: number;
  pheromone?: number;
  /** Hatches, one each. */
  larva?: number;
  /** What chests are bought with (chests.ts). */
  honey?: number;
  /** Unlocks the Colony Road's pass track. */
  pass?: boolean;
  species?: SpeciesId;
}

export type ProductKind = "currency" | "bundle" | "pass" | "species";

export interface Product {
  id: string;
  kind: ProductKind;
  /**
   * Shown on the tile. Real prices come from the store at runtime once IAP is live.
   *
   * THE ID NAMES THE GRANT, and it has to stay that way: these ids are the SKUs that get
   * created in the Play Console, so `mycel.150` granting two hundred and twenty is a trap
   * waiting for whoever wires the real store up. The amounts here are priced against what
   * a player earns free — around seventy mycelium and fifty pheromone a day — so a euro
   * buys a few days and the largest bundle buys a couple of months, and no single purchase
   * is more than a fifth of everything in the game.
   */
  price: string;
  /** Icon and headline for the tile. */
  icon: string;
  title?: string;
  /** Sold to a player once, and gone from the shop after that. */
  once?: boolean;
  /** Ribbon across the corner, e.g. "MOST POPULAR". */
  ribbon?: string;
  ribbonClass?: string;
  grant: Grant;
}

/**
 * The catalogue.
 *
 * It sells only what a player can actually spend: mycelium, pheromone, larva, the Colony
 * Pass and the one premium colony. Cosmetic rolls are still left out rather than sold
 * against a feature that does not exist.
 */
export const SHOP_PRODUCTS: readonly Product[] = [
  // ---- packs -----------------------------------------------------------------------
  // EACH IS FOR ONE MOMENT AND IS A REAL DEAL: somebody new, somebody who hatches, somebody who wants
  // the Demon Ant and the means to raise it, and somebody who wants everything. What was here before
  // came to what its parts cost on their own shelves, which is not an offer. How much less each one
  // is than its parts is worked out (`savingOf`) and never typed.
  {
    id: "bundle.starter", kind: "bundle", price: "€1.99", icon: "gift", title: "Starter Pack", once: true,
    grant: { honey: 10, larva: 5, mycel: 300, pheromone: 200 },
  },
  {
    id: "bundle.hatch", kind: "bundle", price: "€4.99", icon: "brood", title: "Hatch Pack",
    grant: { larva: 20, honey: 25, mycel: 500 },
  },
  {
    id: "bundle.demon", kind: "bundle", price: "€4.99", icon: "flag", title: "Demon Pack",
    grant: { species: "demon", honey: 25, pheromone: 500 },
  },
  {
    id: "bundle.queen", kind: "bundle", price: "€9.99", icon: "crown", title: "Queen's Pack",
    grant: { pass: true, honey: 55, mycel: 1500, pheromone: 600 },
  },

  // ---- honey -----------------------------------------------------------------------
  // One pack for each chest, exactly: whoever wants a Royal Chest is not left with three honey
  // that buys nothing, which is the oldest trick there is with a currency like this.
  { id: "honey.10", kind: "currency", price: "€0.99", icon: "honey", grant: { honey: 10 } },
  { id: "honey.25", kind: "currency", price: "€2.29", icon: "honey", grant: { honey: 25 } },
  { id: "honey.55", kind: "currency", price: "€4.99", icon: "honey", grant: { honey: 55 } },
  { id: "honey.120", kind: "currency", price: "€9.99", icon: "honey", grant: { honey: 120 } },
  {
    id: "honey.250", kind: "currency", price: "€19.99", icon: "honey",
    ribbon: "BEST VALUE", ribbonClass: "best", grant: { honey: 250 },
  },

  // ---- mycelium --------------------------------------------------------------------
  { id: "mycel.220", kind: "currency", price: "€0.99", icon: "mycel", grant: { mycel: 220 } },
  { id: "mycel.650", kind: "currency", price: "€2.49", icon: "mycel", grant: { mycel: 650 } },
  {
    id: "mycel.1500", kind: "currency", price: "€4.99", icon: "mycel",
    // NOT "MOST POPULAR", WHICH THIS GAME CANNOT KNOW. Purchases are not counted anywhere,
    // so it would be a claim nobody has measured. What is left
    // is arithmetic anybody can check: 301 mycelium per euro against 261 and 222.
    ribbon: "BEST VALUE", ribbonClass: "best", grant: { mycel: 1500 },
  },

  // ---- pheromone -------------------------------------------------------------------
  { id: "pher.130", kind: "currency", price: "€0.99", icon: "pheromone", grant: { pheromone: 130 } },
  { id: "pher.420", kind: "currency", price: "€2.99", icon: "pheromone", grant: { pheromone: 420 } },
  // `pher.900`, not `pher.1300`: the id said 1300 and the grant was 900. The ids are the
  // Play Console SKUs and are named for what they hand over precisely so nobody wiring up
  // the real store has to check — which is worth nothing if one of them lies.
  { id: "pher.900", kind: "currency", price: "€4.99", icon: "pheromone", grant: { pheromone: 900 } },

  // ---- larva -----------------------------------------------------------------------
  // Priced so a hatch is a real decision rather than a habit: a single is about the cost
  // of a day's free mycelium, and the pack is where the value is — which is how a bundle
  // is meant to read. Nothing else in the game grants larva, so this is the whole faucet
  // and its price is the whole of the hatch's pacing.
  { id: "larva.3", kind: "currency", price: "€0.99", icon: "brood", grant: { larva: 3 } },
  // No ribbon on this row on purpose: "MOST POPULAR" is already on the mycelium tile and
  // "BEST VALUE" on a bundle, and the same claim made twice in one shop is a claim.
  { id: "larva.10", kind: "currency", price: "€2.99", icon: "brood", grant: { larva: 10 } },
  { id: "larva.25", kind: "currency", price: "€5.99", icon: "brood", grant: { larva: 25 } },

  // ---- the things that are not currency ---------------------------------------------
  {
    id: "pass.trophy", kind: "pass", price: "€3.99", icon: "star",
    title: "Colony Pass",
    grant: { pass: true },
  },
  {
    id: "species.demon", kind: "species", price: "€2.99", icon: "flag",
    title: "Demon Ant",
    grant: { species: "demon" },
  },
];

export const productById = (id: string): Product | undefined =>
  SHOP_PRODUCTS.find((p) => p.id === id);

/** What the shop sells a colony as, or nothing for one mycelium buys. */
export const productForSpecies = (id: string): Product | undefined =>
  SHOP_PRODUCTS.find((p) => p.kind === "species" && p.grant.species === id);

/* ----------------------------------------------------------------------- PACKS */

const euros = (price: string): number => Number(price.replace(/[^\d.]/g, ""));
/** The least that much of one thing costs in the shop by itself: at the rate of its best pack. */
function apart(what: "honey" | "larva" | "mycel" | "pheromone", amount: number): number {
  const rates = SHOP_PRODUCTS.filter((p) => p.kind === "currency" && p.grant[what])
    .map((p) => euros(p.price) / (p.grant[what] ?? 1));
  return amount * Math.min(...rates);
}

/** How much less a pack is than everything in it bought apart, in percent, rounded down to a five. */
export function savingOf(product: Product): number {
  const { grant } = product;
  const alone = (kind: ProductKind): number => euros(SHOP_PRODUCTS.find((p) => p.kind === kind)?.price ?? "0");
  const parts = apart("honey", grant.honey ?? 0) + apart("larva", grant.larva ?? 0) + apart("mycel", grant.mycel ?? 0)
    + apart("pheromone", grant.pheromone ?? 0) + (grant.pass ? alone("pass") : 0) + (grant.species ? alone("species") : 0);
  return Math.max(0, Math.floor((100 * (1 - euros(product.price) / parts)) / 5) * 5);
}

/**
 * Whether a player can still be sold this. A pass or an ant is not sold to somebody who has it, alone
 * or in a pack, and what is sold once is not sold again.
 */
export function onSale(
  product: Product, has: { pass: boolean; unlocked: readonly SpeciesId[]; packs: readonly string[] },
): boolean {
  const { pass, species } = product.grant;
  return !(pass && has.pass) && !(species && has.unlocked.includes(species)) && !has.packs.includes(product.id);
}

export interface PurchaseResult {
  ok: boolean;
  /** What to hand the player. Empty when the purchase failed or was cancelled. */
  grant?: Grant;
  /** Shown to the player when something went wrong, or when it was not a real sale. */
  note?: string;
}

/** What a restore found: the non-consumables this account has already paid for. */
export interface RestoreResult {
  ok: boolean;
  /** Everything owned, merged. Empty when nothing was found or the restore failed. */
  grant?: Grant;
  note?: string;
}

export interface PurchaseGateway {
  /** False when real purchases cannot happen here — the shop says so rather than pretending. */
  readonly live: boolean;
  buy(productId: string): Promise<PurchaseResult>;
  /**
   * PUT BACK WHAT WAS ALREADY BOUGHT, AND APPLE REQUIRES IT IN SO MANY WORDS: "you should
   * make sure you have a restore mechanism for any restorable in-app purchases".
   *
   * It applies to the NON-CONSUMABLES — the Colony Pass and the premium colony. Currency is
   * consumable and is spent, so it is not restorable and no store will hand it back; a
   * button claiming otherwise would be the shop lying about what it can do.
   *
   * It matters here more than in most games, because a colony lives in `localStorage` on
   * one device (platform/backup.ts). A player who reinstalls, or whose browser bins the
   * save, has genuinely paid for something the game can no longer see — and without this
   * their only route is a support email.
   */
  restore(): Promise<RestoreResult>;
}

/**
 * The stand-in: hands over the goods without taking payment.
 *
 * This is what the web build uses, and what the shop is developed and tested against. It
 * reports `live: false` so the screen can label itself honestly.
 */
export class DemoGateway implements PurchaseGateway {
  readonly live = false;

  async buy(productId: string): Promise<PurchaseResult> {
    const product = productById(productId);
    if (!product) return { ok: false, note: "That product is not in the catalogue." };
    return { ok: true, grant: product.grant, note: "Demo purchase — no payment was taken." };
  }

  /**
   * Nothing to restore, and it SAYS so rather than pretending to have looked.
   *
   * There is no store behind this gateway, so there is no record of a purchase anywhere to
   * find. A demo restore that quietly handed over the pass would be the one thing a restore
   * button must never do — give away what somebody else paid for.
   */
  async restore(): Promise<RestoreResult> {
    return { ok: false, note: "No purchases to restore — nothing has been charged here." };
  }
}

/**
 * THE NON-CONSUMABLES, which is what a restore is ever about.
 *
 * Derived from the catalogue rather than listed, so a second premium unlock added to
 * `SHOP_PRODUCTS` is restorable the day it ships instead of the day somebody remembers.
 */
export const RESTORABLE: readonly Product[] =
  SHOP_PRODUCTS.filter((p) => p.grant.pass || p.grant.species);
