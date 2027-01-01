/**
 * WHAT A FINISHED MATCH PAYS.
 *
 * This lived inside the router's `onExit` handler and nothing tested it end to end — the
 * pieces were covered (`recordResult`, the quest scoring, `beatChallenge`) but the ORDER
 * they run in was not, and the order is the part that is easy to get wrong: the colony,
 * the mycelium and the XP all move inside `recordResult`, so a card that read them after
 * would report the totals where it means the deltas.
 */
import { describe, expect, it } from "vitest";
import { MemoryStore, ProfileStore, WIN_LARVA, dayIndex, questDef } from "../../platform";
import { NEUTRAL_MODS, START_SHAPES, allTiles, createGame } from "../../engine";
import type { GameState, Player } from "../../engine";
import { settleMatch } from "../settle";
import type { Settlement } from "../settle";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

const board = (): GameState =>
  createGame({ map: "small", species: { you: "fire", ai: "ghost" }, seed: 7 });

const settle = (over: Partial<Settlement> = {}): { recap: ReturnType<typeof settleMatch>; store: ProfileStore } => {
  const store = over.store ?? new ProfileStore(new MemoryStore());
  const state = over.state ?? board();
  const recap = settleMatch({
    store,
    state,
    winner: "you" as Player,
    reason: "nest",
    playedMs: 90_000,
    queens: 1,
    map: "small",
    species: "fire",
    foe: { species: "ghost", name: "Vela", human: false },
    record: {
      setup: { map: "small", species: { you: "fire", ai: "ghost" }, seed: 7,
        shape: START_SHAPES.wedge, mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } } },
      moves: [{ do: "end" }, { do: "end" }],
    },
    ...over,
  });
  return { recap, store };
};

describe("what a win pays toward the lucky hatch", () => {
  /**
   * The hatch is the only source of a trait and larva was the only way to open it, so
   * before this a player who never bought any had the whole collection shut to them.
   */
  it("pays a larva for a win and nothing for a loss", () => {
    const win = new ProfileStore(new MemoryStore());
    settle({ store: win });
    expect(win.get().larva).toBe(WIN_LARVA);

    const loss = new ProfileStore(new MemoryStore());
    settle({ store: loss, winner: "ai" as Player });
    expect(loss.get().larva).toBe(0);
  });

  /** Larva can be used immediately, so the first victory also shows its reward. */
  it("banks and shows the larva reward from chapter one", () => {
    const young = new ProfileStore(new MemoryStore());
    expect(young.traitsOpen()).toBe(true);
    const { recap } = settle({ store: young });
    expect(young.get().larva).toBe(WIN_LARVA);
    expect(recap.larva).toBe(WIN_LARVA);
  });

  it("shows the same early larva receipt for a pass owner", () => {
    const young = new ProfileStore(new MemoryStore());
    young.grantPass();
    expect(young.traitsOpen()).toBe(true);
    expect(young.hatchOpen()).toBe(true);
    const { recap } = settle({ store: young });
    expect(young.get().larva).toBe(WIN_LARVA);
    expect(recap.larva).toBe(WIN_LARVA);
  });

  it("puts it on the card once the hatch is open", () => {
    const grown = new ProfileStore(new MemoryStore());
    grown.update((p) => { p.colony = 2_000_000; });
    expect(grown.traitsOpen()).toBe(true);
    expect(settle({ store: grown }).recap.larva).toBe(WIN_LARVA);
  });
});

