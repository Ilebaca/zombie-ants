/**
 * A SCREEN CHANGES ONLY WHERE SOMETHING ON IT CHANGED (ui/patch.ts).
 *
 * A tap used to throw the whole screen away and build another, which loaded every picture again,
 * started every animation from its beginning and lost the scroll: "it feels like it loads a new
 * screen". What is held here is that what is still wanted is the SAME node afterwards, and that it
 * is right: what it says, what it does, and nothing of somebody else's taken off it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore, ProfileStore, TOUR_VERSION, weekendAt } from "../../platform";
import { App } from "../app";
import { ANSWER_MS, answer, el } from "../chrome";
import { drawAgain, drawWith, live, redraw } from "../patch";
import { buildAnthill } from "../anthill";
import { buildAntarium } from "../antarium";
import { buildAvatarPicker } from "../avatarpicker";
import { buildDaily } from "../daily";
import { buildHatch } from "../hatch";
import { buildNews } from "../news";
import { buildProfile } from "../profile";
import { buildShop } from "../shop";
import { buildSpeciesPage } from "../species";
import { buildSupport } from "../support";
import { buildWeekend } from "../weekend";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); });

const img = (src: string, cls = "p"): HTMLImageElement => {
  const one = el("img", cls);
  one.src = src;
  return one;
};

/** The very same nodes. `toEqual` takes one that only looks like another for it. */
const same = (now: ArrayLike<Node>, was: ArrayLike<Node | null | undefined>): boolean =>
  now.length === was.length && Array.from(now).every((node, i) => node === was[i]);

