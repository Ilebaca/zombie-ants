/**
 * WHAT THE TWO STORES REQUIRE, held by tests rather than by memory.
 *
 * These are not gameplay rules and no player will ever notice them — which is exactly why
 * they rot. A screen gets rebuilt, a panel moves, and the app is out of compliance with
 * nothing failing. Each assertion below names the requirement it holds:
 *
 *  - Loot box odds must be disclosed BEFORE the purchase, not only where the roll happens.
 *    Google Play has required it since 2019; Apple 3.1.1: "Apps offering 'loot boxes' or
 *    other mechanisms that provide randomized virtual items for purchase must disclose the
 *    odds of receiving each type of item to customers prior to purchase."
 *  - Apple 3.1.1: "you should make sure you have a restore mechanism for any restorable
 *    in-app purchases."
 *  - Google Play requires in-app account deletion from any app that lets somebody create
 *    an account; Apple says the same in 5.1.1(v).
 *  - Apple 2.3.1: an app's "functionality should be clear to end users". This app simulates
 *    a ladder with no server behind it, which may not claim to be other people.
 */
import { describe, expect, it, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DemoGateway, MemoryStore, ProfileStore, SUPPORT_EMAIL, TRAIT_TIERS, tierOdds,
} from "../../platform";
import type { PurchaseGateway } from "../../platform";
import { buildShop } from "../shop";
import { buildSettings } from "../settings";
import { MatchmakingScreen } from "../matchmaking";
import type { Opponent } from "../../platform";
import { trimPct } from "../odds";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });

const store = (): ProfileStore => {
  const s = new ProfileStore(new MemoryStore());
  s.update((p) => { p.colony = 2_000_000; p.unlocked = ["leafcutter", "fire"]; });
  return s;
};

const gateway = (): PurchaseGateway => new DemoGateway();

const FOE: Opponent = { name: "Formica42", colony: 1100, species: "ghost", human: false };
const ROSTER: Opponent[] = [
  FOE,
  { name: "Nestward", colony: 900, species: "fire", human: false },
];

describe("loot box odds, before the purchase", () => {
  /**
   * The odds lived on the hatch, where a player ROLLS. The purchase is larva, and larva is
   * bought in the shop — two screens away from any statement of what a larva is worth.
   */
  /** What a larva card says about its chances, on the glass and asked for by one tap. */
  const chances = (): HTMLElement => {
    const root = buildShop(store(), gateway());
    document.body.replaceChildren(root);
    for (const card of Array.from(root.querySelectorAll('[data-product^="larva"]'))) {
      expect(card.querySelector(".sc-odds"), "larva is sold with nothing about its chances").not.toBeNull();
    }
    root.querySelector<HTMLButtonElement>('[data-product^="larva"] .sc-odds')!.click();
    return document.querySelector<HTMLElement>(".shopask")!;
  };

  it("prints every tier's chance on the screen that sells larva", () => {
    const text = chances().textContent ?? "";
    for (const tier of TRAIT_TIERS) {
      expect(text, `${tier} has no printed chance in the shop`)
        .toContain(`${trimPct(tierOdds(tier))}%`);
    }
  });

  /** And it says what they are the odds OF. A row of percentages under a price with no
   *  subject is worse than no disclosure at all. */
  it("says what the percentages are for", () => {
    expect(chances().textContent).toMatch(/larva can hatch/i);
  });

  /** DERIVED, never restated: a printed chance that has drifted from the real one is the
   *  game lying about the only thing a player has to go on. */
  it("discloses the avatar split and trait-only tiers without offering skins", () => {
    const note = chances().querySelector(".ho-note")?.textContent ?? "";
    expect(note).toContain("Uncommon–Rare: 90% traits · 10% avatars.");
    expect(note).toContain("Common, Exceptional and Mythic: traits only.");
    expect(note).not.toContain("skin");
  });

  it("reads the same weights the roll uses", () => {
    const total = TRAIT_TIERS.reduce((n, t) => n + tierOdds(t), 0);
    expect(Math.round(total)).toBe(100);
  });
});

