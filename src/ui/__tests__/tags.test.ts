/**
 * A TAG ARRIVES AND LEAVES, AND IT LEAVES THE MOMENT IT IS NO LONGER TRUE.
 *
 * Two faults, asked about together: "when it collected them it is still there until I
 * change the screen. That should not happen. Also it should have appear and disappear
 * animation. It should grow smoothly from center and shrink the same way."
 *
 * jsdom runs no animations, so the growing and the shrinking can only be read out of
 * the stylesheet. What CAN be exercised here is the half that is code: a badge taken
 * off stays on the page for the length of its exit and then goes, a badge already
 * standing is left alone by a repaint, and every write to the save tells the shell to
 * look again.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { TAG_OUT_MS, dropTag, el, setTag, upTag } from "../chrome";
import { ProfileStore } from "../../platform";
import { MemoryStore } from "../../platform";

const skin = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
const block = (sel: string): string => {
  const at = skin.indexOf(`\n${sel} {`);
  return at < 0 ? "" : skin.slice(at, skin.indexOf("\n}", at));
};

describe("a tag grows in and shrinks out", () => {
  it("pops in on the scale property, so the juggle keeps the transform", () => {
    const rule = block(".newtag");
    expect(rule, "nothing brings the badge in").toMatch(/animation:[^;]*tag-in/);
    expect(rule, "the juggle was dropped").toMatch(/newtag-juggle/);
    expect(skin).toMatch(/@keyframes tag-in \{ from \{ scale: 0; \}/);
  });

  it("grows from the middle of itself", () => {
    expect(block(".newtag")).toMatch(/transform-origin:\s*50% 50%/);
  });

  it("shrinks away again", () => {
    const out = block(".newtag.tagout");
    expect(out, "nothing takes the badge out").toMatch(/animation:[^;]*tag-out/);
    expect(skin).toMatch(/@keyframes tag-out \{ from \{ scale: 1; \} to \{ scale: 0; \}/);
  });

  it("still goes when the phone asks for no motion", () => {
    const reduced = skin.slice(skin.indexOf(".newtag { animation: none; }"));
    expect(reduced.slice(0, 400), "a still badge would never leave")
      .toMatch(/\.newtag\.tagout \{ animation: tag-fade/);
  });
});

describe("taking a tag off", () => {
  it("leaves it on the page for the length of the exit, then removes it", () => {
    vi.useFakeTimers();
    try {
      const host = el("div", "host");
      host.appendChild(upTag());
      dropTag(host.querySelector(".uptag"));
      expect(host.querySelector(".uptag"), "it went without animating").not.toBeNull();
      expect(host.querySelector(".uptag")?.classList.contains("tagout")).toBe(true);
      vi.advanceTimersByTime(TAG_OUT_MS + 61);
      expect(host.querySelector(".uptag"), "it never left").toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does nothing to a tag already on its way out", () => {
    const host = el("div", "host");
    host.appendChild(upTag());
    const tag = host.querySelector<HTMLElement>(".uptag");
    dropTag(tag);
    const spy = vi.spyOn(tag as HTMLElement, "addEventListener");
    dropTag(tag);
    expect(spy, "the exit was restarted").not.toHaveBeenCalled();
  });
});

describe("setting a tag", () => {
  it("leaves the one already standing there alone", () => {
    const host = el("div", "host");
    setTag(host, ".uptag", true, upTag);
    const first = host.querySelector(".uptag");
    setTag(host, ".uptag", true, upTag);
    expect(host.querySelectorAll(".uptag").length).toBe(1);
    expect(host.querySelector(".uptag"), "the badge popped in again on a repaint")
      .toBe(first);
  });

  it("takes it off through the exit rather than ripping it out", () => {
    const host = el("div", "host");
    setTag(host, ".uptag", true, upTag);
    setTag(host, ".uptag", false, upTag);
    expect(host.querySelector(".uptag")?.classList.contains("tagout")).toBe(true);
  });

  it("replaces one that is leaving when the reason comes back", () => {
    const host = el("div", "host");
    setTag(host, ".uptag", true, upTag);
    setTag(host, ".uptag", false, upTag);
    setTag(host, ".uptag", true, upTag);
    const tags = host.querySelectorAll(".uptag");
    expect(tags.length, "two badges in one corner").toBe(1);
    expect(tags[0]?.classList.contains("tagout")).toBe(false);
  });
});

describe("the save says when to look again", () => {
  it("tells its listeners on every write", () => {
    const store = new ProfileStore(new MemoryStore());
    let seen = 0;
    const off = store.onChange(() => { seen += 1; });
    store.update((p) => { p.mycel += 1; });
    expect(seen, "a write nobody heard about").toBe(1);
    off();
    store.update((p) => { p.mycel += 1; });
    expect(seen, "it kept talking after it was let go").toBe(1);
  });
});

/**
 * THREE ROWS OF TRAITS, AND A BAR FOR THE REST.
 *
 * "When showing traits in popup in anthill and antarium it should show 3 row and have
 * scroll for the rest. So fixed hight for only 3 row. Then clean simple scroll bar only
 * that on the side."
 *
 * The height itself is measured in the browser (`ui/trait-popovers.ts`) because a row is
 * a square column of a five-column `1fr` grid and no stylesheet can name it. What the
 * sheet owns is the bar, and that is what is read here.
 */
describe("the trait picker's scrollbar", () => {
  const traits = readFileSync(resolve(__dirname, "..", "traits.css"), "utf8");
  const whole = traits.slice(traits.indexOf("#app .trait-picker-grid {"));
  /** The rule itself, without the ::-webkit- rules that follow it. */
  const grid = whole.slice(0, whole.indexOf("\n}") + 2);

  it("scrolls rather than growing", () => {
    expect(grid).toMatch(/overflow-y:\s*auto/);
    expect(grid, "a flick inside it would scroll the screen behind")
      .toMatch(/overscroll-behavior:\s*contain/);
  });

  it("wears a thin bar and nothing else", () => {
    expect(grid).toMatch(/scrollbar-width:\s*thin/);
    expect(whole).toMatch(/::-webkit-scrollbar \{ width: 6px; \}/);
    expect(whole, "the track is furniture the design does not have")
      .toMatch(/::-webkit-scrollbar-track \{ background: transparent; \}/);
  });

  it("keeps the last column clear of it", () => {
    expect(grid).toMatch(/scrollbar-gutter:\s*stable/);
  });
});