describe("redraw", () => {
  it("keeps every node that is still wanted, and gives it only what is new about it", () => {
    const root = el("div");
    const draw = (n: number): void => redraw(root, (page) => {
      const row = el("button", n > 1 ? "row on" : "row cold");
      row.title = String(n);
      if (n === 1) row.disabled = true;
      row.style.setProperty("--n", String(n));
      row.append(img("a.webp"), el("b", undefined, String(n)));
      page.append(row, el("p", "foot", "same"));
    });
    draw(1);
    const was = Array.from(root.querySelectorAll("*"));
    draw(2);
    expect(same(root.querySelectorAll("*"), was), "something was made again").toBe(true);
    const row = root.querySelector("button")!;
    expect([row.className, row.title, row.disabled, row.style.getPropertyValue("--n"), row.textContent])
      .toEqual(["row on", "2", false, "2", "2"]);
  });

  it("does what the last drawing says it does", () => {
    const root = el("div"), did: number[] = [];
    const draw = (n: number, press = true): void => redraw(root, (page) => {
      const b = el("button", "b");
      if (press) b.onclick = () => did.push(n);
      page.appendChild(b);
    });
    draw(1); draw(2);
    root.querySelector("button")!.click();
    draw(3, false);
    root.querySelector("button")!.click();
    expect(did).toEqual([2]);
  });

  it("takes out what is gone, puts in what is new, and moves nothing else", () => {
    const root = el("div");
    const draw = (ids: string[]): void => redraw(root, (page) => {
      for (const id of ids) { const one = el("i", "one", id); one.dataset.key = id; page.appendChild(one); }
    });
    draw(["a", "b", "c"]);
    const [a, b, c] = Array.from(root.children);
    const put = vi.spyOn(root, "insertBefore");
    draw(["a", "x", "c"]);
    expect(root.textContent).toBe("axc");
    expect(same([root.children[0]!, root.children[2]!], [a, c])).toBe(true);
    expect(same(put.mock.calls.map(([node]) => node), [root.children[1]]), "what was in its place was moved").toBe(true);
    expect(b!.isConnected).toBe(false);
    draw(["c", "a"]);
    expect(same(root.children, [c, a])).toBe(true);
  });

  /** A popup hung on it, a class that runs an animation, a style that places it. */
  it("leaves alone what somebody else put there", () => {
    const root = el("div");
    const draw = (cls: string, text = "x"): void => redraw(root, (page) => { page.appendChild(el("div", cls, text)); });
    draw("box a");
    const box = root.firstElementChild as HTMLElement, mark = el("i", "flash"), popup = el("div", "popup");
    box.classList.add("moving");
    box.style.setProperty("--share", "1");
    box.appendChild(mark);
    root.prepend(popup);
    draw("box b", "y");
    expect(box.className).toBe("box moving b");
    expect(box.style.getPropertyValue("--share")).toBe("1");
    expect(mark.parentElement === box).toBe(true);
    expect(same(root.children, [popup, box]), "it was moved past the popup").toBe(true);
    expect(box.textContent).toBe("y");
  });

  it("goes on from what somebody put in the place of all of it", () => {
    const root = el("div");
    const draw = (text: string): void => redraw(root, (page) => {
      const box = el("div", "box");
      box.appendChild(el("b", undefined, text));
      page.appendChild(box);
    });
    draw("one");
    root.querySelector(".box")!.replaceChildren(el("b", undefined, "theirs"));
    draw("two");
    expect(root.textContent, "both of them are there").toBe("two");
  });

  it("carries a picture over into a block that had to be a new one", () => {
    const root = el("div");
    const draw = (tag: "button" | "div"): void => redraw(root, (page) => {
      const tile = el(tag, "tile"), other = el("div", "other");
      tile.append(img(`${tag}.webp`, "own"), img("quest.webp", tag));
      page.append(tile, other);
    });
    draw("button");
    const [own, quest] = Array.from(root.querySelectorAll("img"));
    draw("div");
    expect(root.querySelector(".tile")!.tagName).toBe("DIV");
    expect(root.querySelectorAll("img")[1], "it was loaded again").toBe(quest);
    expect(quest!.className).toBe("div");
    expect(root.querySelectorAll("img")[0]).not.toBe(own);
    // And it is known to be there: the next drawing neither loses it nor doubles it.
    draw("div");
    expect(Array.from(root.querySelectorAll("img"))[1]).toBe(quest);
    expect(root.querySelectorAll("img")).toHaveLength(2);
  });

  it("finds the node on the screen for one a handler is holding", () => {
    const root = el("div"), held: HTMLElement[] = [];
    const draw = (): void => redraw(root, (page) => { held.push(page.appendChild(el("b", "x"))); });
    draw(); draw(); draw();
    expect(same(held.map(live), [held[0], held[0], held[0]])).toBe(true);
    expect(root.firstChild === held[0]).toBe(true);
  });

  it("keeps what is typed, where it is being typed", () => {
    const root = el("div");
    document.body.appendChild(root);
    const draw = (hint: string): void => redraw(root, (page) => {
      const field = el("input", "f"), long = el("textarea", "t");
      field.placeholder = hint;
      page.append(field, long);
    });
    draw("a");
    const field = root.querySelector("input")!, long = root.querySelector("textarea")!;
    field.value = "Ant"; long.value = "a long one";
    field.focus();
    draw("b");
    expect([field.value, field.placeholder, long.value]).toEqual(["Ant", "b", "a long one"]);
    expect(document.activeElement).toBe(field);
  });

  /** What is painted on a canvas cannot be compared, and the new one is painted already. */
  it("puts a new canvas in every time", () => {
    const root = el("div");
    const draw = (): void => redraw(root, (page) => { page.appendChild(el("canvas", "c")); });
    draw();
    const was = root.firstChild;
    draw();
    expect(root.children).toHaveLength(1);
    expect(root.firstChild).not.toBe(was);
  });

  it("lets a button finish what it is saying, and then it is what it was drawn as meanwhile", () => {
    vi.useFakeTimers();
    const root = el("div");
    const draw = (text: string): void => redraw(root, (page) => { page.appendChild(el("button", "b", text)); });
    draw("Send");
    const b = root.querySelector("button")!;
    answer(b, "Saved");
    draw("Send again");
    expect(root.textContent).toBe("Saved");
    vi.advanceTimersByTime(ANSWER_MS);
    expect(root.textContent).toBe("Send again");
  });

  it("has a part that draws itself do that where it stands, with what it was in the middle of", () => {
    const root = el("div"), pages: HTMLElement[] = [];
    const part = (): HTMLElement => {
      const box = el("div", "part");
      let n = 0;
      drawWith(box, () => redraw(box, (page) => { pages.push(page); page.appendChild(el("b", undefined, String(++n))); }));
      return box;
    };
    const draw = (): void => redraw(root, (page) => { page.appendChild(part()); });
    draw();
    const box = root.firstChild;
    draw();
    expect(root.firstChild).toBe(box);
    expect(root.textContent, "it began again").toBe("2");
    // Of a part that was drawn and not needed, and a drawing inside that: two steps to what is there.
    expect(same(pages.map(live), pages.map(() => box))).toBe(true);
    expect(drawAgain(root), "it never said how").toBe(false);
  });
});

