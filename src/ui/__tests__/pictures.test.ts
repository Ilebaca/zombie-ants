/**
 * WHAT COMES UP COMES UP WHOLE (ui/pictures.ts), and a page that is waited for is a page nothing
 * else is taken down for. A test has no pictures to open, so here one is given that takes as long
 * to as the test says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { App } from "../app";
import { el } from "../chrome";
import { WAIT_MS, warm, whenDrawn } from "../pictures";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

const proto = HTMLImageElement.prototype;
let opened: (() => void)[] = [];
let asked: string[] = [];

beforeEach(() => {
  document.body.replaceChildren();
  opened = []; asked = [];
  vi.useFakeTimers();
  vi.spyOn(proto, "complete", "get").mockReturnValue(false);
  proto.decode = function (this: HTMLImageElement) {
    asked.push(this.src);
    return new Promise<void>((done) => { opened.push(done); });
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (proto as { decode?: unknown }).decode;
});

const page = (...srcs: string[]): HTMLElement => {
  const root = el("div");
  for (const src of srcs) { const one = el("img"); one.src = src; root.appendChild(one); }
  return root;
};

describe("waiting for pictures", () => {
  it("waits for every one of them, and then goes once", async () => {
    const go = vi.fn();
    whenDrawn(page("a.webp", "b.webp"), go);
    opened[0]!();
    await vi.advanceTimersByTimeAsync(10);
    expect(go).not.toHaveBeenCalled();
    opened[1]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(go).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(WAIT_MS * 2);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("does not hold anybody up for one that never comes", () => {
    const go = vi.fn();
    whenDrawn(page("a.webp"), go);
    vi.advanceTimersByTime(WAIT_MS - 1);
    expect(go).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("goes at once when there is nothing to wait for", () => {
    const go = vi.fn(), later = page("a.webp");
    later.querySelector("img")!.setAttribute("loading", "lazy");
    Object.defineProperty(later.querySelector("img")!, "loading", { value: "lazy" });
    whenDrawn(page(), go);
    whenDrawn(later, go);
    vi.spyOn(proto, "complete", "get").mockReturnValue(true);
    whenDrawn(page("a.webp"), go);
    expect(go).toHaveBeenCalledTimes(3);
  });

  it("does not go at all once it has been called off", async () => {
    const go = vi.fn();
    whenDrawn(page("a.webp"), go)();
    opened[0]!();
    await vi.advanceTimersByTimeAsync(WAIT_MS * 2);
    expect(go).not.toHaveBeenCalled();
  });

  it("opens one ahead of time once, for as long as it is one of the last", () => {
    warm(["x1.webp", null, undefined, "x1.webp"]);
    warm(["x1.webp"]);
    expect(asked).toHaveLength(1);
    warm(Array.from({ length: 12 }, (_, i) => `y${i}.webp`));
    warm(["x1.webp"]);
    expect(asked.filter((src) => src.endsWith("x1.webp")), "it is held for ever").toHaveLength(2);
  });
});

describe("a page on its way in", () => {
  const open = (): { host: HTMLElement; app: App } => {
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const profile = new ProfileStore(new MemoryStore());
    profile.update((p) => { p.tourSeen = TOUR_VERSION; });
    const app = new App(host, profile);
    app.start();
    host.querySelector<HTMLButtonElement>("[data-nav='antarium']")!.click();
    return { host, app };
  };
  const deckUp = (host: HTMLElement): boolean => !host.querySelector(".deck")!.classList.contains("hidden");

  it("leaves what is there until its pictures are open, and then takes its place", () => {
    const { host, app } = open();
    host.querySelector<HTMLButtonElement>("#antCTA")!.click();
    const ant = host.querySelector<HTMLElement>("#antup")!;
    expect(ant.classList.contains("arriving")).toBe(true);
    expect(deckUp(host), "there is nothing on the screen").toBe(true);
    vi.advanceTimersByTime(WAIT_MS);
    expect(ant.classList.contains("arriving")).toBe(false);
    expect(ant.classList.contains("hidden")).toBe(false);
    expect(deckUp(host)).toBe(false);
    app.destroy();
  });

  it("does not turn up after the player has gone somewhere else", () => {
    const { host, app } = open();
    host.querySelector<HTMLButtonElement>("#antCTA")!.click();
    host.querySelector<HTMLButtonElement>("[data-nav='shop']")!.click();
    vi.advanceTimersByTime(WAIT_MS * 4);
    expect(deckUp(host)).toBe(true);
    expect(host.querySelector("#antup")!.classList.contains("hidden")).toBe(true);
    expect(host.querySelector(".arriving")).toBeNull();
    app.destroy();
  });
});
