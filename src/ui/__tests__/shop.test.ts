/**
 * THE SHOP.
 *
 * The one screen that will one day take real money, and it had no test at all. What matters
 * here is not the layout but the four things that can cost a player something: a purchase
 * must grant exactly what it promised, a failed one must grant nothing, a double tap must
 * not buy twice, and something already owned must not be sold again.
 *
 * The gateway is the seam (platform/purchases.ts), so every case is reachable by handing
 * the screen a gateway that behaves that way — which is also the proof that swapping in
 * RevenueCat needs no change here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHESTS, DAILY_GIFT, DemoGateway, MemoryStore, ProfileStore, SHOP_PRODUCTS, TRAIT_TIER, TRAIT_TIERS, productById, savingOf,
} from "../../platform";
import type { PurchaseGateway, PurchaseResult } from "../../platform";
import { buildShop, shopTo } from "../shop";
import { SHAKE_MS } from "../chest-open";
import { hudIcon } from "../hud";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

afterEach(() => { vi.restoreAllMocks(); });

const store = (): ProfileStore => new ProfileStore(new MemoryStore());

/** A gateway that answers however a test needs, and records what it was asked for. */
const gateway = (answer: (id: string) => PurchaseResult, live = false): {
  gw: PurchaseGateway; asked: string[];
} => {
  const asked: string[] = [];
  return {
    asked,
    gw: {
      live,
      buy: (id: string) => { asked.push(id); return Promise.resolve(answer(id)); },
      restore: () => Promise.resolve({ ok: false, note: "nothing to restore" }),
    },
  };
};

const build = (s: ProfileStore, gw: PurchaseGateway): HTMLElement => {
  const root = buildShop(s, gw);
  document.body.replaceChildren(root);
  return root;
};

