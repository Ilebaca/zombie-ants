import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalAccounts, MemoryStore, ProfileStore, SilentFeedback, TOUR_VERSION } from "../../platform";
import { App } from "../app";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

const apps: App[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  document.body.replaceChildren();
});

describe("the sound of collecting", () => {
  it("notifies once after persistence for a real gain of any of them, never for spending", () => {
    const memory = new MemoryStore(), store = new ProfileStore(memory);
    const heard: number[] = [];
    const off = store.onCollected(() => {
      heard.push(new ProfileStore(memory).get().pheromone);
    });
    expect(heard).toEqual([]);
    store.update(p => { p.colony += 10; p.xp += 5; });
    store.update(p => { p.pheromone += 100; });
    store.update(p => { p.pheromone -= 20; });
    store.update(p => { p.pheromone += 0; });
    expect(heard).toEqual([100]);
    for (const one of ["mycel", "larva", "honey"] as const) store.update(p => { p[one] += 3; });
    store.update(p => { p.mycel += 5; p.larva += 1; p.honey += 1; p.pheromone -= 10; });
    expect(heard, "one of them was silent, or rang twice").toEqual([100, 80, 80, 80, 70]);
    for (const one of ["mycel", "larva", "honey"] as const) store.update(p => { p[one] -= 1; });
    expect(heard).toHaveLength(5);
    off();
    store.update(p => { p.pheromone += 1; });
    expect(heard).toHaveLength(5);
  });

  it("does not replay old balances on restore or reward claims that are refused", () => {
    const store = new ProfileStore(new MemoryStore());
    const collected = vi.fn();
    store.onCollected(collected);
    store.restore({...store.get(), pheromone: 500});
    expect(collected).not.toHaveBeenCalled();
    expect(store.claimDailyGift(1_000_000_000)).toBe(true);
    expect(collected).toHaveBeenCalledTimes(1);
    expect(store.claimDailyGift(1_000_000_000)).toBe(false);
    expect(store.claimRoad("not-a-stop")).toBe(false);
    expect(collected).toHaveBeenCalledTimes(1);
    const off = store.onCollected(() => { throw new Error("speaker unavailable"); });
    expect(() => store.update(p => { p.pheromone += 1; })).not.toThrow();
    off();
  });

  it("connects the receipt to feedback only while the app owns the profile", () => {
    const store = new ProfileStore(new MemoryStore());
    store.update(p => { p.tourSeen = TOUR_VERSION; p.guardSeen = true; });
    const feedback = new SilentFeedback(), play = vi.spyOn(feedback, "play");
    const host = document.createElement("div"); host.id = "app";
    document.body.replaceChildren(host);
    const app = new App(host, store, new LocalAccounts(new MemoryStore()), feedback);
    apps.push(app); app.start();
    expect(play).not.toHaveBeenCalledWith("collect");
    store.claimDailyGift(1_000_000_000);
    expect(play.mock.calls.filter(([cue])=>cue==="collect")).toHaveLength(1);
    store.update(p=>{p.mycel-=1; p.pheromone-=10;});
    expect(play.mock.calls.filter(([cue])=>cue==="collect")).toHaveLength(1);
    app.destroy(); apps.splice(apps.indexOf(app),1);
    store.update(p=>{p.pheromone+=10;});
    expect(play.mock.calls.filter(([cue])=>cue==="collect")).toHaveLength(1);
  });

  it("keeps something to be told until nothing is in its way, and says it once", async () => {
    const store = new ProfileStore(new MemoryStore());
    store.update(p => { p.tourSeen = TOUR_VERSION; p.guardSeen = true; });
    const host = document.createElement("div"); host.id = "app";
    document.body.replaceChildren(host);
    const app = new App(host, store, new LocalAccounts(new MemoryStore()), new SilentFeedback());
    apps.push(app); app.start();
    const inside = app as unknown as { tell(title: string): void; show(id: string): void; overlay: HTMLElement | null };
    const said = (): string[] => Array.from(host.querySelectorAll(".sheet h2"), (h) => h.textContent ?? "");
    inside.overlay = host.appendChild(document.createElement("div"));
    inside.tell("Connection lost");
    expect(said()).toEqual([]);
    inside.show("home");
    await Promise.resolve();
    expect(said()).toEqual(["Connection lost"]);
    inside.show("settings");
    await Promise.resolve();
    expect(said()).toEqual([]);
  });
});
