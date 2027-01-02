import { describe, expect, it } from "vitest";
import { MemoryStore } from "../storage";
import { ProfileStore, normalise } from "../profile";
import { weekendAt } from "../weekend";
import {
  QUESTS_PER_DAY, QUEST_REFRESH_COST, QUEST_POOL, dayIndex, isClaimable, msUntilRollover,
  questDef, questTroops, rollQuests,
} from "../quests";

/** A profile with nothing banked, so reward assertions start from zero. */
const store = (): ProfileStore => {
  const s = new ProfileStore(new MemoryStore());
  s.update((p) => { p.mycel = 0; p.pheromone = 0; });
  return s;
};
/** Local noon on a given day index, so a test never straddles a rollover. */
const at = (day: number): number => {
  const utcMidnight = new Date(day * 86_400_000);
  return new Date(
    utcMidnight.getUTCFullYear(), utcMidnight.getUTCMonth(), utcMidnight.getUTCDate(), 12,
  ).getTime();
};

describe("quest rolling", () => {
  it("gives the same three quests for the same day, every time", () => {
    for (const day of [0, 1, 19_000, 25_000]) {
      expect(rollQuests(day)).toEqual(rollQuests(day));
      expect(rollQuests(day).length).toBe(QUESTS_PER_DAY);
    }
  });

  it("does not repeat a quest within a day", () => {
    for (let day = 19_000; day < 19_120; day++) {
      const ids = rollQuests(day).map((q) => q.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("varies from day to day", () => {
    const seen = new Set<string>();
    for (let day = 19_000; day < 19_060; day++) seen.add(rollQuests(day).map((q) => q.id).join());
    expect(seen.size).toBeGreaterThan(5);
  });

  it("only ever rolls quests that exist in the pool", () => {
    for (let day = 19_000; day < 19_050; day++) {
      for (const q of rollQuests(day)) expect(questDef(q.id)).toBeTruthy();
    }
  });

  /*
   * EVERY OBJECTIVE PAYS XP AND EXACTLY ONE OTHER THING, asked for directly: "they
   * should give different rewards, some player xp, some resources, very little units
   * (expanding based on player unit count) some give larva."
   *
   * Exactly one, because a card shows one reward beside its name — two would be a second
   * line on a row that is one line tall, and the pool is where that stays true rather
   * than the screen having to cope.
   */
  it("prices every objective with xp and exactly one other reward", () => {
    for (const q of QUEST_POOL) {
      expect(q.goal, q.id).toBeGreaterThan(0);
      expect(q.xp, q.id).toBeGreaterThan(0);
      expect(q.text.length, q.id).toBeGreaterThan(0);
      expect(q.icon.length, q.id).toBeGreaterThan(0);
      const paid = [q.reward.mycel, q.reward.pheromone, q.reward.larva, q.reward.troopPct]
        .filter((v) => (v ?? 0) > 0);
      expect(paid.length, `${q.id} pays ${paid.length} things besides xp`).toBe(1);
    }
  });

  /** All four kinds of reward are actually used, or the variety is a claim and not a fact. */
  it("spends all four kinds of reward across the pool", () => {
    const count = (pick: (q: typeof QUEST_POOL[number]) => number | undefined): number =>
      QUEST_POOL.filter((q) => (pick(q) ?? 0) > 0).length;
    expect(count((q) => q.reward.mycel), "no mycelium in the pool").toBeGreaterThan(8);
    expect(count((q) => q.reward.pheromone), "no pheromone in the pool").toBeGreaterThan(6);
    // Larva and troops are the two that are not ground for, so they are deliberately rare.
    expect(count((q) => q.reward.larva), "nothing pays a larva").toBeGreaterThan(0);
    expect(count((q) => q.reward.larva)).toBeLessThan(4);
    expect(count((q) => q.reward.troopPct), "nothing pays troops").toBeGreaterThan(0);
    expect(count((q) => q.reward.troopPct)).toBeLessThan(5);
  });

  it("pays larva only for winning", () => {
    for (const q of QUEST_POOL.filter((quest) => quest.reward.larva)) {
      expect(["win", "winAs", "nest", "fast", "rankedWin"], `${q.id} can be finished in a defeat`).toContain(q.kind);
    }
  });

  it("pays troops as a percentage of the colony, at every size", () => {
    for (const size of [100, 366, 50_000, 5_000_000]) expect(questTroops(size, 5)).toBe(Math.round(size / 20));
    expect(questTroops(1, 3), "a promise of nothing").toBe(1);
    expect(questTroops(500, undefined)).toBe(0);
  });

  it("counts down to the next local midnight", () => {
    const ms = msUntilRollover(at(19_000));
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(86_400_000);
    // Crossing the countdown must land on the next day index.
    expect(dayIndex(at(19_000) + ms)).toBe(dayIndex(at(19_000)) + 1);
  });
});

describe("quest progress", () => {
  it("advances only quests of the matching kind", () => {
    const s = store();
    const day = at(19_000);
    const quests = s.dailyQuests(day);
    const kinds = quests.map((q) => questDef(q.id)?.kind);
    const kind = kinds[0]!;
    s.questProgress(kind, 1, day);
    for (const q of s.dailyQuests(day)) {
      const expected = questDef(q.id)?.kind === kind ? 1 : 0;
      expect(q.progress).toBe(expected);
    }
  });

  it("never counts past the goal", () => {
    const s = store();
    const day = at(19_000);
    const kind = questDef(s.dailyQuests(day)[0]!.id)!.kind;
    s.questProgress(kind, 999, day);
    for (const q of s.dailyQuests(day)) {
      const def = questDef(q.id)!;
      if (def.kind === kind) expect(q.progress).toBe(def.goal);
    }
  });

  it("stops advancing a quest once it is claimed", () => {
    const s = store();
    const day = at(19_000);
    const target = s.dailyQuests(day)[0]!;
    const def = questDef(target.id)!;
    s.questProgress(def.kind, def.goal, day);
    expect(s.claimQuest(target.id, day)).toBe(true);
    s.questProgress(def.kind, 5, day);
    expect(s.dailyQuests(day).find((q) => q.id === target.id)?.progress).toBe(def.goal);
  });
});

describe("claiming quests", () => {
  const finish = (s: ProfileStore, day: number, id: string): void => {
    const def = questDef(id)!;
    s.questProgress(def.kind, def.goal, day);
  };

  it("pays out once and marks the quest claimed", () => {
    const s = store();
    const day = at(19_000);
    const q = s.dailyQuests(day)[0]!;
    const def = questDef(q.id)!;
    finish(s, day, q.id);
    expect(s.claimQuest(q.id, day)).toBe(true);
    expect(s.get().mycel).toBe(def.reward.mycel ?? 0);
    expect(s.get().pheromone).toBe(def.reward.pheromone ?? 0);
    expect(s.get().xp).toBe(def.xp);
    expect(s.claimQuest(q.id, day)).toBe(false);
    expect(s.get().mycel).toBe(def.reward.mycel ?? 0);
  });

  it("refuses an unfinished quest", () => {
    const s = store();
    const day = at(19_000);
    const q = s.dailyQuests(day)[0]!;
    expect(isClaimable(q)).toBe(false);
    expect(s.claimQuest(q.id, day)).toBe(false);
    expect(s.get().mycel).toBe(0);
  });

  it("pays five honey for the whole day, once, on the last claim", () => {
    const s = store();
    const day = at(19_000);
    const quests = [...s.dailyQuests(day)];
    let expected = 0;
    quests.forEach((q, i) => {
      finish(s, day, q.id);
      expect(s.claimQuest(q.id, day)).toBe(true);
      expected += questDef(q.id)!.reward.mycel ?? 0;
      expect(s.get().mycel).toBe(expected);
      expect(s.get().honey).toBe(i === quests.length - 1 ? 5 : 0);
    });
    for (const q of quests) s.claimQuest(q.id, day);
    expect(s.get().honey, "it was paid again").toBe(5);
  });
});

describe("daily rollover", () => {
  it("keeps the same quests for the whole day", () => {
    const s = store();
    const first = [...s.dailyQuests(at(19_000))].map((q) => q.id);
    const later = [...s.dailyQuests(at(19_000) + 6 * 3600_000)].map((q) => q.id);
    expect(later).toEqual(first);
  });

  it("rolls a fresh set on the next day and clears progress", () => {
    const s = store();
    const day = at(19_000);
    const q = s.dailyQuests(day)[0]!;
    s.questProgress(questDef(q.id)!.kind, 1, day);
    expect(s.dailyQuests(day)[0]?.progress).toBe(1);

    const tomorrow = s.dailyQuests(at(19_001));
    expect(tomorrow.every((x) => x.progress === 0 && !x.claimed)).toBe(true);
    // The store rolls against what the player OWNS, so the comparison has to as well.
    expect(tomorrow.map((x) => x.id)).toEqual(
      rollQuests(dayIndex(at(19_001)), { canTunnel: false, owned: s.get().unlocked })
        .map((x) => x.id));
  });

  it("extends the streak only for a swept day followed immediately by the next", () => {
    const s = store();
    const sweep = (day: number): void => {
      for (const q of [...s.dailyQuests(day)]) {
        const def = questDef(q.id)!;
        s.questProgress(def.kind, def.goal, day);
        s.claimQuest(q.id, day);
      }
    };
    sweep(at(19_000));
    s.dailyQuests(at(19_001));
    expect(s.get().questStreak).toBe(1);
    sweep(at(19_001));
    s.dailyQuests(at(19_002));
    expect(s.get().questStreak).toBe(2);

    // A day skipped entirely breaks the run, even though the previous day was swept.
    sweep(at(19_002));
    s.dailyQuests(at(19_010));
    expect(s.get().questStreak).toBe(0);
  });

  it("breaks the streak on a day left unfinished", () => {
    const s = store();
    const day = at(19_000);
    const q = s.dailyQuests(day)[0]!;
    const def = questDef(q.id)!;
    s.questProgress(def.kind, def.goal, day);
    s.claimQuest(q.id, day);           // one of three: not a sweep
    s.dailyQuests(at(19_001));
    expect(s.get().questStreak).toBe(0);
  });

  describe("ten new ones for honey", () => {
    const day = at(19_000), ids = (s: ProfileStore): string[] => s.get().quests.map((q) => q.id);
    const rich = (honey: number): ProfileStore => {
      const s = store();
      s.dailyQuests(day);
      s.update((p) => { p.honey = honey; });
      return s;
    };
    const clear = (s: ProfileStore, now = day): void => {
      s.update((p) => { for (const q of p.quests) q.progress = questDef(q.id)!.goal; });
      for (const id of ids(s)) s.claimQuest(id, now);
    };

    it("takes the honey and gives ten that are not one of the old ones, every time", () => {
      const s = rich(3 * QUEST_REFRESH_COST), seen = [ids(s)];
      for (let n = 1; n <= 3; n++) {
        expect(s.refreshQuests(day)).toBe(true);
        expect(s.get().honey).toBe((3 - n) * QUEST_REFRESH_COST);
        expect(new Set(ids(s)).size).toBe(QUESTS_PER_DAY);
        expect(ids(s).filter((id) => seen[n - 1]!.includes(id))).toEqual([]);
        seen.push(ids(s));
      }
      expect(new Set(seen.map((list) => [...list].sort().join())).size, "the same list came back").toBe(4);
      expect(s.dailyQuests(day).map((q) => q.id), "it did not keep").toEqual(seen[3]);
    });

    it("only ever gives what this colony can do", () => {
      const s = rich(20 * QUEST_REFRESH_COST);
      for (let n = 0; n < 20; n++) {
        expect(s.refreshQuests(day)).toBe(true);
        for (const def of ids(s).map((id) => questDef(id)!)) {
          expect(def.kind).not.toBe("tunnel");
          if (def.species) expect(s.get().unlocked).toContain(def.species);
        }
      }
    });

    it("changes nothing when there is too little honey", () => {
      const s = rich(QUEST_REFRESH_COST - 1), before = ids(s);
      expect(s.refreshStop(day)).toBe("honey");
      expect(s.refreshQuests(day)).toBe(false);
      expect(ids(s)).toEqual(before);
      expect(s.get().honey).toBe(QUEST_REFRESH_COST - 1);
    });

    it("never throws away something finished and not yet taken", () => {
      const s = rich(QUEST_REFRESH_COST), before = ids(s);
      s.update((p) => { const q = p.quests[0]!; q.progress = questDef(q.id)!.goal; });
      expect(s.refreshStop(day)).toBe("claim");
      expect(s.refreshQuests(day)).toBe(false);
      expect(ids(s)).toEqual(before);
      s.claimQuest(before[0]!, day);
      expect(s.refreshQuests(day)).toBe(true);
    });

    it("is free when the day turned while it was being asked", () => {
      const s = rich(QUEST_REFRESH_COST);
      expect(s.refreshQuests(at(19_001))).toBe(true);
      expect(s.get()).toMatchObject({ honey: QUEST_REFRESH_COST, questDay: dayIndex(at(19_001)), questRound: 0 });
    });

    it("counts a day once in the row, and a list left over does not break it", () => {
      const s = rich(2 * QUEST_REFRESH_COST);
      clear(s);
      s.refreshQuests(day);
      clear(s);
      expect(s.get().questStreak).toBe(1);
      s.refreshQuests(day);
      s.dailyQuests(at(19_001));
      expect(s.get()).toMatchObject({ questStreak: 1, questRound: 0 });
      s.dailyQuests(at(19_002));
      expect(s.get().questStreak).toBe(0);
    });

    it("keeps the row of a save from before it was written down", () => {
      const old = (claimed: boolean) => normalise({ questDay: 50, questStreak: 4, quests: [{ id: "play3", progress: 3, claimed }] });
      expect(old(true).questSwept).toBe(50);
      expect(old(false).questSwept).toBe(0);
    });
  });

  it("drops quest ids that no longer exist in the pool", () => {
    const p = normalise({
      quests: [{ id: "play3", progress: 2, claimed: false }, { id: "gone", progress: 9, claimed: true }, null],
    });
    expect(p.quests.map((q) => q.id)).toEqual(["play3"]);
    expect(p.quests[0]?.progress).toBe(2);
  });

  it("survives junk progress values", () => {
    const p = normalise({ quests: [{ id: "play3", progress: NaN, claimed: "yes" }] });
    expect(p.quests[0]?.progress).toBe(0);
    expect(p.quests[0]?.claimed).toBe(false);
  });
});

/**
 * THE DAY'S THREE ARE THREE DIFFERENT QUESTIONS.
 *
 * The pool was six across four kinds with three drawn at random from the pile, so a card
 * regularly asked "Play 3 matches" and "Play 5 matches" — one quest, twice, in different
 * numbers. It is drawn one per bucket now: turn up, win, play well.
 */
describe("the day's spread", () => {
  it("has enough quests that a week is not the same three", () => {
    expect(QUEST_POOL.length).toBeGreaterThanOrEqual(30);
    const kinds = new Set(QUEST_POOL.map((q) => q.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(12);
  });

  /*
   * A DAY SPANS THE BUCKETS. It used to be "never the same KIND twice", which was the
   * right rule at three a day and is impossible at ten: there are six buckets and ten
   * draws, so some bucket contributes two. What has to stay true is that a day is not
   * four tile counts — it asks for most of the sorts of thing the game can be played
   * for, and never the same OBJECTIVE twice.
   */
  it("asks for most of the sorts of thing the game can do", () => {
    for (let day = 0; day < 400; day++) {
      const kinds = rollQuests(day).map((s) => questDef(s.id)?.kind ?? "");
      expect(new Set(kinds).size, `day ${day} is all of a muchness: ${kinds.join()}`)
        .toBeGreaterThanOrEqual(7);
      // ...and no kind may take over the list.
      for (const kind of new Set(kinds)) {
        expect(kinds.filter((k) => k === kind).length, `day ${day} is mostly ${kind}`)
          .toBeLessThanOrEqual(3);
      }
    }
  });

  it("always hands back a full day", () => {
    for (let day = 0; day < 400; day++) {
      const rolled = rollQuests(day);
      expect(rolled.length, `day ${day}`).toBe(QUESTS_PER_DAY);
      expect(new Set(rolled.map((q) => q.id)).size, `day ${day} repeated a quest`)
        .toBe(QUESTS_PER_DAY);
    }
  });

  /*
   * AND IT READS IN THAT ORDER — turn up, win, ground, the Hive, tunnels, colonies — so
   * the list is a ladder rather than a heap. The buckets are drawn in order and the
   * order is kept, which is the whole reason they are a list rather than a set.
   */
  it("reads in bucket order rather than as a heap", () => {
    const order = [
      ["play", "turns", "ability", "hatch"],
      ["win", "nest", "fast"],
      ["ranked", "rankedWin", "wild"],
      ["climb", "rows", "climbTiles", "climbBest"],
      ["conquered", "tiles", "army", "seams"],
      ["queen", "tunnel"],
      ["playAs", "winAs"],
    ];
    for (let day = 0; day < 90; day++) {
      const kinds = rollQuests(day).map((s) => questDef(s.id)?.kind ?? "");
      let bucket = 0;
      for (const kind of kinds) {
        while (bucket < order.length && !order[bucket]!.includes(kind)) bucket++;
        expect(bucket, `day ${day} came out of order: ${kinds.join()}`).toBeLessThan(order.length);
      }
    }
  });

  // Over a fortnight a player should meet most of the pool, not the same rotation.
  it("works its way through the pool rather than circling a handful", () => {
    const seen = new Set<string>();
    for (let day = 0; day < 14; day++) for (const q of rollQuests(day)) seen.add(q.id);
    expect(seen.size).toBeGreaterThanOrEqual(24);
  });

  it("gives every objective something to do, and never two the same", () => {
    for (const q of QUEST_POOL) {
      expect(q.goal, q.id).toBeGreaterThan(0);
      expect(q.text.length, q.id).toBeGreaterThan(6);
    }
    expect(new Set(QUEST_POOL.map((q) => q.id)).size).toBe(QUEST_POOL.length);
    // Thirty was the floor asked for, and then "maybe just add more" for what came after it.
    expect(QUEST_POOL.length).toBe(45);
    expect(QUESTS_PER_DAY).toBe(10);
  });
});

describe("what came after the first thirty", () => {
  const NEW = ["ranked", "rankedWin", "wild", "climb", "rows", "climbTiles", "climbBest", "hatch"] as const;
  /** A day that asks for exactly this. */
  const asking = (id: string): ProfileStore => {
    const s = store();
    s.update((p) => { p.questDay = dayIndex(); p.quests = [{ id, progress: 0, claimed: false }]; });
    return s;
  };
  const got = (s: ProfileStore): number => s.dailyQuests()[0]!.progress;

  it("asks for Ranked or the weekend once a day, and for Infinite once a day", () => {
    const seen = new Set<string>();
    for (let day = 0; day < 400; day++) {
      const kinds = rollQuests(day).map((q) => questDef(q.id)!.kind as string);
      for (const k of kinds) seen.add(k);
      expect(kinds.filter((k) => ["ranked", "rankedWin", "wild"].includes(k)), `day ${day}`).toHaveLength(1);
      expect(kinds.filter((k) => ["climb", "rows", "climbTiles", "climbBest"].includes(k)), `day ${day}`).toHaveLength(1);
    }
    for (const k of NEW) expect(seen, k).toContain(k);
  });

  it("only asks for the weekend at the weekend", () => {
    let wild = 0;
    for (let day = 19_000; day < 19_210; day++) {
      if (!store().dailyQuests(at(day)).some((q) => questDef(q.id)!.kind === "wild")) continue;
      wild++;
      expect(weekendAt(at(day)).live, `day ${day}`).toBe(true);
    }
    expect(wild).toBeGreaterThan(5);
  });

  it("adds a finished run of Infinite up, and a put-down one not at all", () => {
    const rows = asking("rows60"), tiles = asking("climbTiles100"), runs = asking("climb2"), best = asking("climb40");
    for (const s of [rows, tiles, runs, best]) s.recordClimb(500, 39, 0);
    expect([rows, tiles, runs, best].map(got)).toEqual([0, 0, 0, 0]);
    for (const s of [rows, tiles, runs, best]) s.recordClimb(500, 39, 0, { tiles: 45 });
    // Thirty-nine is not forty, however often.
    expect([rows, tiles, runs, best].map(got)).toEqual([39, 45, 1, 0]);
    for (const s of [rows, tiles, runs, best]) s.recordClimb(500, 41, 0, { tiles: 45 });
    expect([rows, tiles, runs, best].map(got)).toEqual([60, 90, 2, 40]);
  });

  it("counts every larva hatched", () => {
    const s = asking("hatch3");
    s.update((p) => { p.colony = 1e9; p.larva = 5; });
    s.hatch();
    expect(got(s)).toBe(1);
    s.hatchMany(2);
    expect(got(s)).toBe(3);
  });
});

describe("daily goals respect owned abilities", () => {
  const tunnelDay = (): number => {
    for (let day = 19000; day < 19500; day++) {
      if (rollQuests(day).some(q => questDef(q.id)?.kind === "tunnel")) return day;
    }
    throw new Error("No tunnelling quest in the fixture range");
  };

  it("does not assign Tunnelling before a tunnel species is owned", () => {
    for (let day = 19000; day < 19120; day++) {
      const s = store();
      expect(s.dailyQuests(at(day)).some(q => questDef(q.id)?.kind === "tunnel")).toBe(false);
      expect(s.dailyQuests(at(day))).toHaveLength(QUESTS_PER_DAY);
    }
    const s = store();
    s.grantSpecies("ghost");
    expect(s.dailyQuests(at(tunnelDay())).some(q => questDef(q.id)?.kind === "tunnel")).toBe(true);
  });

  it("repairs only an untouched impossible goal and persists the same replacement", () => {
    const day = tunnelDay(), now = at(day);
    const memory = new MemoryStore();
    const s = new ProfileStore(memory);
    const original = rollQuests(day);
    original[0]!.progress = 1;
    original[1]!.claimed = true;
    s.update(p => { p.questDay = dayIndex(now); p.quests = original; p.mycel = 123; p.pheromone = 456; });
    const repaired = [...s.dailyQuests(now)];
    expect(repaired.some(q => questDef(q.id)?.kind === "tunnel")).toBe(false);
    expect(repaired[0]).toEqual(original[0]);
    expect(repaired[1]).toEqual(original[1]);
    expect(s.get().mycel).toBe(123);
    expect(s.get().pheromone).toBe(456);
    const loaded = new ProfileStore(memory);
    expect(loaded.dailyQuests(now)).toEqual(repaired);
    loaded.grantSpecies("ghost");
    expect(loaded.dailyQuests(now)).toEqual(repaired);
  });

  it("does not discard progress or claimed rewards from an old goal", () => {
    for (const claimed of [false, true]) {
      const day = tunnelDay(), now = at(day);
      const s = store();
      const quests = rollQuests(day);
      const tunnel = quests.find(q => questDef(q.id)?.kind === "tunnel")!;
      tunnel.progress = 1;
      tunnel.claimed = claimed;
      s.update(p => { p.questDay = dayIndex(now); p.quests = quests; });
      expect(s.dailyQuests(now)).toEqual(quests);
    }
  });
});
