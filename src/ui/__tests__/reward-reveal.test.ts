import { afterEach, describe, expect, it, vi } from "vitest";
import { DAILY_GIFT, MemoryStore, ProfileStore, QUEST_SWEEP_BONUS, TRAITS, TRAIT_TIER, questDef, SPECIES_UNLOCK } from "../../platform";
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
import { REVEAL_MS, buildRewardReveal, dismissRewardReveal, showRewardReveal } from "../reward-reveal";
import type { RevealedReward } from "../reward-reveal";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const AVATAR: RevealedReward = { kind: "avatar", id: "av45" };
const TRAIT: RevealedReward = { kind: "trait", item: { uid: "t", def: "u.mandible", tier: "rare" } };

describe("full-screen reward reveals", () => {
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

  it("names it under its picture, and says how much a trait gives", () => {
    const said = (reward: RevealedReward): (string | null)[] => {
      const item = buildRewardReveal([reward], () => {}).querySelector(".reward-item")!;
      expect(item.firstElementChild!.className, "the name is over the picture").toBe("reward-art");
      return Array.from(item.querySelectorAll(".reward-said > *"), (e) => e.textContent);
    };
    expect(said(TRAIT)).toEqual(["Attack", `+${TRAIT_TIER.rare.stat}%`]);
    expect(said({ kind: "trait", item: { uid: "c", def: TRAITS.find((t) => t.kind === "cooldown")!.id, tier: "common" } }))
      .toEqual(["CDR chance", `${TRAIT_TIER.common.luck}%`]);
    expect(said(AVATAR)).toHaveLength(1);
    expect(said({ kind: "species", species: "ghost" })).toEqual([SPECIES.ghost.name]);
  });

  it("goes by itself after three seconds, once", () => {
    vi.useFakeTimers();
    for (const rewards of [[AVATAR], [TRAIT], Array.from({ length: 10 }, () => TRAIT)]) {
      const closed = vi.fn(), reveal = buildRewardReveal(rewards, closed);
      document.body.appendChild(reveal);
      vi.advanceTimersByTime(REVEAL_MS - 1);
      expect(reveal.isConnected, "it went early").toBe(true);
      vi.advanceTimersByTime(1);
      expect(reveal.isConnected, "it stayed").toBe(false);
      expect(closed).toHaveBeenCalledTimes(1);
    }
    expect(REVEAL_MS).toBe(3000);
    // Closed by hand, the clock has nothing left to do; gone with its screen, nobody is told.
    const closed = vi.fn(), byHand = buildRewardReveal([TRAIT], closed);
    document.body.appendChild(byHand);
    byHand.click();
    buildRewardReveal([TRAIT], closed);
    vi.advanceTimersByTime(REVEAL_MS * 2);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("keeps a bought colony up until it is closed", () => {
    vi.useFakeTimers();
    const reveal = buildRewardReveal([{ kind: "species", species: "ghost" }], () => {});
    document.body.appendChild(reveal);
    vi.advanceTimersByTime(REVEAL_MS * 3);
    expect(reveal.isConnected).toBe(true);
  });

  it("offers to put on a single avatar or to see them all, and nothing else", () => {
    const actions = { equip: vi.fn(), all: vi.fn() };
    for (const at of [0, 1]) {
      const closed = vi.fn(), reveal = buildRewardReveal([AVATAR], closed, actions);
      document.body.appendChild(reveal);
      const buttons = Array.from(reveal.querySelectorAll<HTMLButtonElement>("button")), button = buttons[at]!;
      expect(buttons.map((b) => b.textContent)).toEqual(["Equip now", "See all"]);
      expect(button.parentElement?.previousElementSibling?.className, "they are not under the picture and its name").toBe("reward-said");
      for (let i = 0; i <= at; i++) {
        (document.activeElement === document.body ? reveal : document.activeElement!)
          .dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      }
      expect(document.activeElement).toBe(button);
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      expect(reveal.isConnected, "Enter on a button closed it before it was pressed").toBe(true);
      button.click();
      button.click();
      expect(closed).toHaveBeenCalledTimes(1);
      expect(reveal.isConnected).toBe(false);
    }
    expect(actions.equip.mock.calls).toEqual([["av45"]]);
    expect(actions.all).toHaveBeenCalledTimes(1);
    for (const rewards of [[TRAIT], [AVATAR, TRAIT]]) {
      expect(buildRewardReveal(rewards, () => {}, actions).querySelector("button")).toBeNull();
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
    const reveal = showRewardReveal(slide, [TRAIT]);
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
    expect(store.get().mycel).toBe(def.reward.mycel ?? 0);
    expect(store.get().honey).toBe(QUEST_SWEEP_BONUS.honey);
    expect(store.get().xp).toBe(def.xp);
    expect(root.querySelector(".reward-reveal")).toBeNull();
    expect(store.claimQuest(id)).toBe(false);
  });

  it("takes the daily gift without a popup, once", () => {
    const store = new ProfileStore(new MemoryStore());
    const root = buildShop(store, new DemoGateway());
    root.querySelector<HTMLButtonElement>('[aria-label="Daily gift"]')!.click();
    expect(root.querySelector(".reward-reveal")).toBeNull();
    expect(store.get().mycel).toBe(DAILY_GIFT.mycel);
    expect(store.get().pheromone).toBe(DAILY_GIFT.pheromone);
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

  it("banks bought resources without a popup or a notice", async () => {
    const store = new ProfileStore(new MemoryStore());
    const gateway: PurchaseGateway = {
      live: true, buy: async () => ({ ok: true, grant: { mycel: 123, larva: 2 } }),
      restore: async () => ({ ok: false }),
    };
    const root = buildShop(store, gateway);
    const tile = root.querySelector('[data-product="mycel.650"]')!;
    tile.querySelector<HTMLButtonElement>(".buybar")!.click();
    await vi.waitFor(() => expect(store.get().mycel).toBe(123));
    expect(store.get().larva).toBe(2);
    expect(root.querySelector(".reward-reveal")).toBeNull();
    expect(root.querySelector(".sheet")).toBeNull();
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
    root.querySelector<HTMLButtonElement>('[data-tab="offers"]')!.click();
    const tile = root.querySelector('[data-product="species.demon"]')!;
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
    const tile = root.querySelector('[data-product="mycel.650"]')!;
    tile.querySelector<HTMLButtonElement>(".buybar")!.click();
    await vi.waitFor(() => expect(root.textContent).toContain("Declined"));
    expect(store.get().mycel).toBe(0);
    expect(root.querySelector(".reward-reveal")).toBeNull();
  });
});
