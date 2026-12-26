import { afterEach, describe, expect, it, vi } from "vitest";
import { SHOP_PRODUCTS, DAILY_GIFT, MemoryStore, ProfileStore, QUEST_SWEEP_BONUS, questDef, productById, SPECIES_UNLOCK } from "../../platform";
import { avatarArt } from "../avatars";
import { buildDaily } from "../daily";
import { buildQuests } from "../quests";
import { buildShop } from "../shop";
import { buildProfile } from "../profile";
import { buildAntarium } from "../antarium";
import { cutCoverFor } from "../covers";
import { SPECIES } from "../../engine";
import type { PurchaseGateway } from "../../platform";
import { DemoGateway } from "../../platform";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { shelfArt, shelfKey, shelfXl, shelfXlPainted } from "../shelf";
import { buildRewardReveal, dismissRewardReveal, resourceRewards, showRewardReveal } from "../reward-reveal";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

afterEach(() => document.body.replaceChildren());

describe("full-screen reward reveals", () => {
  it("reveals only mycelium and crystals with their names, piles and amounts", () => {
    const payout = { mycel: 13, pheromone: 5, xp: 120, troops: 8, larva: 2 };
    const reveal = buildRewardReveal(resourceRewards(payout), () => {});
    const items = Array.from(reveal.querySelectorAll(".reward-item"));
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector(".reward-name")?.textContent).toBe("Mycelium");
    expect(items[0]?.querySelector("img")?.getAttribute("src")).toBe(shelfArt("mycel.1500"));
    expect(items[1]?.querySelector("img")?.getAttribute("src")).toBe(shelfArt("pher.900"));
    expect(items.map(item => item.querySelector(".reward-amount")?.textContent)).toEqual(["×13", "×5"]);
    expect(Array.from(items[0]!.children).map(node => node.className))
      .toEqual(["reward-name", "reward-art", "reward-amount"]);
    expect(reveal.querySelector("button")).toBeNull();
  });

  it("shows the actual item with only its name and dismisses on the title, art or backdrop", () => {
    for (const selector of [".reward-name", ".reward-art", ".reward-reveal"]) {
      let closed = 0;
      const reveal = buildRewardReveal([{ kind: "avatar", id: "av45" }], () => { closed++; });
      document.body.appendChild(reveal);
      expect(reveal.querySelector("img")?.getAttribute("src")).toBe(avatarArt("av45"));
      expect(reveal.querySelector(".reward-amount")).toBeNull();
      const target = selector === ".reward-reveal" ? reveal : reveal.querySelector<HTMLElement>(selector)!;
      target.click();
      reveal.click();
      expect(closed).toBe(1);
      expect(reveal.isConnected).toBe(false);
    }
  });

  it("portals out of a transformed slide, restores focus and closes with hardware Back's helper", async () => {
    const host = document.createElement("div");
    host.id = "app";
    const slide = document.createElement("div");
    slide.style.transform = "translateX(0)";
    const claim = document.createElement("button");
    slide.appendChild(claim);
    host.appendChild(slide);
    document.body.appendChild(host);
    claim.focus();
    const reveal = showRewardReveal(slide, resourceRewards({ mycel: 12 }));
    await Promise.resolve();
    expect(reveal?.parentElement).toBe(host);
    expect(document.activeElement).toBe(reveal);
    expect(dismissRewardReveal(host)).toBe(true);
    expect(document.activeElement).toBe(claim);
    expect(dismissRewardReveal(host)).toBe(false);
  });

  it("claims quests and their sweep bonus without a full-screen reveal", () => {
    const store = new ProfileStore(new MemoryStore());
    const quests = store.dailyQuests();
    const id = quests[0]!.id;
    const def = questDef(id)!;
    store.update(p => {
      p.quests = p.quests.map(q => ({
        ...q, progress: questDef(q.id)!.goal, claimed: q.id !== id,
      }));
    });
    // The list is the Daily screen's now (ui/daily.ts); the Colony screen keeps the
    // level the XP pays into and a row through to it.
    const root = buildDaily(store, () => {}, () => {});
    root.querySelector<HTMLButtonElement>(".dqc.ready")!.click();
    const mycel = (def.reward.mycel ?? 0) + QUEST_SWEEP_BONUS.mycel;
    expect(store.get().mycel).toBe(mycel);
    expect(store.get().xp).toBe(def.xp);
    expect(root.querySelector(".reward-reveal")).toBeNull();
    expect(store.claimQuest(id)).toBe(false);
  });

  it("shows both daily-gift resources and never pays for closing or a repeated claim", () => {
    const store = new ProfileStore(new MemoryStore());
    const root = buildShop(store, new DemoGateway());
    root.querySelector<HTMLButtonElement>('[aria-label="Daily gift"]')!.click();
    expect(root.querySelectorAll(".reward-item")).toHaveLength(2);
    expect(store.get().mycel).toBe(DAILY_GIFT.mycel);
    expect(store.get().pheromone).toBe(DAILY_GIFT.pheromone);
    root.querySelector<HTMLElement>(".reward-art")!.click();
    expect(root.querySelector(".reward-reveal")).toBeNull();
    expect(store.claimDailyGift()).toBe(false);
    expect(store.get().mycel).toBe(DAILY_GIFT.mycel);
  });
  it("claims level rewards on Profile and Quests without a full-screen reveal", () => {
    for (const profile of [true, false]) {
      const store = new ProfileStore(new MemoryStore());
      store.update(p => { p.xp = 1000; });
      const level = store.unclaimedLevels()[0]!;
      const noop = (): void => {};
      const root = profile ? buildProfile(store, {
        onBack: noop, onColonies: noop, onChambers: noop, onQuests: noop,
        onHistory: noop, onTraits: noop, onAvatars: noop,
      }) : buildQuests(store, noop);
      root.querySelector<HTMLButtonElement>(".claimchip")!.click();
      expect(store.get().claimedLevels).toContain(level);
      expect(root.querySelector(".reward-reveal")).toBeNull();
    }
  });

  it("reveals only eligible currencies from the actual successful shop grant", async () => {
    const store = new ProfileStore(new MemoryStore());
    const gateway: PurchaseGateway = {
      live: true, buy: async () => ({ ok: true, grant: { mycel: 123, larva: 2 } }),
      restore: async () => ({ ok: false }),
    };
    const root = buildShop(store, gateway);
    const tile = Array.from(root.querySelectorAll(".stile"))
      .find(tile => tile.querySelector(".sh-name")?.textContent === "650")!;
    tile.querySelector<HTMLButtonElement>(".buybar")!.click();
    await vi.waitFor(() => expect(root.querySelector(".reward-reveal")).not.toBeNull());
    expect(root.querySelectorAll(".reward-item")).toHaveLength(1);
    expect(root.querySelector(".reward-amount")?.textContent).toBe("×123");
    expect(store.get().mycel).toBe(123);
    expect(store.get().larva).toBe(2);
    root.querySelector<HTMLElement>(".reward-reveal")!.click();
    expect(store.get().mycel).toBe(123);
  });

  it("reveals a species after an Antarium purchase without charging again on close", () => {
    const store = new ProfileStore(new MemoryStore());
    store.update(p => { p.mycel = SPECIES_UNLOCK.ghost; });
    const root = buildAntarium(store, { onOpenSpecies: () => {} });
    root.querySelector<HTMLElement>('.ccard[data-ant="ghost"]')!.click();
    root.querySelector<HTMLButtonElement>("#antCTA")!.click();
    expect(store.isUnlocked("ghost")).toBe(true);
    expect(store.get().mycel).toBe(0);
    expect(root.querySelector(".reward-name")?.textContent).toBe(SPECIES.ghost.name);
    expect(root.querySelector(".reward-species")?.getAttribute("src")).toBe(cutCoverFor("ghost"));
    expect(root.querySelector(".reward-amount")).toBeNull();
    root.querySelector<HTMLElement>(".reward-art")!.click();
    expect(root.querySelector(".reward-reveal")).toBeNull();
    expect(store.get().mycel).toBe(0);
  });

  it("reveals a premium species only after its successful shop purchase", async () => {
    const store = new ProfileStore(new MemoryStore());
    const root = buildShop(store, new DemoGateway());
    const tile = Array.from(root.querySelectorAll(".stile"))
      .find(tile => tile.textContent?.includes(productById("species.demon")!.title!))!;
    tile.querySelector<HTMLButtonElement>(".buybar")!.click();
    await vi.waitFor(() => expect(store.isUnlocked("demon")).toBe(true));
    expect(root.querySelector('.reward-item[data-kind="species"]')).not.toBeNull();
    expect(root.querySelector(".reward-name")?.textContent).toBe(SPECIES.demon.name);
    expect(root.querySelector(".reward-amount")).toBeNull();
  });

  it("does not reveal refused purchases even when a gateway returns a grant", async () => {
    const store = new ProfileStore(new MemoryStore());
    const gateway: PurchaseGateway = {
      live: true, buy: async () => ({ ok: false, grant: { mycel: 123 }, note: "Declined" }),
      restore: async () => ({ ok: false }),
    };
    const root = buildShop(store, gateway);
    const tile = Array.from(root.querySelectorAll(".stile"))
      .find(tile => tile.querySelector(".sh-name")?.textContent === "650")!;
    tile.querySelector<HTMLButtonElement>(".buybar")!.click();
    await vi.waitFor(() => expect(root.textContent).toContain("Declined"));
    expect(store.get().mycel).toBe(0);
    expect(root.querySelector(".reward-reveal")).toBeNull();
  });
});

