/**
 * EVERY PHONE, THE SAME GAME.
 *
 * The app is a fixed design scaled to the frame — the Unity "scale with screen size"
 * idea, written in CSS: one unit (`--u`) is the frame's width over the design's 360, and
 * what is drawn in that unit keeps its proportions from a 320-wide phone to a 430. What
 * is NOT in that unit has to be checked, because that is where a line of text runs out of
 * its box on one phone and not another.
 *
 * jsdom computes no layout, so nothing here can measure a pixel. What it holds is the
 * MECHANISM — the rules that make the layout answer the frame — and each one carries the
 * browser measurement that put it there. The measuring itself is `tools/responsive.cjs`,
 * which drives the built app through ten phone sizes in headless Chromium and reports
 * overflow, clipped text, overlapping text and undersized touch targets; it is run by
 * hand against a preview build, because CI has no browser.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CHAMBERS } from "../../platform";

const sheet = (name: string): string => readFileSync(resolve(__dirname, "..", name), "utf8");
const skin = sheet("skin.css");
const anthill = sheet("anthill.css");
/**
 * Every block written for this exact selector, joined — `:root` and `.menudraw` are each
 * declared more than once in this sheet (the legacy block, then the design's), and a
 * reader that stopped at the first one would be asking about whichever came first.
 * Comments are stripped, so a rule quoted in a note is never mistaken for the rule.
 */
const rule = (css: string, selector: string): string => {
  const bodies: string[] = [];
  const needle = `\n${selector} {`;
  for (let at = css.indexOf(needle); at >= 0; at = css.indexOf(needle, at + 1)) {
    bodies.push(css.slice(at + needle.length, css.indexOf("}", at)));
  }
  return bodies.join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
};