const turnTo = (root: HTMLElement, tab: string): void =>
  root.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`)?.click();
/** Cards a hundred apart, and which of them is at the left end of the row. */
const laidOut = (root: HTMLElement): (() => string | undefined) => {
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
    return 100 * Array.from(this.parentElement?.children ?? []).indexOf(this);
  });
  return () => root.querySelectorAll<HTMLElement>(".scard")[root.querySelector(".shoprail")!.scrollLeft / 100]?.dataset.product;
};
/** Every tab, and what is in it. */
const TABS = ["resources", "chests", "offers"];
const tabOf = (id: string): string => /^(pass|species|bundle)/.test(id) ? "offers" : "resources";

/**
 * The tile whose text names this product, and the button on it.
 *
 * Matched on the stable product id. A bundle can mention the pass in its copy without
 * being mistaken for the standalone pass product.
 */
const tileFor = (root: HTMLElement, id: string): HTMLElement | null => {
  if (!root.querySelector(`[data-product="${id}"]`)) turnTo(root, tabOf(id));
  return root.querySelector<HTMLElement>(`[data-product="${id}"]`);
};
const buyIn = (root: HTMLElement, id: string): HTMLButtonElement | null =>
  tileFor(root, id)?.querySelector<HTMLButtonElement>(".buybar") ?? null;

describe("the shop's shelves", () => {
  it("lists every product it is allowed to sell", () => {
    const root = build(store(), new DemoGateway());
    const found = TABS.flatMap((tab) => {
      turnTo(root, tab);
      return Array.from(root.querySelectorAll<HTMLElement>(".scard"), (c) => c.dataset.product ?? c.dataset.chest ?? "gift");
    });
    expect(found.sort()).toEqual([...SHOP_PRODUCTS.map((p) => p.id), ...CHESTS.map((c) => c.id), "gift"].sort());
  });

  /**
   * Taking money against a feature that does not exist is the one thing a shop must never
   * do. Larva was forbidden here for as long as the lucky hatch was a "Coming soon" panel;
   * it is sold now because the hatch spends it. What is still forbidden is a cosmetic
   * roll — there is no cosmetics pool, so there is nothing to hand over.
   */
  it("sells nothing the game cannot actually give", () => {
    for (const p of SHOP_PRODUCTS) {
      const gives = p.grant.mycel || p.grant.pheromone || p.grant.larva || p.grant.honey
        || p.grant.pass || p.grant.species;
      expect(gives, `${p.id} grants nothing`).toBeTruthy();
    }
    expect(SHOP_PRODUCTS.some((p) => /skin|cosmetic/i.test(p.id))).toBe(false);
  });

  /** The lucky hatch's plus sign lands here, so the shelf has to be findable. */
  it("gives the larva shelf an anchor the hatch can open it at", () => {
    const root = build(store(), new DemoGateway());
    const first = laidOut(root);
    turnTo(root, "chests");
    shopTo(root, "larva");
    expect(first()).toBe("larva.3");
    shopTo(root, "honey");
    expect(first()).toBe("honey.10");
    shopTo(root, "offers");
    expect(first()).toBe("species.demon");
  });

  /** A demo gateway grants without charging. Not saying so would be a lie, not a stub. */
  it("says plainly when the shop is not live", () => {
    expect(build(store(), new DemoGateway()).textContent).toMatch(/test shop/i);
    const { gw } = gateway(() => ({ ok: true }), true);
    expect(build(store(), gw).textContent).not.toMatch(/test shop/i);
  });
});

describe("buying", () => {
  it("grants exactly what the product promised", async () => {
    const s = store();
    const { gw } = gateway((id) => ({ ok: true, grant: productById(id)?.grant }));
    const root = build(s, gw);
    const product = productById("mycel.650")!;
    buyIn(root, "mycel.650")?.click();
    await vi.waitFor(() => expect(s.get().mycel).toBe(product.grant.mycel));
  });

  /**
   * `ok` is the answer, and the grant beside it is not.
   *
   * The refusal deliberately carries a grant: a gateway that says no while handing back
   * goods is exactly the shape a broken or hostile one takes, and a screen that reads the
   * grant instead of the verdict pays out on it. Refusing with an empty result proves
   * nothing — the screen would have granted nothing either way.
   */
  it("grants nothing when the gateway refuses, whatever it hands back", async () => {
    const s = store();
    const { gw } = gateway((id) => ({
      ok: false, note: "Payment declined", grant: productById(id)?.grant,
    }));
    const root = build(s, gw);
    buyIn(root, "mycel.650")?.click();
    await vi.waitFor(() => expect(root.textContent).toContain("Payment declined"));
    expect(s.get().mycel, "a refused purchase paid out").toBe(0);
  });

  it("grants nothing when the gateway throws", async () => {
    const s = store();
    const gw: PurchaseGateway = {
      live: false,
      buy: () => Promise.reject(new Error("offline")),
      restore: () => Promise.resolve({ ok: false }),
    };
    const root = build(s, gw);
    buyIn(root, "mycel.650")?.click();
    await vi.waitFor(() => expect(root.textContent).toMatch(/could not be reached/i));
    expect(s.get().mycel).toBe(0);
  });

  /** A second tap while the first is still in flight must not buy the thing twice. */
  it("takes one purchase per tap, however fast the taps are", async () => {
    const s = store();
    let release: (r: PurchaseResult) => void = () => {};
    const asked: string[] = [];
    const gw: PurchaseGateway = {
      live: false,
      buy: (id) => { asked.push(id); return new Promise<PurchaseResult>((r) => { release = r; }); },
      restore: () => Promise.resolve({ ok: false }),
    };
    const root = build(s, gw);
    buyIn(root, "mycel.650")?.click();
    buyIn(root, "mycel.650")?.click();
    buyIn(root, "mycel.650")?.click();
    expect(asked.length, "a double tap reached the gateway twice").toBe(1);
    release({ ok: true, grant: productById("mycel.650")?.grant });
    await vi.waitFor(() => expect(s.get().mycel).toBeGreaterThan(0));
  });

  it("unlocks the pass, and then stops selling it", async () => {
    const s = store();
    const { gw } = gateway((id) => ({ ok: true, grant: productById(id)?.grant }));
    const root = build(s, gw);
    buyIn(root, "pass.trophy")?.click();
    await vi.waitFor(() => expect(s.get().pass).toBe(true));
    const again = buyIn(root, "pass.trophy");
    expect(again?.textContent).toBe("Owned");
    expect(again?.disabled).toBe(true);
  });

  it("unlocks the premium colony, and then stops selling it", async () => {
    const s = store();
    const { gw } = gateway((id) => ({ ok: true, grant: productById(id)?.grant }));
    const root = build(s, gw);
    buyIn(root, "species.demon")?.click();
    await vi.waitFor(() => expect(s.isUnlocked("demon")).toBe(true));
    expect(buyIn(root, "species.demon")?.disabled).toBe(true);
  });
});

describe("the daily gift", () => {
  const giftButton = (root: HTMLElement): HTMLButtonElement | null =>
    // BY THE CONTROL'S NAME, not by text on the card. The design's gift card carries no
    // title at all — a chest, the two amounts and the word FREE — so the thing that says
    // what it is, is the button, through `title`/`aria-label` (§ EVERY CONTROL SAYS WHAT
    // IT IS). Reading the card's text found nothing the day the heading went.
    root.querySelector<HTMLButtonElement>(".scard .buybar[aria-label='Daily gift']") ?? null;

  it("is free the first time and pays both currencies", () => {
    const s = store();
    const root = build(s, new DemoGateway());
    expect(giftButton(root)?.textContent).toBe("FREE");
    giftButton(root)?.click();
    expect(s.get().mycel).toBe(DAILY_GIFT.mycel);
    expect(s.get().pheromone).toBe(DAILY_GIFT.pheromone);
  });

  it("counts down instead of paying again", () => {
    const s = store();
    const root = build(s, new DemoGateway());
    giftButton(root)?.click();
    const btn = giftButton(root);
    expect(btn?.disabled).toBe(true);
    expect(btn?.textContent).toMatch(/^\d+h \d+m$/);
    btn?.click();
    expect(s.get().mycel, "the gift paid twice in one day").toBe(DAILY_GIFT.mycel);
  });
});

/** "Whenever we have a resources number we need to have a resource icon next to it", big picture or not. */
it("puts a resource's own mark beside every amount of it", () => {
  const root = build(store(), new DemoGateway());
  for (const p of SHOP_PRODUCTS.filter((x) => x.kind === "currency")) {
    const amount = tileFor(root, p.id)!.querySelector(".sc-amount")!;
    expect(amount.textContent, p.id).toBe(/\d+$/.exec(p.id)![0]);
    expect(amount.querySelector("img")?.getAttribute("src"), p.id).toBe(hudIcon(p.icon));
  }
  for (const tab of TABS) {
    turnTo(root, tab);
    for (const hold of Array.from(root.querySelectorAll(".sc-hold"))) expect(hold.querySelector("img, svg")).not.toBeNull();
  }
});

it("has a button for each part of it, with a picture and a name, and one of them down", () => {
  const root = build(store(), new DemoGateway());
  const tabs = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>(".tabbtn.action-button"));
  expect(tabs().map((t) => t.textContent)).toEqual(["Resources", "Chests", "Offers"]);
  for (const t of tabs()) expect(t.querySelector("img")?.getAttribute("src"), t.textContent!).toBeTruthy();
  // The same buttons before and after: one that was replaced has nothing to move from.
  const before = tabs();
  turnTo(root, "chests");
  expect(tabs().every((t, i) => t === before[i]), "the tabs were drawn again").toBe(true);
  expect(tabs().filter((t) => t.classList.contains("on") && t.getAttribute("aria-selected") === "true").map((t) => t.dataset.tab)).toEqual(["chests"]);
});

describe("the offers", () => {
  const offers = (root: HTMLElement): (string | undefined)[] => {
    turnTo(root, "offers");
    return Array.from(root.querySelectorAll<HTMLElement>(".scard"), (c) => c.dataset.product);
  };

  it("says what is in each with marks and figures, how much less it is, and nothing else", () => {
    const root = build(store(), new DemoGateway());
    offers(root);
    const says = (id: string): string[] => Array.from(tileFor(root, id)!.querySelectorAll(".sc-hold b"), (b) => b.textContent!);
    expect(says("bundle.hatch"), "what it is for comes first").toEqual(["20", "25", "500"]);
    expect(says("bundle.demon")).toEqual(["Demon Ant", "25", "500"]);
    expect(says("bundle.queen")).toEqual(["Pass", "55", "1500", "600"]);
    for (const p of SHOP_PRODUCTS.filter((x) => x.kind === "bundle")) {
      expect(tileFor(root, p.id)!.querySelector(".sc-ribbon")?.textContent).toBe(`SAVE ${savingOf(p)}%`);
    }
    for (const card of Array.from(root.querySelectorAll(".scard"))) expect(card.querySelector("p"), "a card explains itself").toBeNull();
  });

  it("sells the starter pack once, and nothing with the pass in it to whoever has the pass", async () => {
    const s = store(), root = build(s, new DemoGateway());
    buyIn(root, "bundle.starter")!.click();
    await vi.waitFor(() => expect(s.get().honey).toBe(10));
    expect(offers(root)).toEqual(["bundle.hatch", "bundle.demon", "bundle.queen", "pass.trophy", "species.demon"]);
    await vi.waitFor(() => { buyIn(root, "bundle.queen")?.click(); expect(s.get().pass).toBe(true); });
    // What is theirs already goes to the end, and says so.
    await vi.waitFor(() => expect(offers(root)).toEqual(["bundle.hatch", "bundle.demon", "species.demon", "pass.trophy"]));
    expect(buyIn(root, "pass.trophy")!.textContent).toBe("Owned");
  });
});

it("has one button on a card, and that is the price", () => {
  const root = build(store(), new DemoGateway());
  for (const tab of TABS) {
    turnTo(root, tab);
    for (const c of Array.from(root.querySelectorAll(".scard"))) expect(c.querySelectorAll("button")).toHaveLength(1);
  }
});

describe("the row", () => {
  it("stays where it was pulled to when something in it is taken", () => {
    const root = build(store(), new DemoGateway());
    root.querySelector(".shoprail")!.scrollLeft = 37;
    root.querySelector<HTMLButtonElement>("[aria-label='Daily gift']")!.click();
    expect(root.querySelector(".shoprail")!.scrollLeft).toBe(37);
  });

  it("does not buy what a mouse lets go of after pulling the row", () => {
    const { gw, asked } = gateway(() => ({ ok: false })), root = build(store(), gw);
    const buy = buyIn(root, "honey.10")!;
    const at = (type: string, x: number): void => {
      buy.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, bubbles: true }), { pointerType: "mouse", pointerId: 1 }));
    };
    at("pointerdown", 300); at("pointermove", 200); at("pointerup", 200);
    buy.click();
    expect(root.querySelector(".shoprail")!.scrollLeft).toBe(100);
    expect(asked).toEqual([]);
    at("pointerdown", 300); at("pointermove", 297); at("pointerup", 297);
    buy.click();
    expect(asked).toEqual(["honey.10"]);
  });
});

describe("a chest", () => {
  /** A share of a row that shrinks to fit is a trait narrower than its name, and names on top of each other. */
  it("gives its traits the whole row to take a share of", () => {
    const css = readFileSync(resolve(__dirname, "..", "chest-open.css"), "utf8");
    expect(css).toMatch(/\.co-trait \{[^}]*width: min\(30%/);
    expect(css).toMatch(/\.co-traits \{[^}]*[ ;]width: 100%;/);
  });

  const rich = (honey = 5000): ProfileStore => {
    const s = store();
    s.update((p) => { p.honey = honey; p.colony = 5000; });
    return s;
  };
  const ask = (root: HTMLElement, id: string): HTMLElement => {
    turnTo(root, "chests");
    root.querySelector<HTMLButtonElement>(`[data-chest="${id}"] .buybar`)?.click();
    return document.querySelector<HTMLElement>(".sheet")!;
  };
  const yes = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>(".sheet .buyask-yes")!;

  it("says what can be in it, and how likely, before anything is paid", () => {
    for (const chest of CHESTS) {
      const s = rich(), root = build(s, new DemoGateway()), sheet = ask(root, chest.id);
      for (const range of [chest.mycel, chest.pheromone, chest.larva]) {
        for (const end of range) expect(sheet.textContent).toContain(String(end));
      }
      const rows = Array.from(sheet.querySelectorAll(".ho-row"), (r) => r.textContent);
      expect(rows).toEqual(TRAIT_TIERS.filter((t) => chest.odds[t] > 0)
        .map((t) => `${TRAIT_TIER[t].name}${chest.odds[t]}%`));
      expect(yes().textContent).toBe(`Open${chest.price}`);
      expect(s.get().honey, "looking at it cost something").toBe(5000);
      sheet.querySelector<HTMLButtonElement>(".buyask-no")!.click();
      expect(document.querySelector(".sheet")).toBeNull();
      expect(s.get().honey).toBe(5000);
    }
  });

  it("is paid for once, and shows everything that was in it", () => {
    vi.useFakeTimers();
    try {
      const s = rich(), root = build(s, new DemoGateway());
      ask(root, "royal");
      const go = yes();
      go.click();
      go.click();
      expect(s.get().honey).toBe(5000 - 55);
      expect(root.querySelector(".honeychip")?.textContent, "the header still says the old amount").toBe("4945");
      const seen = document.querySelector<HTMLElement>(".chestopen")!;
      expect(seen.querySelectorAll(".co-trait"), "it showed before it opened").toHaveLength(0);
      vi.advanceTimersByTime(SHAKE_MS);
      expect(seen.querySelectorAll(".co-trait")).toHaveLength(3);
      const { mycel, pheromone, larva } = s.get();
      expect(Array.from(seen.querySelectorAll(".co-amount"), (a) => a.textContent)).toEqual([`+${mycel}`, `+${pheromone}`, `+${larva}`]);
      seen.click();
      expect(document.querySelector(".chestopen")).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("opens at a tap that will not wait, and is put away by the next", () => {
    const root = build(rich(), new DemoGateway());
    ask(root, "worker");
    yes().click();
    const seen = document.querySelector<HTMLElement>(".chestopen")!;
    seen.click();
    expect(seen.isConnected).toBe(true);
    expect(seen.querySelectorAll(".co-trait")).toHaveLength(1);
    seen.click();
    expect(seen.isConnected).toBe(false);
  });

  it("sends whoever is short to the pack that covers it", () => {
    const s = rich(40), root = build(s, new DemoGateway()), first = laidOut(root);
    ask(root, "royal");
    expect(yes().textContent).toBe("Get honey");
    yes().click();
    expect(s.get().honey).toBe(40);
    expect(root.querySelector(".tabbtn.on")?.textContent).toBe("Resources");
    expect(first(), "15 short").toBe("honey.25");
  });

  it("is not sold to a bag with no room for it", () => {
    const s = rich();
    s.update((p) => { p.bag = Array.from({ length: 299 }, (_, i) => ({ uid: `x${i}`, def: "u.mandible", tier: "common" as const })); });
    const root = build(s, new DemoGateway());
    ask(root, "soldier");
    expect(yes().disabled).toBe(true);
    expect(yes().textContent).toMatch(/full/i);
  });
});