/** ...and through the real screens: nothing but what a press is about is made again. */
describe("the screens", () => {
  const store = (): ProfileStore => {
    const s = new ProfileStore(new MemoryStore());
    s.update((p) => { p.mycel = 100_000; p.pheromone = 100_000; p.colony = 2_000_000; p.larva = 40; });
    return s;
  };
  const gateway = { live: false, buy: () => Promise.resolve({ ok: false, note: "" }) };
  const SCREENS: Record<string, { open: (s: ProfileStore) => HTMLElement; press: string; fresh?: number }> = {
    antarium: { open: (s) => buildAntarium(s, { onOpenSpecies: () => {} }), press: '[data-ant="leafcutter"]' },
    anthill: { open: (s) => buildAnthill(s), press: '[data-chamber="royal"] .buybtn' },
    "an ant": { open: (s) => buildSpeciesPage(s, { species: "fire", onBack: () => {} }), press: "#spgUpgrade" },
    avatars: { open: (s) => buildAvatarPicker(s, { onBack: () => {} }), press: ".av-t:not(.off):not(.on)" },
    hatch: { open: (s) => buildHatch(s, { onBack: () => {}, onBuyLarva: () => {}, onInventory: () => {} }), press: "#hatchTrade" },
    shop: { open: (s) => buildShop(s, gateway as never), press: ".is-gift .buybar" },
    support: { open: (s) => buildSupport(s, { send: () => {} } as never, () => {}), press: ".spqhead" },
    news: { open: (s) => buildNews(s, () => {}), press: ".newscard:nth-child(2) .newshead" },
  };

  it.each(Object.keys(SCREENS))("%s: a tap loads no picture again and keeps the scroll", (name) => {
    const { open, press } = SCREENS[name]!;
    const s = store(), root = open(s);
    document.body.appendChild(root);
    const before = JSON.stringify(s.get()), html = root.innerHTML;
    const pictures = Array.from(root.querySelectorAll("img")), all = root.querySelectorAll("*").length;
    const scroller = root.querySelector<HTMLElement>(".screenbody > *") ?? root;
    scroller.scrollTop = 240;
    const nodes = new Set(Array.from(root.querySelectorAll("*")));
    root.querySelector<HTMLElement>(press)!.click();
    expect(JSON.stringify(s.get()) !== before || root.innerHTML !== html, "nothing happened").toBe(true);
    expect(pictures.filter((p) => !p.isConnected), "pictures were thrown away").toEqual([]);
    expect(scroller.isConnected && scroller.scrollTop).toBe(240);
    const made = Array.from(root.querySelectorAll("*")).filter((n) => !nodes.has(n) && !(n instanceof HTMLCanvasElement));
    expect(made.length, "most of the screen was made again").toBeLessThan(all / 10);
  });

  it("goes round every tab and back without loading a picture again", () => {
    const host = el("div");
    host.id = "app";
    document.body.appendChild(host);
    const s = store();
    s.update((p) => { p.tourSeen = TOUR_VERSION; });
    const app = new App(host, s);
    app.start();
    const tabs = Array.from(host.querySelectorAll<HTMLElement>("[data-nav]"));
    expect(tabs).toHaveLength(5);
    const pictures = Array.from(host.querySelectorAll<HTMLImageElement>(".deck .screen img"));
    expect(new Set(pictures.map((p) => p.closest(".screen")!.id)).size, "a tab has no pictures to lose").toBe(5);
    for (const tab of [...tabs, ...tabs]) tab.click();
    expect(pictures.filter((p) => !p.isConnected).map((p) => `${p.closest(".screen")?.id} ${p.className}`)).toEqual([]);
    app.destroy();
  });

  it("keeps the picture of a challenge that stops being a button once it is claimed", () => {
    const s = store();
    s.dailyQuests();
    s.update((p) => { for (const q of p.quests) q.progress = 1e9; });
    const root = buildDaily(s, () => {}, () => {});
    document.body.appendChild(root);
    const pictures = Array.from(root.querySelectorAll("img"));
    const tile = root.querySelector<HTMLElement>("button.dqc")!, { quest } = tile.dataset;
    tile.click();
    const now = root.querySelector(`[data-quest="${quest}"]`)!;
    expect(now.tagName).toBe("DIV");
    expect(now.classList.contains("done")).toBe(true);
    const head = now.querySelector(".dqc-head img");
    expect(pictures.some((one) => one === head), "its picture was loaded again").toBe(true);
  });

  it("does not claim a level or a weekend twice from a row that has moved up", () => {
    const s = store();
    s.update((p) => { p.xp = 50_000; });
    const root = buildProfile(s, {} as never);
    document.body.appendChild(root);
    const first = s.unclaimedLevels().length;
    expect(first).toBeGreaterThan(2);
    root.querySelector<HTMLElement>(".claimchip")!.click();
    root.querySelector<HTMLElement>(".claimchip")!.click();
    expect(s.unclaimedLevels()).toHaveLength(first - 2);
    expect(root.querySelectorAll(".claimchip")).toHaveLength(first - 2);
    expect(buildWeekend(s, { onBack: () => {}, onPlay: () => {} }).querySelector("h2")?.textContent).toBe(weekendAt().name);
  });
});
