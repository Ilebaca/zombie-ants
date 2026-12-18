import { describe, expect, it } from "vitest";
import {
  COLONY_START, MemoryStore, ProfileStore, ROAD_STOPS, freeReward, roadKey, stopColony,
} from "../../platform";
import { avatarArt } from "../avatars";
import { colonyBanner, topBar, updateColonyBanner } from "../chrome";
import { hudIcon } from "../hud";
import { buildColonyRoad } from "../road";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

const opts = { onProfile: () => {}, onShop: () => {}, onColonyRoad: () => {} };
const fill = (banner: HTMLElement): number =>
  parseFloat(banner.querySelector<HTMLElement>(".tr-fill")!.style.width);
const reward = (banner: HTMLElement): HTMLElement => banner.querySelector<HTMLElement>(".col-pay")!;
const render = (store: ProfileStore): HTMLElement =>
  topBar(store.get(), opts).querySelector<HTMLElement>("#colonyHero")!;

/*
 * THE CHECKPOINTS ARE READ OFF THE ROAD, never typed in. They are a fixed ratio apart and
 * anchored at the starting colony (platform/road.ts), so a retune moves every one of
 * them; what these tests hold is the SHAPE of the banner, not the ladder's numbers.
 */
const segment = (index: number): { from: number; to: number; part: (f: number) => number } => {
  const from = index > 1 ? stopColony(index - 1) : COLONY_START;
  const to = stopColony(index);
  return { from, to, part: (f) => from + (to - from) * f };
};
/** Which currency a checkpoint actually pays, so the icon is checked against the road. */
const purseMark = (index: number): string =>
  freeReward(index)?.pheromone ? "pheromone" : "mycel";

describe("Home checkpoint rewards", () => {
  it("shows the actual single resource icon at each checkpoint", () => {
    const second = segment(2);
    const banner = colonyBanner(second.part(0.5), () => {});
    expect(fill(banner)).toBe(50);
    expect(reward(banner).querySelectorAll("img")).toHaveLength(1);
    expect(reward(banner).querySelector("img")?.getAttribute("src")).toBe(hudIcon(purseMark(2)));
    expect(banner.dataset.rewardKey).toBe(roadKey("free", 2));

    const fourth = segment(4);
    updateColonyBanner(banner, fourth.part(0.25));
    expect(fill(banner)).toBe(25);
    expect(reward(banner).querySelectorAll("img")).toHaveLength(1);
    expect(reward(banner).querySelector("img")?.getAttribute("src")).toBe(hudIcon(purseMark(4)));
    expect(banner.dataset.rewardKey).toBe(roadKey("free", 4));
  });

  it("shows the promised avatar, then switches back to a resource at the following checkpoint", () => {
    // A chapter OPENS on its avatar now and closes on its purse (platform/road.ts), so
    // the third checkpoint is the second chapter's face.
    const third = segment(3);
    const banner = colonyBanner(third.part(0.4), () => {});
    expect(fill(banner)).toBeCloseTo(40, 0);
    const avatar = freeReward(3)!.avatar!;
    expect(reward(banner).querySelectorAll("img")).toHaveLength(1);
    expect(reward(banner).querySelector("img")?.getAttribute("src")).toBe(avatarArt(avatar));
    updateColonyBanner(banner, segment(4).part(0.5));
    expect(reward(banner).querySelector("img")?.getAttribute("src")).toBe(hudIcon(purseMark(4)));
    expect(reward(banner).querySelector(".col-reward-avatar")).toBeNull();
  });

  it("keeps the icon and fill on the same fractional animation position", () => {
    const second = segment(2);
    const banner = colonyBanner(second.from, () => {});
    // The COUNT is where the colony is; the FILL is where the animation has got to, and
    // the two are read from the same frame.
    updateColonyBanner(banner, second.from, second.part(0.875));
    expect(fill(banner)).toBeCloseTo(87.5, 1);
    expect(banner.dataset.rewardKey).toBe(roadKey("free", 2));
    updateColonyBanner(banner, second.to, second.to);
    expect(fill(banner)).toBe(0);
    expect(banner.dataset.rewardKey).toBe(roadKey("free", 3));
    expect(reward(banner).querySelector(".col-reward-avatar")).not.toBeNull();
  });

  it("updates a claimed icon even when the troop count has not changed", () => {
    const at = segment(1).part(0.8);
    const banner = colonyBanner(at, () => {});
    updateColonyBanner(banner, at, at, [roadKey("free", 1)]);
    expect(fill(banner)).toBeCloseTo(80, 0);
    expect(reward(banner).classList.contains("claimed")).toBe(true);
    expect(banner.dataset.rewardClaimed).toBe("true");
    expect(reward(banner).title).toBe("Already claimed");
  });

  it("keeps mapped rewards claimed across losses, reloads and reaching the same milestone again", () => {
    const memory = new MemoryStore();
    const store = new ProfileStore(memory);
    store.update((p) => { p.colony = stopColony(2); });
    const key = roadKey("free", 2);
    expect(key).not.toBe("f2");
    expect(store.claimRoad(key)).toBe(true);
    const banked = store.get().pheromone;
    store.update((p) => { p.colony = segment(2).part(0.5); });
    const loaded = new ProfileStore(memory);
    const banner = render(loaded);
    // A stored colony is a whole number of troops, so "half way" is half way to the
    // nearest troop — the claim is what this test is about, not the arithmetic.
    expect(fill(banner)).toBeGreaterThan(40);
    expect(fill(banner)).toBeLessThan(60);
    expect(banner.dataset.rewardKey).toBe(key);
    expect(reward(banner).classList.contains("claimed")).toBe(true);
    const road = buildColonyRoad(loaded, () => {}, () => {});
    const card = road.querySelector<HTMLButtonElement>('.rd-prize.free[data-stop="2"]')!;
    expect(card.classList.contains("got")).toBe(true);
    expect(card.disabled).toBe(true);
    loaded.update((p) => { p.colony = stopColony(2); });
    expect(loaded.claimRoad(key)).toBe(false);
    expect(loaded.get().pheromone).toBe(banked);
  });

  it("keeps the completed road full without inventing another reward", () => {
    const last = stopColony(ROAD_STOPS);
    const banner = colonyBanner(last + 500, () => {}, [roadKey("free", ROAD_STOPS)]);
    expect(fill(banner)).toBe(100);
    expect(banner.dataset.rewardKey).toBe(roadKey("free", ROAD_STOPS));
    expect(reward(banner).classList.contains("claimed")).toBe(true);
  });

  it("disables an already-paid premium card even on an older save without a pass", () => {
    const store = new ProfileStore(new MemoryStore());
    const key = roadKey("pass", 3);
    store.update((p) => { p.roadClaimed = [key]; p.pass = false; });
    const shop = { opened: false };
    const road = buildColonyRoad(store, () => {}, () => { shop.opened = true; });
    const card = road.querySelector<HTMLButtonElement>('.rd-prize.pass[data-stop="3"]')!;
    expect(card.classList.contains("got")).toBe(true);
    expect(card.disabled).toBe(true);
    card.click();
    expect(shop.opened).toBe(false);
  });
});