describe("settling a match", () => {
  /** The whole reason the figures are read before the payout and again after. */
  it("reports what the match PAID, not what the player holds", () => {
    const store = new ProfileStore(new MemoryStore());
    store.update((p) => { p.colony = 10_000; p.mycel = 500; });
    const { recap } = settle({ store });

    expect(recap.colonyDelta, "the card reported the total instead of the gain")
      .toBeLessThan(recap.colony);
    expect(recap.colonyDelta).toBe(store.get().colony - 10_000);
    expect(recap.mycel).toBe(store.get().mycel - 500);
    expect(recap.xpGained).toBe(store.get().xp);
    expect(recap.colony).toBe(store.get().colony);
  });

  it("counts the game into the career", () => {
    const { store } = settle();
    const s = store.get().stats;
    expect(s.games).toBe(1);
    expect(s.wins).toBe(1);
    expect(s.queens).toBe(1);
    expect(s.playedMs).toBe(90_000);
  });

  it("counts a loss as a loss", () => {
    const { store, recap } = settle({ winner: "ai" as Player });
    expect(store.get().stats.wins).toBe(0);
    expect(store.get().stats.games).toBe(1);
    // A defeat costs troops, and the card says so in the losing colour.
    expect(recap.colonyDelta).toBeLessThan(0);
  });

  /*
   * "Player that lost a match doesn't get larva, only winning player does. Also make sure
   * that the loser loses troops always." Every way a match can be lost, from a new colony
   * up, with a queen taken along the way and a larva already banked from an earlier win.
   */
  it("pays a loser no larva and always takes troops", () => {
    for (const reason of ["nest", "wipe", "surrender", "left", "idle"] as const) {
      for (const colony of [40, 100, 420, 2_000_000]) {
        const s = new ProfileStore(new MemoryStore());
        s.update((p) => { p.colony = colony; p.larva = 1; });
        const { recap } = settle({ store: s, winner: "ai" as Player, reason, queens: 3 });
        expect(s.get().larva, `a ${reason} defeat paid a larva`).toBe(1);
        expect(recap.larva, "the card promised one").toBe(0);
        expect(s.get().colony, `a ${reason} defeat cost ${colony} troops nothing`).toBeLessThan(colony);
        expect(recap.colonyDelta).toBeLessThan(0);
      }
    }
  });

  it("remembers the match, with its moves", () => {
    const { store } = settle();
    const [log] = store.history;
    expect(log?.foeName).toBe("Vela");
    expect(log?.record?.moves.length).toBe(2);
    // The colony figures on the row are the ones from either side of the payout.
    expect(log?.colonyAfter).toBe(store.get().colony);
    expect(log?.colonyBefore).toBeLessThan(log?.colonyAfter ?? 0);
  });

  /**
   * The quests are rolled from the DAY, so the three a match can answer are whichever
   * three today drew — the check is that a finished match moved every one of them it
   * could, not that it moved a particular id.
   */
  it("credits every kind of quest the match can answer", () => {
    const store = new ProfileStore(new MemoryStore());
    // The day's three are rolled from the date, so the kinds on offer change daily. These
    // are stated instead: one of every kind a finished match is supposed to answer.
    store.dailyQuests();
    store.update((p) => {
      // One of every kind a finished match answers, the end-of-match facts included:
      // ground held, army size, seams still held, how fast the win came, and which
      // colony was fielded (`questMatch` / `matchCredit`).
      p.quests = [
        "play3", "turns80", "win1", "nest1", "queen1",
        "tiles45", "army70", "seams2", "fast35", "asFire",
      ].map((id) => ({ id, progress: 0, claimed: false }));
    });
    const before = store.get().quests.map((q) => `${q.id}:${q.progress}`);
    expect(before.length, "no quests were rolled").toBe(10);

    /*
     * A WON POSITION RATHER THAN A STARTING ONE. The end-of-match kinds read the board
     * the match FINISHED on, so a fresh `createGame` answers none of them: five tiles,
     * a handful of soldiers and no seams held. Dressed here instead, which is also the
     * only way the thresholds (`army`, `seams`) can be seen to fire at all.
     */
    const state = board();
    let given = 0;
    let seams = 0;
    for (const tile of allTiles(state)) {
      if (tile.terrain === "blocked" || tile.owner) continue;
      // The seams are the four gem tiles; two of them have to end up held, or the
      // threshold kind is asserted against a board that could never answer it.
      if (tile.terrain === "resource") { if (seams >= 2) continue; seams++; }
      else if (given >= 14) continue;
      tile.owner = "you";
      tile.struct = "stable";
      tile.soldiers = 9;
      given++;
    }
    expect(seams, "the test board holds no gem seams").toBe(2);
    settle({ store, state });
    const after = store.get().quests.map((q) => `${q.id}:${q.progress}`);
    expect(after, "a finished match credited nothing").not.toEqual(before);

    /*
     * EVERY kind this match answers, not just some of them. Queens, nests and turns were
     * already being counted for the career record and simply never credited to a quest,
     * which is most of why the pool only had four kinds in it — so a test that settles for
     * "something moved" is a test that would not have noticed.
     */
    const ANSWERED = ["play", "turns", "win", "nest", "queen",
      "tiles", "army", "seams", "fast", "playAs"];
    for (const q of store.get().quests) {
      const def = questDef(q.id);
      if (!def || !ANSWERED.includes(def.kind)) continue;
      expect(q.progress, `a won ${def.kind} quest was never credited`).toBeGreaterThan(0);
    }
  });



  /** Beating a daily also beats the position it drew, so the ladder moves too. */

});

describe("Home presentation after settlement", () => {
  /*
   * THE SCRIPTED CHALLENGES ARE GONE, and four tests went with them: paying one the
   * first time, paying nothing for a lost one, moving the ladder on a daily, and the
   * card naming the position. A match is a match now — what a day asks for is answered
   * by playing it (ui/daily.ts), and that is covered by the quest crediting above.
   */
  it("queues the exact troop gain on the result card without delaying the payout", () => {
    const s = new ProfileStore(new MemoryStore());
    const before = s.get().colony;
    const { recap } = settle({ store: s });
    expect(s.get().pendingHomeGain).toEqual({ from: before, amount: s.get().colony - before });
    expect(s.get().pendingHomeGain!.amount).toBe(recap.colonyDelta);
    expect(recap.colony).toBe(s.get().colony);
  });
});

describe("what a match is worth to the day's objectives", () => {
  const ids = ["play5", "ranked3", "rankedWin2", "wild2"];
  const after = (over: Partial<Settlement>): number[] => {
    const store = new ProfileStore(new MemoryStore());
    store.update((p) => { p.questDay = dayIndex(); p.quests = ids.map((id) => ({ id, progress: 0, claimed: false })); });
    settle({ ...over, store });
    return store.dailyQuests().map((q) => q.progress);
  };
  const wild: Settlement["record"] = { moves: [], setup: { map: "small", species: { you: "fire", ai: "ghost" }, seed: 7,
    shape: START_SHAPES.wedge, rule: "boom", mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } } } };

  it("counts a ranked match when it is one, and its win when it was won", () => {
    expect(after({})).toEqual([1, 0, 0, 0]);
    expect(after({ ranked: { theirs: null } })).toEqual([1, 1, 1, 0]);
    expect(after({ ranked: { theirs: null }, winner: "ai" })).toEqual([1, 1, 0, 0]);
  });
  it("counts a win by the weekend's rule, and no defeat", () => {
    expect(after({ record: wild })).toEqual([1, 0, 0, 1]);
    expect(after({ record: wild, winner: "ai" })).toEqual([1, 0, 0, 0]);
  });
});