/*
 * THE PILE IS AS BIG AS THE ARTWORK CAN ACTUALLY BE.
 *
 * Reported from a phone: the pop-up images look poor and compressed. They are not
 * compressed — they are lossless PNGs — they are 100 square, which is right for the 70px
 * shop tile they were painted for and is a TENFOLD blow-up in a reveal that goes to 320
 * CSS pixels (960 on a three-times screen). No re-encoding fixes a picture that does not
 * have the pixels; the fix is bigger art, and `src/ui/shelf-xl/` is where it goes.
 */
describe("the size the pile is painted at", () => {
  const css = readFileSync(resolve(__dirname, "..", "reward-reveal.css"), "utf8");

  it("prefers the big painting and falls back to the shop's", () => {
    const reveal = buildRewardReveal(resourceRewards({ mycel: 66 }), () => {});
    const item = reveal.querySelector<HTMLElement>(".reward-item")!;
    const src = item.querySelector("img")?.getAttribute("src");
    expect(src).toBe(shelfXl("mycel.1500") ?? shelfArt("mycel.1500"));
    // The flag is set when and only when the big one is missing, because it is what the
    // stylesheet caps the art box by.
    expect(item.dataset.art, shelfXl("mycel.1500")
      ? "a big pile was still drawn small"
      : "a shop-sized pile was blown up to fill the card",
    ).toBe(shelfXl("mycel.1500") ? undefined : "small");
  });

  it("caps the art box rather than the picture inside it", () => {
    const at = css.indexOf('.reward-item[data-art="small"]');
    expect(at, "the cap is gone, so a 100px pile fills a 320px card").toBeGreaterThan(-1);
    const rule = css.slice(at, css.indexOf("}", at));
    // THE BOX, not the image: a capped picture in a card-sized hole reads as a layout
    // that failed rather than as a smaller picture.
    expect(rule, "something other than the art box was capped")
      .toMatch(/--reward-size:[^;]+180px/);
    expect(rule).not.toMatch(/width|height|max-/);
  });

  /*
   * AND THE BIG FOLDER IS KEYED EXACTLY AS THE SHOP'S, so painting one is dropping a
   * file in. The only thing that can go wrong is a NAME, and a wrong name is SILENT:
   * the glob finds the file, the lookup misses it, and the reveal falls back to the
   * small pile exactly as it does today. Held from both ends, the same way the shop's
   * own folder is.
   */
  it("keys the big folder exactly as the shop's, so one file drop is the whole change", () => {
    const dir = resolve(__dirname, "..", "shelf-xl");
    const files = existsSync(dir)
      ? readdirSync(dir).filter((f) => /\.(?:webp|png)$/.test(f)) : [];
    expect(shelfXlPainted(), "a file in shelf-xl/ is filed under a name nothing asks for")
      .toBe(files.length);
    const known = new Set(SHOP_PRODUCTS.map((p) => shelfKey(p.id)));
    for (const file of files) {
      expect(known.has(file.replace(/\.(?:webp|png)$/, "")),
        `shelf-xl/${file} belongs to no product`).toBe(true);
    }
    // And the reveal asks for the two the currencies are drawn from.
    for (const id of ["mycel.1500", "pher.900"]) {
      const big = shelfXl(id);
      if (big) expect(big, `${id} is filed under the wrong name`).toContain(shelfKey(id));
    }
  });

  /*
   * THE FOLDER IS EMPTY, AND THIS IS ITS OWN TRIPWIRE.
   *
   * While nothing is in it, `shelfXl` answers null for everything and the line that
   * PREFERS it (`big ?? shelfArt(product)` in `reward-reveal.ts`) cannot be tested at
   * all — deleting the preference passes every test here, which was checked. There is
   * nothing to assert against but the emptiness itself.
   *
   * The day this fails is the day the art landed, and it is the day to replace it with
   * the real precedence test: the reveal draws the BIG file and sets no `data-art`.
   * Same shape, and the same ending, as the chapter backdrops' empty-folder test.
   */
  it("has no big piles yet — write the precedence test when it does", () => {
    expect(shelfXlPainted(), "shelf-xl/ has art in it now: see the comment above").toBe(0);
  });
});