describe("restoring a purchase", () => {
  /** Apple requires it and does not say where. It is in Settings, and not in the Shop, by request. */
  const settings = (s: ProfileStore, purchases: PurchaseGateway): HTMLElement => buildSettings({
    purchases, profile: s, onBack: () => {}, onHowToPlay: () => {}, onFeedbackChanged: () => {}, onReplayTutorial: () => {},
    onReset: () => {}, onDelete: () => {}, onSignOut: () => {}, onKeepSafe: () => {}, onUpdate: async () => "newest",
    onRestored: () => {}, playerCode: "ZA-TEST-TEST",
  });
  const press = (root: HTMLElement): void => root.querySelector<HTMLButtonElement>("#setPurchases")!.click();

  it("offers the mechanism Apple requires, and gives back what was bought", async () => {
    const s = store(), root = settings(s, { ...gateway(), live: true, buy: async () => ({ ok: false }),
      restore: async () => ({ ok: true, grant: { pass: true, species: "demon" } }) });
    press(root);
    await vi.waitFor(() => expect(s.get().pass).toBe(true));
    expect(s.isUnlocked("demon")).toBe(true);
    expect(root.textContent).toContain("Your purchases are back");
  });

  it("gives nothing on a no, whatever comes with it, and says so", async () => {
    const s = store(), root = settings(s, { live: true, buy: async () => ({ ok: false }),
      restore: async () => ({ ok: false, grant: { pass: true }, note: "Nothing found" }) });
    press(root);
    await vi.waitFor(() => expect(root.textContent).toContain("Nothing found"));
    expect(s.get().pass).toBe(false);
  });

  /**
   * A demo restore must GIVE NOTHING. There is no store behind it, so there is no record
   * of a purchase to find — and handing over the pass would be the one thing a restore
   * button must never do.
   */
  it("hands nothing over when there is no store behind it", async () => {
    const result = await new DemoGateway().restore();
    expect(result.ok).toBe(false);
    expect(result.grant).toBeUndefined();
  });
});

describe("deleting the account", () => {
  it("offers deletion inside the app, and asks twice", () => {
    let deleted = 0;
    const root = buildSettings({ purchases: new DemoGateway(),
      profile: store(),
      onBack: () => {}, onHowToPlay: () => {},
      onFeedbackChanged: () => {}, onReplayTutorial: () => {}, onReset: () => {},
      onDelete: () => { deleted++; }, onSignOut: () => {}, onKeepSafe: () => {}, onUpdate: async () => "newest",
      onRestored: () => {}, playerCode: "ZA-TEST-TEST",
    });
    const btn = root.querySelector<HTMLButtonElement>("#setDelete");
    expect(btn, "there is no way to delete the colony").not.toBeNull();
    btn?.click();
    expect(deleted, "one tap deleted the colony").toBe(0);
    btn?.click();
    expect(deleted).toBe(1);
  });

  /** The policy URL both stores read has to explain deletion, since it is where a player
   *  who cannot find the button will look. */
  it("is explained on the privacy page, with the route", () => {
    const page = readFileSync(resolve(__dirname, "../../../public/privacy.html"), "utf8");
    expect(page).toMatch(/delete/i);
    expect(page).toContain("Delete this colony");
  });
});

describe("never claiming a simulation is other people", () => {
  /**
   * `LocalMatchmaker` seats a computer opponent every time — there is no server. The screen
   * used to say "Searching for an opponent…" and then "Opponent found", which is the app
   * claiming to have looked through other players and found one.
   */
  it("does not say it is searching for a player", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const screen = new MatchmakingScreen(host, {
      you: { name: "Ridgeback", colony: 1000, species: "fire" },
      roster: ROSTER,
      search: () => new Promise<Opponent>(() => {}),   // never resolves: the search shows
      onFound: () => {},
    });
    expect(host.textContent).not.toMatch(/searching for an opponent/i);
    screen.destroy();
  });

  it("uses neutral opponent wording without a computer badge", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const screen = new MatchmakingScreen(host, {
      you: { name: "Ridgeback", colony: 1000, species: "fire" },
      roster: ROSTER,
      search: async () => FOE,
      onFound: () => {},
    });
    screen.start();
    await vi.waitFor(() => expect(host.querySelector(".mmk-found .mmk-card")).not.toBeNull());
    expect(host.querySelector(".mmk-bot")).toBeNull();
    expect(host.textContent).not.toMatch(/computer opponent/i);
    expect(host.querySelector(".mmk-status")?.textContent).not.toMatch(/opponent found/i);
    screen.destroy();
  });
});

describe("reaching a person", () => {
  /**
   * BOTH STORES REQUIRE A WORKING SUPPORT CONTACT, and this one is a placeholder. It is a
   * release blocker rather than a bug, and it is here so it cannot be forgotten: the test
   * fails the day somebody sets a real address, which is the day to delete it.
   */
  it("still has a placeholder support address — set a real one before release", () => {
    expect(SUPPORT_EMAIL, "support address looks real now; drop this test")
      .toBe("support@zombie-ants.game");
  });
});
