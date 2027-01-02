/**
 * THE DAY'S TEN OBJECTIVES, AND THE STICKER THAT POINTS AT THEM.
 *
 * This screen was a scripted position to play; it is the day's list now, asked for
 * directly: "daily challenges should not be games you play, it should be things you do
 * in the games you normally play."
 *
 * What is held here is the screen's side of that — the list, the claim, the head that
 * counts it, and the "New" sticker that says today's ten have not been looked at. The
 * POOL's side (what there is, ten a day, what each pays) is `platform/__tests__`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MemoryStore, ProfileStore, QUESTS_PER_DAY, QUEST_POOL, QUEST_REFRESH_COST, ROAD_LAST, TOUR_VERSION, TRAITS, dayIndex,
  questDef,
} from "../../platform";
import { App } from "../app";
import { SWAP_MS, SWAP_STEP_MS, buildDaily, untilRollover } from "../daily";
import { questPicture } from "../quest-art";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

const css = (): string => readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");

/** WCAG contrast between two six-digit hex colours, computed rather than trusted. */
const contrast = (a: string, b: string): number => {
  const lum = (hex: string): number => {
    const ch = [0, 2, 4].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const store = (): ProfileStore => {
  const s = new ProfileStore(new MemoryStore());
  s.update((p) => { p.mycel = 0; p.pheromone = 0; p.larva = 0; p.tourSeen = TOUR_VERSION; });
  return s;
};

/** Finish everything on today's list, so the sweep is reachable. */
const finishAll = (s: ProfileStore): void => {
  for (const q of [...s.dailyQuests()]) {
    const def = questDef(q.id)!;
    s.questProgress(def.kind, def.goal);
    // The end-of-match kinds are not counters, so they are set directly.
    s.update((p) => {
      const live = p.quests.find((x) => x.id === q.id);
      if (live) live.progress = def.goal;
    });
  }
};

describe("the day's list", () => {
  it("shows ten objectives and counts how many are done", () => {
    const s = store();
    const root = buildDaily(s, () => {}, () => {});
    expect(root.querySelectorAll(".dqc").length).toBe(QUESTS_PER_DAY);
    expect(root.querySelector(".dqn")?.textContent).toBe(`0 of ${QUESTS_PER_DAY} done`);
    // The countdown is a fact about the day, and it has to be on the screen.
    expect(root.querySelector(".dqclock")?.textContent).toMatch(/^\d+h \d+m$/);
  });

  /*
   * NOTHING ON THIS SCREEN ADVANCES PROGRESS. It comes from what a match actually did,
   * so opening the list can never be worth anything by itself — the rule the quest
   * machinery has always had, and the reason it could be pointed at this screen
   * unchanged when the scenario was removed.
   */
  it("never advances an objective by being opened", () => {
    const s = store();
    buildDaily(s, () => {}, () => {});
    buildDaily(s, () => {}, () => {});
    expect(s.dailyQuests().every((q) => q.progress === 0)).toBe(true);
    expect(s.get().mycel).toBe(0);
    expect(s.get().xp).toBe(0);
  });

  /*
   * EVERY KIND OF REWARD REACHES THE CARD. An objective pays XP and exactly one other
   * thing, and there are four kinds of other thing now — so a card that could only draw
   * two of them would be silent on the two a player actually chases.
   */
  it("writes out whatever an objective pays, troops resolved against the colony", () => {
    const s = store();
    s.update((p) => { p.colony = 5000; });
    for (const id of ["win3", "win5", "play3", "turns80"]) {
      // Pin the day, or `dailyQuests` rerolls the moment the screen reads it.
      s.update((p) => {
        p.questDay = dayIndex();
        p.quests = [{ id, progress: 0, claimed: false }];
      });
      const def = questDef(id)!;
      const card = buildDaily(s, () => {}, () => {}).querySelector(".dqc")!;
      const meta = card.querySelector(".dqc-pay")!;
      expect(meta.textContent, `${id} never says what it pays`).toContain(`+${def.xp} XP`);
      // THE MARK CARRIES THE KIND and the figure carries the amount — the tile is half a
      // phone wide, so "+1 larva" spelled out is a second line on a reward row that is
      // one line tall. A painted mark is also the rule every currency follows anyway.
      if (def.reward.larva) {
        expect(card.querySelector('.dqc-pay img[src*="brood"], .dqc-pay .hudmark'),
          "a larva reward drew no mark").toBeTruthy();
        expect(meta.textContent).toContain(`+${def.reward.larva}`);
      }
      if (def.reward.troopPct) {
        expect(meta.textContent, "troops are paid as a percentage").toContain(`+${def.reward.troopPct}%`);
      }
      if (def.reward.mycel) expect(meta.textContent).toContain(`+${def.reward.mycel}`);
      if (def.reward.pheromone) expect(meta.textContent).toContain(`+${def.reward.pheromone}`);
    }
  });

  /*
   * THREE STATES, AND THE TILE ITSELF IS THE CONTROL.
   *
   * Asked for directly: "no need for claim button, let's have whole inner fill green and
   * with the red circle with exclamation mark in it. Same animation and type like the
   * 'new' sticker we added. Clicking will claim it and we then need to grayout whole
   * that challenge with the timer reset on it."
   */
  it("turns an earned objective into the claim, and greys it out once taken", () => {
    const s = store();
    const first = s.dailyQuests()[0]!;
    const def = questDef(first.id)!;

    // RUNNING: not a control at all, and nothing red on it.
    let root = buildDaily(s, () => {}, () => {});
    let tile = root.querySelector(`.dqc[data-quest="${def.id}"]`)!;
    expect(tile.tagName, "an unfinished tile is pressable").toBe("DIV");
    expect(tile.querySelector(".dqc-bang"), "an unfinished tile is flagged").toBeNull();
    expect(tile.querySelector("button"), "an unfinished tile offers something to press")
      .toBeNull();
    expect(tile.querySelector(".dqc-count")?.textContent,
      "an unfinished tile stops saying how far along it is").toBe(`0/${def.goal}`);

    // EARNED: the whole tile is the button, and it wears the exclamation.
    s.questProgress(def.kind, def.goal);
    root = buildDaily(s, () => {}, () => {});
    tile = root.querySelector(`.dqc[data-quest="${def.id}"]`)!;
    expect(tile.classList.contains("ready")).toBe(true);
    expect(tile.tagName, "an earned tile is not the claim").toBe("BUTTON");
    expect(tile.getAttribute("aria-label")).toBe(`Claim: ${def.text}`);
    const bang = tile.querySelector(".dqc-bang")!;
    expect(bang.textContent).toBe("!");
    // THE SAME OBJECT AS THE HOME SCREEN'S STICKER, asked for by name — so it inherits
    // the face, the hairline and the juggle rather than carrying a second copy of them.
    expect(bang.classList.contains("newtag"), "the flag is not the New sticker").toBe(true);
    expect(bang.getAttribute("aria-hidden")).toBe("true");
    // AND THE BAR SAYS CLAIM, not the count, asked for directly: a full bar reading
    // "3/3" is arithmetic about a thing that is already finished.
    expect(tile.querySelector(".dqc-count")?.textContent,
      "an earned tile still prints its count instead of the claim").toBe("CLAIM");

    // ...and pressing the TILE claims it.
    (tile as HTMLButtonElement).click();
    expect(s.get().xp, "pressing the tile paid nothing").toBe(def.xp);

    // CLAIMED: grey, not a control, and it says when the day comes back.
    root = buildDaily(s, () => {}, () => {});
    tile = root.querySelector(`.dqc[data-quest="${def.id}"]`)!;
    expect(tile.classList.contains("done")).toBe(true);
    expect(tile.tagName, "a claimed tile can still be pressed").toBe("DIV");
    expect(tile.querySelector(".dqc-bang"), "a claimed tile is still flagged").toBeNull();
    expect(tile.querySelector(".dqc-reset")?.textContent, "a claimed tile never says when it resets")
      .toMatch(/^Resets in \d+[hm]/);
    // The reward is spent, so the tile stops offering it.
    expect(tile.querySelector(".dqc-pay"), "a claimed tile still advertises its reward")
      .toBeNull();
  });

  it("states the sweep bonus, and says so once it is banked", () => {
    const s = store();
    const note = buildDaily(s, () => {}, () => {}).querySelector(".dqsweep")!;
    expect(note.textContent).toBe("Clear all 10 for+5");
    expect(note.querySelector("img")?.getAttribute("src")).toContain("honey");
    finishAll(s);
    for (const q of [...s.dailyQuests()]) s.claimQuest(q.id);
    const swept = buildDaily(s, () => {}, () => {});
    expect(swept.querySelector(".dqsweep")?.classList.contains("got")).toBe(true);
    expect(swept.querySelector(".dqn")?.textContent).toBe(`${QUESTS_PER_DAY} of ${QUESTS_PER_DAY} done`);
  });

  it("counts down to the next local midnight", () => {
    expect(untilRollover()).toMatch(/^\d+h \d+m$/);
  });

  describe("ten new ones", () => {
    const screen = (s: ProfileStore, onHoney = vi.fn()) => {
      const app = document.createElement("div"), root = buildDaily(s, onHoney, () => {});
      app.id = "app";
      app.appendChild(root);
      document.body.replaceChildren(app);
      return { app, root, onHoney, press: () => root.querySelector<HTMLButtonElement>(".dqnew")!.click(),
        yes: () => app.querySelector<HTMLButtonElement>(".sheet .buyask-yes"),
        names: () => Array.from(root.querySelectorAll<HTMLElement>(".dqc"), (c) => c.dataset.quest) };
    };

    it("are at the top left, with what they cost only where it is asked, and asked about before anything is spent", () => {
      const s = store();
      s.update((p) => { p.honey = 25; });
      const { app, root, press, yes, names } = screen(s), before = names();
      const b = root.querySelector(".screentop")!.firstElementChild!;
      expect(b.className).toContain("dqnew");
      expect(b.textContent, "the price is on the button").toBe("");
      expect(b.querySelector("svg")).toBeTruthy();
      press();
      expect(yes()!.textContent).toBe(`Refresh${QUEST_REFRESH_COST}`);
      expect(s.get().honey).toBe(25);
      expect(app.querySelector(".sheet .buyask-p"), "nothing is under way, so nothing is lost").toBeNull();
      const go = yes()!;
      vi.useFakeTimers();
      go.click();
      go.click();
      // Paid for and written down at once; the old ones are still going.
      expect(s.get().honey).toBe(15);
      expect(app.querySelector(".sheet")).toBeNull();
      expect(names()).toEqual(before);
      expect(root.querySelector(".dqgrid")!.className).toBe("dqgrid going");
      expect(root.querySelector<HTMLButtonElement>(".dqnew")!.disabled).toBe(true);
      const last = SWAP_MS + SWAP_STEP_MS * (QUESTS_PER_DAY - 1);
      vi.advanceTimersByTime(last - 1);
      expect(names(), "cut off before the last one had gone").toEqual(before);
      vi.advanceTimersByTime(1);
      expect(root.querySelector(".dqgrid")!.className).toBe("dqgrid coming");
      expect(root.querySelector<HTMLButtonElement>(".dqnew")!.disabled).toBe(false);
      expect(names()).toHaveLength(QUESTS_PER_DAY);
      expect(names().filter((id) => before.includes(id))).toEqual([]);
    });

    it("go and come one after another, in the time the screen waits for", () => {
      const sheet = readFileSync(resolve(__dirname, "..", "daily.css"), "utf8");
      const s = store(), { root } = screen(s);
      expect(Array.from(root.querySelectorAll<HTMLElement>(".dqc"), (c) => c.style.getPropertyValue("--n")))
        .toEqual(Array.from({ length: QUESTS_PER_DAY }, (_, n) => String(n)));
      for (const [grid, name] of [["going", "dq-go"], ["coming", "dq-come"]]) {
        const rule = new RegExp(`\\.dqgrid\\.${grid} \\.dqc \\{([^}]*)\\}`).exec(sheet)?.[1];
        expect(rule).toContain(`animation: ${name} ${SWAP_MS}ms`);
        expect(rule).toContain(`calc(var(--n) * ${SWAP_STEP_MS}ms)`);
      }
    });

    it("are simply there for somebody who asked for less movement", () => {
      vi.stubGlobal("matchMedia", () => ({ matches: true }));
      const s = store();
      s.update((p) => { p.honey = 25; });
      const { root, press, yes, names } = screen(s), before = names();
      press();
      yes()!.click();
      vi.unstubAllGlobals();
      expect(root.querySelector(".dqgrid")!.className).toBe("dqgrid");
      expect(names().filter((id) => before.includes(id))).toEqual([]);
    });

    it("say so when something under way would be lost", () => {
      const s = store();
      s.update((p) => { p.honey = 25; });
      s.dailyQuests();
      s.update((p) => { p.quests.find((q) => questDef(q.id)!.goal > 1)!.progress = 1; });
      const { app, press } = screen(s);
      press();
      expect(app.querySelector(".sheet .buyask-p")?.textContent).toMatch(/lost/);
    });

    it("lead to the honey in the Shop when there is not enough", () => {
      const s = store(), { app, press, yes, onHoney, names } = screen(s), before = names();
      press();
      expect(app.querySelector(".sheet .dqcost .shortfall")?.textContent).toBe(String(QUEST_REFRESH_COST));
      expect(yes()!.textContent).toBe("Get honey");
      yes()!.click();
      expect(onHoney).toHaveBeenCalledOnce();
      expect(names()).toEqual(before);
    });

    it("wait until what is finished has been taken", () => {
      const s = store();
      s.update((p) => { p.honey = 25; });
      finishAll(s);
      const { app, press, yes } = screen(s);
      press();
      expect(yes()).toBeNull();
      expect(app.querySelector(".sheet")?.textContent).toMatch(/finished/);
      expect(s.get().honey).toBe(25);
    });
  });

  /*
   * THE SCREEN IS NAMED AFTER ITS TAB, and that is load-bearing rather than tidy.
   *
   * The deck's five slides reserve room for the tab tray BY ID, so a screen built under
   * any other name scrolls its last element behind the tiles. Built as `daily` it did
   * exactly that — measured in a browser, the sweep note ended 42px under the top of the
   * tray; named `challenges` it clears by 26.
   */
  it("is built under the id the tab tray reserves room for", () => {
    expect(buildDaily(store(), () => {}, () => {}).id).toBe("challenges");
    const reserve = css();
    const at = reserve.indexOf("#shop, #anthill, #antarium, #challenges");
    expect(at, "the deck screens no longer reserve room for the tray").toBeGreaterThan(-1);
    expect(reserve.slice(at, reserve.indexOf("}", at)))
      .toMatch(/padding-bottom:\s*var\(--nav-space\)/);
  });
});

/**
 * THE "NEW" STICKER.
 *
 * Asked for directly: a sticker "for when player didn't opened the daily challenges for
 * the first time in that day yet", and then "it should be animated every few seconds,
 * some subtle clean and smooth juggle to draw a bit of attention".
 */
describe("the New sticker on the daily tab", () => {
  /** The fifth tab, which IS the daily list — and wears the mark that says so. */
  const TAB = '.navitem[data-nav="challenges"]';

  const mount = (s: ProfileStore): HTMLElement => {
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    new App(host, s).start();
    return host;
  };

  it("rides the daily tab until the list has been opened today", () => {
    vi.useFakeTimers();
    const s = store();
    const host = mount(s);
    const tag = host.querySelector(TAB + " .newtag");
    expect(tag, "a fresh day says nothing about its list").toBeTruthy();
    expect(tag?.textContent).toBe("NEW");
    // It is the TAB's own name that is announced; the sticker is decoration over it.
    expect(tag?.getAttribute("aria-hidden")).toBe("true");
    // AND THE FLOATING BUTTON IS GONE FROM HOME. It was a second door to this very
    // slide, so what it bought was a shortcut to a screen already one tap away.
    expect(host.querySelector("#home .dailyfab:not(.hatchfab, .weekfab, .rankedfab)"),
      "the daily button came back to home").toBeNull();

    host.querySelector<HTMLButtonElement>(TAB)?.click();
    // ONE list, not two: the button slides to the deck's fifth slide rather than opening
    // a second copy over it (measured in a browser as twenty cards on a ten-item list).
    expect(host.querySelectorAll("#dailyBody").length, "a second copy of the list opened").toBe(1);
    expect(host.querySelectorAll("#dailyBody .dqc").length).toBe(QUESTS_PER_DAY);
    expect(s.dailyUnseen(), "opening the list did not clear the stamp").toBe(false);
  });

  it("stays away for the rest of the day and comes back on the next one", () => {
    vi.useFakeTimers();
    const s = store();
    s.markDailySeen();
    // SCOPED TO THE TAB. The bar carries four badges now — the shop's FREE, two upgrade
    // arrows and this — and all four are `.newtag`, so a bare query here would be
    // answered by whichever one happened to exist.
    expect(mount(s).querySelector(TAB + " .newtag"), "it came back the same day").toBeNull();

    document.body.replaceChildren();
    // Tomorrow. The stamp is a local day index, the same reckoning the list rolls on.
    vi.setSystemTime(Date.now() + 36 * 3_600_000);
    expect(mount(s).querySelector(TAB + " .newtag"), "a new day said nothing").toBeTruthy();
  });

  /**
   * AND A RED `!` TAKES ITS PLACE ONCE SOMETHING ON THE LIST IS EARNED, asked for
   * directly. The two badges say different things, so the one worth more wins: "there is
   * a reward sitting here" beats "you have not looked yet", and both at once on a 48px
   * button is a smudge rather than two messages.
   */
  it("turns into the claim mark once an objective is finished", () => {
    vi.useFakeTimers();
    const s = store();
    finishAll(s);
    const host = mount(s);
    const tag = host.querySelector(TAB + " .newtag");
    expect(tag?.textContent, "a waiting reward does not raise the claim mark").toBe("!");
    expect(tag?.classList.contains("dailyfab-bang")).toBe(true);
    expect(host.querySelectorAll(TAB + " .newtag").length, "both badges at once").toBe(1);

    // ...and it outlasts the NEW sticker: seeing the list does not take the reward.
    s.markDailySeen();
    document.body.replaceChildren();
    expect(mount(s).querySelector(TAB + " .newtag")?.textContent,
      "opening the list cleared a reward that is still sitting there").toBe("!");
  });

  /**
   * THE SAME MARK ON THE COLONY BANNER, asked for directly: "we need same indicator with
   * red circle for the colony road progress bar when there's an award that needs to be
   * claimed." One `.newtag`, so a player who has learnt the red circle on one screen has
   * learnt it on every screen.
   */
  it("rides the colony banner when the road owes something", () => {
    vi.useFakeTimers();
    const s = store();
    expect(s.roadWaiting(), "a fresh colony already owes a reward").toBe(false);
    expect(mount(s).querySelector(".colhero-bang"), "the banner flagged nothing owed")
      .toBeNull();

    document.body.replaceChildren();
    // Far enough along the road that a checkpoint has been passed and never taken.
    s.update((p) => { p.colony = 2000; });
    expect(s.roadWaiting(), "walking the road owes nothing").toBe(true);
    const tag = mount(s).querySelector(".colhero-bang");
    expect(tag?.textContent, "the banner says nothing about an earned reward").toBe("!");
    expect(tag?.classList.contains("newtag"), "the banner's mark is not the same object")
      .toBe(true);
    expect(tag?.getAttribute("aria-hidden")).toBe("true");
  });

  /** "When the player has rewards from player level let's have that same tag with exclamation." */
  it("rides the player's face while a level's reward is untaken", () => {
    vi.useFakeTimers();
    const s = store();
    expect(mount(s).querySelector(".tn-id .newtag")).toBeNull();
    document.body.replaceChildren();
    s.update((p) => { p.xp = 1000; });
    expect(s.unclaimedLevels().length).toBeGreaterThan(0);
    const host = mount(s);
    expect(host.querySelector(".tn-id .newtag")?.textContent).toBe("!");
    // Where a tap on it leads is where they are taken, and with the last of them it goes.
    host.querySelector<HTMLButtonElement>(".tn-id")!.click();
    for (let i = 0; i < 50 && s.unclaimedLevels().length; i++) host.querySelector<HTMLButtonElement>("#profile .claimchip")!.click();
    expect(s.unclaimedLevels()).toEqual([]);
    host.querySelector<HTMLButtonElement>("#profile .backbtn")!.click();
    expect(host.querySelector(".tn-id .newtag"), "it is still there with nothing to take").toBeNull();
  });

  /**
   * THE LUCKY HATCH SAYS SO WHILE THERE IS A LARVA TO SPEND, asked for directly: "lucky
   * hutch should have a red tag with exclamation when a player has some any number of
   * larva to hatch." ANY number — a larva is a roll, and one roll is the whole reason to
   * open the screen — so the test is `> 0` rather than a threshold.
   */
  it("flags the lucky hatch while a larva is waiting", () => {
    vi.useFakeTimers();
    const s = store();
    expect(s.get().larva).toBe(0);
    expect(mount(s).querySelector(".hatchfab .newtag"),
      "an empty purse flagged the hatch anyway").toBeNull();

    document.body.replaceChildren();
    s.update((p) => { p.larva = 1; });
    const tag = mount(s).querySelector(".hatchfab .newtag");
    expect(tag?.textContent, "one larva says nothing about the hatch").toBe("!");
    expect(tag?.getAttribute("aria-hidden")).toBe("true");
  });

  /**
   * THE BAR FLAGS A SCREEN WITH SOMETHING TO BUY, asked for directly: "icons in a bottom
   * nav should have tags whenever they have upgrades available with sufficient
   * resources."
   *
   * TWO TABS, because two screens sell upgrades. The Shop sells goods rather than levels
   * and Home sells nothing, so neither carries a mark that would mean something
   * different on each tile — and that is what the last two assertions hold.
   */
  it("flags the nav tabs whose screens have something affordable to buy", () => {
    vi.useFakeTimers();
    const s = store();
    const arrow = (host: HTMLElement, tab: string): Element | null =>
      host.querySelector(`.navitem[data-nav="${tab}"] .uptag`);

    // An empty purse: nothing anywhere.
    let host = mount(s);
    for (const tab of ["shop", "anthill", "home", "antarium", "challenges"]) {
      expect(arrow(host, tab), `${tab} flagged on an empty purse`).toBeNull();
    }

    document.body.replaceChildren();
    s.update((p) => { p.mycel = 100_000; p.pheromone = 100_000; });
    host = mount(s);
    expect(s.anthillUpgradable(), "a full purse digs nothing").toBe(true);
    expect(s.antariumUpgradable(), "a full purse levels nothing").toBe(true);
    expect(arrow(host, "anthill"), "the nest tab says nothing about a room to dig")
      .toBeTruthy();
    expect(arrow(host, "antarium"), "the colony tab says nothing about a level to buy")
      .toBeTruthy();
    // The arrow is the SAME object as the one on the rooms and the cards.
    expect(arrow(host, "anthill")?.classList.contains("newtag")).toBe(true);
    // ...and the two tabs that sell no levels stay clean however rich the player is.
    expect(arrow(host, "shop"), "the shop tab grew an upgrade arrow").toBeNull();
    expect(arrow(host, "home"), "the home tab grew an upgrade arrow").toBeNull();
  });

  /*
   * ...AND A RED `!` ON THE NEST WHEN A TRAIT IS SITTING IN THE BAG — "there should be
   * exclamation tag on the anthill when there's a empty slot in the traits and the player
   * has a trait to put in."
   *
   * Not the blue arrow: that one means "you could buy this", and equipping something
   * already owned costs nothing. It is the red circle the daily and the hatch wear when
   * something is waiting — and the red one WINS, so the tab never carries two marks in
   * the same corner saying two different things.
   */
  it("puts a red mark on the nest tab while a trait is waiting for a slot", () => {
    vi.useFakeTimers();
    const s = store();
    s.update((p) => { p.colony = ROAD_LAST; });              // every slot open
    const bang = (host: HTMLElement): Element | null =>
      host.querySelector('.navitem[data-nav="anthill"] .navtag-bang');

    let host = mount(s);
    expect(bang(host), "the nest is calling with an empty bag").toBeNull();

    document.body.replaceChildren();
    s.findTrait(TRAITS[0]!.id, "rare");
    expect(s.traitWaiting("hill"), "a trait in the bag is not waiting for anything")
      .toBe(true);
    host = mount(s);
    expect(bang(host), "the nest tab says nothing about the trait in the bag").toBeTruthy();
    expect(bang(host)?.textContent).toBe("!");
    expect(bang(host)?.classList.contains("newtag")).toBe(true);
    /*
     * ...AND IT IS RED, like every other `!` in the app — "exclamation tag is always
     * red." It wears `.dailyfab-bang`, the same circle the daily tab and the hatch use,
     * so there is one red `!` with one meaning rather than a glyph that changes colour
     * by screen. The BLUE belongs to the slot's own ADD, which is an upgrade-shaped
     * thing; this is a nudge toward it.
     */
    expect(bang(host)?.classList.contains("dailyfab-bang"), "the `!` is not the red one")
      .toBe(true);
    const sheet = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    expect(sheet, "the nest's trait mark was given a colour of its own")
      .not.toMatch(/\.navitem \.navtag-bang \{[^}]*background:/);

    // THE RED ONE WINS over the blue arrow: one badge per tab, one meaning.
    document.body.replaceChildren();
    s.update((p) => { p.mycel = 100_000; });
    host = mount(s);
    expect(s.anthillUpgradable(), "a full purse digs nothing").toBe(true);
    expect(bang(host), "the red mark lost to the arrow").toBeTruthy();
    expect(host.querySelector('.navitem[data-nav="anthill"] .uptag'),
      "the nest tab wore two marks at once").toBeNull();

    // Worn, and the mark goes.
    document.body.replaceChildren();
    s.equipTrait("hill", s.get().bag[0]!.uid, 0);
    host = mount(s);
    expect(bang(host), "the mark stayed with nothing left to equip").toBeNull();
  });

  /**
   * THE SHOP SAYS "FREE" WHILE THE GIFT IS THERE, asked for directly: "I also need a
   * green tag FREE that's for shop when they have those free resources to claim yet,
   * nothing when they don't."
   *
   * A WORD rather than the arrow: the blue arrow means "you could buy this", and the one
   * thing worth saying about the daily gift is that there is nothing to pay.
   */
  it("says FREE on the shop tab only while the gift is unclaimed", () => {
    vi.useFakeTimers();
    const s = store();
    const free = (host: HTMLElement): Element | null =>
      host.querySelector('.navitem[data-nav="shop"] .freetag');

    expect(s.dailyGiftReady(), "a fresh profile owes no gift").toBe(true);
    expect(free(mount(s))?.textContent, "an unclaimed gift says nothing").toBe("FREE");

    document.body.replaceChildren();
    expect(s.claimDailyGift(), "the gift could not be taken").toBe(true);
    expect(free(mount(s)), "a gift already taken is still offered").toBeNull();

    // ...and it comes back when the day does.
    document.body.replaceChildren();
    vi.setSystemTime(Date.now() + 25 * 3_600_000);
    expect(free(mount(s)), "the next day's gift is never offered").toBeTruthy();

    // IT TAKES NO COLOUR OF ITS OWN. It was green for one build and came straight back,
    // so it is `.newtag` — red and white, like the daily tab's — with weight the only
    // difference: FREE is a word to read, NEW is a stamp. jsdom paints nothing, so the
    // fact that it adds no fill of its own is read out of the file.
    const rule = css().slice(css().indexOf("\n.freetag {"));
    const body = rule.slice(0, rule.indexOf("}"));
    expect(body, "the FREE tag paints a face of its own again")
      .not.toMatch(/background|color:/);
    // ...and the red it inherits still clears the white it is written in.
    const red = css().slice(css().indexOf("\n.newtag {"));
    const hex = /background:\s*#([0-9a-f]{6})/.exec(red.slice(0, red.indexOf("}")))?.[1];
    expect(contrast(hex!, "ffffff"), "the badges' red lost its white")
      .toBeGreaterThan(4);
  });

  /*
   * AND IT JUGGLES EVERY FEW SECONDS. jsdom runs no animations, so what it does can only
   * be read out of the file — and the thing worth holding is the SHAPE: a long still
   * stretch and then a short wobble. A continuous bounce is something a player stops
   * seeing inside a minute, which is the opposite of drawing attention.
   */
  it("holds still for most of a long cycle and then wobbles", () => {
    const sheet = css();
    const rule = sheet.slice(sheet.indexOf(".newtag {"), sheet.indexOf("@keyframes newtag-juggle"));
    // The arrival pop is listed first and the juggle second; both run (§ a tag leaves
    // the way it arrived), and each keeps to its own property.
    expect(rule, "the sticker does not animate").toMatch(/newtag-juggle/);
    const seconds = Number(/newtag-juggle\s+([\d.]+)s/.exec(rule)?.[1]);
    expect(seconds, "the juggle is not a few seconds apart").toBeGreaterThanOrEqual(3);
    expect(rule, "the juggle does not repeat").toMatch(/infinite/);

    const frames = sheet.slice(sheet.indexOf("@keyframes newtag-juggle"));
    const body = frames.slice(0, frames.indexOf("}\n}") + 3);
    // STILL for most of the cycle: the first keyframe pair has to run well past halfway.
    const hold = Number(/0%,\s*(\d+)%/.exec(body)?.[1]);
    expect(hold, "it is moving for most of the cycle").toBeGreaterThanOrEqual(60);
    // TRANSFORM ONLY — the badge sits over artwork, and anything else repaints it.
    expect(body.replace(/transform:[^;]*;/g, ""), "the juggle animates more than a transform")
      .not.toMatch(/:\s*[^\s};]/);
    expect(body, "the wobble does not swing both ways").toMatch(/rotate\(-/);
    // And somebody who asked for no motion still gets the sticker, without the wobble.
    const quiet = sheet.indexOf("prefers-reduced-motion", sheet.indexOf("@keyframes newtag-juggle"));
    expect(sheet.slice(quiet, quiet + 220)).toMatch(/\.newtag \{ animation: none/);
  });
});

/**
 * BOTH CURRENCIES AT THE TOP OF THE SHOP, asked for directly. A header shows the purse
 * the screen's own buttons draw on; the shop is the one screen that sells against both.
 */
describe("the shop's purse", () => {
  /*
   * THE SHOP CARRIES NO PURSE — "remove resources from shop that are in the top right
   * corner."
   *
   * It carried both for a while, on the rule that a header shows the purse the screen's
   * own buttons draw on. The shop does not draw on it: every price on this screen is
   * money, and the counts it was showing were the ones a purchase ADDS. A chip of the
   * thing being sold, beside the thing selling it, reads as a price.
   */
  it("carries no currency chips in the header", async () => {
    const { buildShop } = await import("../shop");
    const { DemoGateway } = await import("../../platform");
    const s = store();
    s.update((p) => { p.mycel = 123; p.pheromone = 456; });
    const head = buildShop(s, new DemoGateway()).querySelector(".screentop")!;
    expect(head.querySelectorAll(".mycelchip"), "the purse came back to the shop header")
      .toHaveLength(0);
    expect(head.textContent).toContain("Shop");
  });
});

it("has a picture for every challenge there is, and one for each ant", () => {
  const seen = new Map<string, string>();
  for (const def of QUEST_POOL) {
    const src = questPicture(def)?.getAttribute("src");
    expect(src, `${def.id} has none`).toBeTruthy();
    if (def.species) expect(src, def.id).toContain(`ant-${def.species}`);
    seen.set(def.species ? `ant ${def.species}` : def.kind, src!);
  }
  expect(seen.size).toBe(28);
  expect(new Set(seen.values()).size, "two of them share one").toBe(seen.size);
});

it("presses the tile that was claimed from where the finger had it, and no other", () => {
  const s = store(), first = s.dailyQuests()[0]!;
  s.update((p) => { for (const q of p.quests.slice(0, 2)) q.progress = questDef(q.id)!.goal; });
  const root = buildDaily(s, () => {}, () => {}), seen: string[] = [];
  const tile = root.querySelector<HTMLElement>(`[data-quest="${first.id}"]`)!;
  tile.style.translate = "0px 3px";
  document.body.appendChild(root);
  // The moment it is measured is the moment it is standing where the old one was.
  const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.quest) seen.push(`${this.dataset.quest} ${this.className} ${this.style.getPropertyValue("--down")}`);
    return 100;
  });
  tile.click();
  width.mockRestore();
  expect(seen).toEqual([`${first.id} dqc done fresh 3px`]);
  const after = root.querySelector<HTMLElement>(`[data-quest="${first.id}"]`)!;
  expect([after.className, after.style.getPropertyValue("--down"), after.style.transition]).toEqual(["dqc done", "", ""]);
});
