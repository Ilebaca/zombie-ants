/**
 * THE RESULT CARD.
 *
 * The screen every match ends on, and it had no test. What it has to get right is not
 * layout but honesty: it reports what the match actually paid, and a defeat has to read as
 * one. A card that prints "+8" after a loss is worse than a card that prints nothing.
 *
 * It builds an overlay and returns it — it does not mount itself or decide what its buttons
 * do — so the whole thing is reachable without a running app.
 */
import { describe, expect, it } from "vitest";
import { SPECIES } from "../../engine";
import { compact } from "../../platform";
import { buildResultCard } from "../result";
import type { Recap } from "../result";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

const recap = (over: Partial<Recap> = {}): Recap => ({
  turns: 24,
  played: 187_000,
  youArmy: 41,
  species: "fire",
  xpGained: 90,
  colony: 24_305,
  colonyDelta: 305,
  mycel: 25,
  larva: null,
  leveledTo: null,
  ranked: null, weekendWins: null,
  reason: null,
  ...over,
});

const card = (won: boolean, over: Partial<Recap> = {}): HTMLElement => {
  const ov = buildResultCard(won ? "you" : "ai", recap(over), {
    onAgain: () => {}, onChangeColony: () => {}, onHome: () => {},
  });
  document.body.replaceChildren(ov);
  return ov;
};

describe("a ranked one", () => {
  const line = (from: number, to: number): string => card(to > from, { ranked: { from, to } }).querySelector("#overRanked")!.textContent!;
  it("says the points and the rank, and when it changed", () => {
    expect(line(1400, 1480)).toBe("Gold I+80 · 1,480");
    expect(line(1600, 1680)).toBe("Up to Gold II+80 · 1,680");
    expect(line(1660, 1622)).toBe("Down to Gold I−38 · 1,622");
    expect(card(true, { ranked: { from: 0, to: 80 } }).querySelector("#overRewards")!.children).toHaveLength(2);
  });
});

describe("what happened", () => {
  it("names the outcome", () => {
    expect(card(true).querySelector("#overTitle")?.textContent).toBe("Victory");
    expect(card(false).querySelector("#overTitle")?.textContent).toBe("Defeat");
  });

  /*
   * A MATCH IS A MATCH NOW. The scripted ladder is gone (ui/daily.ts), so the card no
   * longer has a "Challenge complete / failed" state to name — and a day's objectives
   * are reported on their own list rather than on the card of whichever match happened
   * to finish one.
   */
  it("says nothing about a challenge, because there are none", () => {
    for (const won of [true, false]) {
      const sub = card(won).querySelector("#overSub")?.textContent ?? "";
      expect(sub, "the result card still talks about challenges").not.toMatch(/challenge/i);
      expect(card(won).querySelector("#overTitle")?.textContent)
        .toBe(won ? "Victory" : "Defeat");
    }
  });
});

describe("what it paid", () => {
  /** The colony leads: it is the number the whole match was played for (PROJECT_GUIDE.md §8a). */
  it("leads with the colony, and says what it is now", () => {
    const cells = Array.from(card(true).querySelectorAll("#overRewards .payout"));
    expect(cells[0]?.textContent).toContain(`+${compact(305)}`);
    expect(cells[0]?.textContent).toContain(`${compact(24_305)} troops`);
  });

  /**
   * A DEFEAT COSTS TROOPS, and the card has to say so. Printing a bare number after a loss
   * — or worse, a plus sign — is the card lying about the thing it exists to report.
   */
  it("marks a loss as a loss rather than printing a plus", () => {
    const lost = card(false, { colonyDelta: -110, colony: 24_000, mycel: 8, xpGained: 30 });
    const cell = lost.querySelector("#overRewards .payout");
    expect(cell?.className).toContain("down");
    expect(cell?.textContent).toContain(compact(110));
    expect(cell?.textContent).not.toContain("+");
  });

  it("reports the mycelium and the XP the match actually paid", () => {
    const text = card(true, { mycel: 25, xpGained: 90 }).querySelector("#overRewards")?.textContent;
    expect(text).toContain("+25");
    expect(text).toContain("+90");
  });

  // The one thing worth its own line: it is why the XP cell matters at all.
  it("calls out a level-up, and only when there was one", () => {
    expect(card(true, { leveledTo: 7 }).querySelector(".levelup")?.textContent)
      .toContain("Colony level 7");
    expect(card(true).querySelector(".levelup")).toBeNull();
  });
});

describe("what the match looked like", () => {
  it("reports the turns, the colony fielded, the army and the clock", () => {
    const facts = card(true).querySelector("#overRecap")?.textContent ?? "";
    expect(facts).toContain("24");
    expect(facts).toContain(SPECIES.fire.name.split(" ")[0]);
    expect(facts).toContain("41");
    expect(facts).toContain("3:07");
  });

  /**
   * NOT the enemy's army. By the time this card is up the finale has washed the whole board
   * in one colour, so a number for what they had is a number for something not there.
   */
  it("does not report an enemy army that is no longer on the board", () => {
    expect(card(true).querySelector("#overRecap")?.textContent?.toLowerCase())
      .not.toContain("enemy");
  });
});

describe("the buttons", () => {
  it("hands each press back to the shell, and nothing else", () => {
    const hit: string[] = [];
    const ov = buildResultCard("you", recap(), {
      onAgain: () => hit.push("again"),
      onChangeColony: () => hit.push("colony"),
      onHome: () => hit.push("home"),
    });
    ov.querySelector<HTMLButtonElement>("#again")?.click();
    ov.querySelector<HTMLButtonElement>("#reSpecies")?.click();
    ov.querySelector<HTMLButtonElement>("#overHome")?.click();
    expect(hit).toEqual(["again", "colony", "home"]);
  });

  // The card builds an overlay and returns it. It must not mount or dispose of itself —
  // the shell owns that, which is why it can be built in a test at all.
  it("mounts nothing by itself", () => {
    document.body.replaceChildren();
    buildResultCard("you", recap(), { onAgain: () => {}, onChangeColony: () => {}, onHome: () => {} });
    expect(document.body.children.length).toBe(0);
  });

  /**
   * A win pays one lucky hatch, and that is a door opening rather than a number going up
   * — so it is its own line, not a fourth payout cell in a three-column row.
   */
  it("names the larva a win paid, on its own line", () => {
    const won = card(true, { larva: 1 });
    expect(won.querySelector("#overLarva")?.textContent).toContain("+1 larva");
    expect(won.querySelectorAll(".payouts .payout").length, "it joined the payout row")
      .toBe(3);
  });

  /** Shut before chapter 10: a currency whose only door is locked is a question. */
  it("says nothing about larva while the hatch is shut", () => {
    expect(card(true, { larva: null }).querySelector("#overLarva")).toBeNull();
    expect(card(false, { larva: 0 }).querySelector("#overLarva")).toBeNull();
  });
});