describe("the frame scales the design", () => {
  /*
   * ONE UNIT FOR THE WHOLE SCREEN. 360 is the design's frame, so `--u` is 0.89 on a 320
   * phone and 1.19 on a 430 — and it stops at 1.2, because past a phone the point is a
   * wider column, not bigger furniture.
   */
  it("derives its unit from the frame, with a floor and a ceiling", () => {
    expect(rule(skin, ":root")).toMatch(
      /--u:\s*clamp\(\s*\.?\d+px,\s*calc\(var\(--frame-width\)\s*\/\s*360\),\s*[\d.]+px\)/);
  });

  /*
   * HOME'S BUTTON AND HOME'S PICTURE MOVE TOGETHER — asked for directly: "we need to
   * gradually shrink the gap between play button and bottom navigation menu by pulling
   * play button down... we need to pull the background image gradually down as well so
   * the first and lowest anthill always sits right above play button."
   *
   * The gap is the SMALLER of the design's inset and a share of the height, so a tall
   * phone keeps the inset and a short one gives the picture the difference. Measured,
   * PLAY's foot to the tray: 20 at 320x568, 24 at 375x667, 29 at 390x844, 32 at 430x932.
   */
  it("pulls PLAY down on a short screen", () => {
    expect(rule(skin, ":root"))
      .toMatch(/--home-play-foot:\s*min\(calc\(28 \* var\(--u\)\), calc\([\d.]+ \* var\(--game-vh\)\)\)/);
    expect(rule(skin, "#home .homeplay"), "the row stopped reading the token")
      .toMatch(/margin-bottom:\s*var\(--home-play-foot\)/);
  });

  /*
   * ...AND THE ARTWORK FOLLOWS IT. The picture is width-scaled, so its lowest mound sits
   * a fixed share of the WIDTH above the artwork's foot; PLAY's top is set by the tray,
   * the button and the gap, none of which scale that way. The drop is what reconciles
   * them, and it is never negative.
   *
   * Measured in Chromium, mound crater to PLAY's top: 0.169 of the width at 320, 0.169 at
   * 360, 0.168 at 375, 0.169 at 390, 0.167 at 412, 0.167 at 430 — the same reading on
   * every phone, which is the whole of this.
   */
  it("drops the artwork by whatever keeps the lowest mound above PLAY", () => {
    const home = rule(skin, "#home");
    expect(home, "the drop is gone").toMatch(/--home-art-drop:\s*max\(0px,/);
    for (const token of ["--nav-space", "--home-play-foot", "--primary-action-height",
      "--home-art-anchor", "--home-art-clear", "--frame-width"]) {
      expect(home, `the drop stopped reading ${token}`).toContain(token);
    }
    expect(home, "the artwork is pinned again rather than dropped")
      .toMatch(/background-position:\s*center calc\(100% \+ var\(--home-art-drop\)\)/);
  });
});

describe("every control is a thumb wide", () => {
  /*
   * 44px IS THE FLOOR, and this app has two ways of reaching it: the box itself, or an
   * invisible one centred on a mark that the design draws smaller. Both are here because
   * both are needed — a drawer row can simply be taller, where the top bar's stepper and
   * the colony banner are drawn at a size the design chose.
   *
   * Measured before the fix, at 320x568: drawer rows 21px, the trade pill 34, the name
   * field 30, the surrender pill 32, the road's back arrow 43, the Support links 42.
   */
  it("holds the floor on every control that was under it", () => {
    /*
     * THE DRAWER'S ROW IS THE ONE THAT SCALES INSTEAD. Taking the larger of the design
     * and the floor made a 320 phone's rows a third taller than everything beside them
     * ("the button size is too large. Should be the same ratio"), so the row is the
     * floor's own size ON THE WIDEST PHONE written in units — 44 ÷ 1.19 — which leaves
     * the big screen exactly as it was and keeps every smaller one in proportion. 33px
     * at 320, with the drawer's gap around it.
     */
    expect(rule(skin, ".menudraw .menuitem"))
      .toMatch(/height:\s*calc\(37 \* var\(--u\)\)/);
    // ...AND THE ROW DOES NOT GIVE: the drawer is a capped flex column, so without this
    // the nine rows shrink to fit it — measured at 30px each, under the floor above.
    expect(rule(skin, ".menudraw .menuitem"), "the rows can shrink out of the floor again")
      .toMatch(/flex:\s*none/);
    expect(rule(skin, ".hatchtrade")).toMatch(/min-height:\s*var\(--tap\)/);
    expect(rule(skin, ".setname")).toMatch(/min-height:\s*var\(--tap\)/);
    expect(rule(skin, ".match .brow .btn.surr")).toMatch(/min-height:\s*var\(--tap\)/);
    expect(rule(skin, "#achievements > .rd-back")).toMatch(/min-width:\s*var\(--tap\)/);
    expect(skin).toMatch(/\.spfact-link \{ min-height: var\(--tap\); \}/);
  });

  /** The marks the design draws small carry their target on an invisible box. */
  it("gives a small mark a target larger than itself", () => {
    for (const selector of ["#colonyHero.colhero::after", "#home #granaryPill.granpill::after",
      ".tn-plus::after"]) {
      const slop = rule(skin, selector);
      expect(slop, `${selector} is not a hit area`).toMatch(/position:\s*absolute/);
      expect(slop, `${selector} does not reach the floor`).toMatch(/var\(--tap\)/);
    }
    /*
     * ...AND NOTHING CLIPS IT. The granary pill clipped its own overflow, which cut that
     * invisible box back to the 27px chip — silently, because what was clipped cannot be
     * seen. The clipping belongs to the line of text inside it.
     */
    expect(rule(skin, "#home .granpill,\n#home #granaryPill.granpill"),
      "the pill clips its own hit area again").not.toMatch(/overflow:\s*hidden/);
    expect(rule(skin, "#home .gp-l")).toMatch(/overflow:\s*hidden/);
  });

  /*
   * THE DRAWER ENDS WHERE THE SCREEN DOES. It opens 158 units below the frame's top
   * inset, and its cap counted only the inset — so on a 320x568 phone the box ran 114px
   * past the glass with its last three entries unreachable and nothing to scroll.
   */
  it("caps the drawer at the room left below where it starts", () => {
    const cap = rule(skin, ".menudraw");
    expect(cap).toMatch(/max-height:\s*calc\(/);
    expect(cap, "the cap forgot where the drawer starts").toContain("--menu-top");
    expect(cap, "nothing to fall back on off home").toContain("158 * var(--u)");
    expect(cap).toContain("--home-top");
    expect(cap).toContain("--safe-bottom");
  });
});

describe("nothing is cut off", () => {
  /*
   * THE ANTHILL'S STAT STRIP IS THE TIGHTEST ROW IN THE APP: a mark, two figures, a name
   * and a price on one line, inside a card that is 270px wide on a 320 phone. At the
   * design's fixed sizes the name was ellipsed — "Base defence" came out "Base defe…" —
   * so every part of the row rides `--u` and shrinks with the frame instead.
   */
  it("sizes the anthill's stat row off the frame, not off fixed pixels", () => {
    for (const selector of ["#app #anthill .hz-gain-ic", "#app #anthill .hz-gain-v",
      "#app #anthill .hz-gain-up", "#app #anthill .hz-gain-k", "#app #anthill .hz-gain"]) {
      expect(rule(anthill, selector), `${selector} does not answer the frame`)
        .toMatch(/clamp\([^)]*var\(--u\)|var\(--fs-/);
    }
  });

  /*
   * ...AND THE NAMES ARE SHORT, which is the other half of it. A 320 phone leaves about
   * fifty pixels for the name of a stat, and the mark beside it is already saying what
   * kind of thing it is — so "Base defence" is "Defence" and the shield says the rest.
   * Twelve characters is what fits with the widest figures beside it ("−7.5% −2.5%").
   */
  it("keeps every stat's name short enough for the narrowest phone", () => {
    for (const chamber of CHAMBERS) {
      expect(chamber.gain.label.length, `${chamber.id}: "${chamber.gain.label}" is too long`)
        .toBeLessThanOrEqual(12);
    }
  });

  /*
   * THE PURSE IS A NUMBER, and a number that has been ellipsed is a lie: "48,210" showing
   * as "48,21…" is a figure nobody can act on. Measured at 412, 414 and 430 wide, where
   * the design's 16 units of type ran two pixels past the chip.
   */
  it("fits a five-figure purse in the top bar's chip", () => {
    expect(rule(skin, "#home .tn-coin .tn-num"))
      .toMatch(/font-size:\s*var\(--fs-title\)/);
    // "Honey should take the same width in that top bar as the other resources."
    expect(rule(skin, "#home .tn-coin")).toMatch(/flex:\s*1 1 0;/);
  });

  /** "Overall I think this whole screen is huge… should be 4 that can fit." */
  it("fits four checkpoints of the Colony Road, and the two chapter bars among them, on a phone", () => {
    const road = rule(skin, "#achievements");
    const n = (name: string, unit: string): number =>
      Number(new RegExp(`${name}: calc\\(([\\d.]+) \\* var\\(${unit}\\)\\)`).exec(road)?.[1]);
    const tall = (4 * n("--rd-row", "--rd-u") + 2 * n("--rd-gate", "--rd-u")) * n("--rd-u", "--u");
    expect(tall).toBeGreaterThan(600);
    expect(tall, "in the design's 360 by 800").toBeLessThan(760);
  });
});
